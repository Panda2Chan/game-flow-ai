import type {
  CompleteStageRunParams,
  FailStageRunParams,
  HeartbeatStageRunParams,
  JsonValue,
  StageLeaseRecord,
} from '@gameflow/db';

import { type HeartbeatScheduler, WorkerRunner, type WorkerLeasePort } from '../src';

class ManualScheduler implements HeartbeatScheduler {
  callback: (() => Promise<void>) | null = null;
  stopped = false;

  start(callback: () => Promise<void>) {
    this.callback = callback;
    return { stop: () => (this.stopped = true) };
  }

  async tick() {
    await this.callback?.();
  }
}

class InMemoryLeases implements WorkerLeasePort {
  cancelled = false;
  claim: StageLeaseRecord | null = {
    attempt: 1,
    heartbeatAt: new Date('2030-01-01T00:00:00.000Z'),
    id: 'stage-1',
    inputHash: 'a'.repeat(64),
    leaseExpiresAt: new Date('2030-01-01T00:00:30.000Z'),
    leaseOwner: 'worker-1',
    pipelineRunId: 'run-1',
    scopeId: 'source-1',
    scopeType: 'ASSET',
    stageKey: 'probe-and-validate',
    stageVersion: '1',
    status: 'RUNNING',
  };
  heartbeatResult = true;
  completed: CompleteStageRunParams[] = [];
  failed: FailStageRunParams[] = [];

  async claimStageRun() {
    return this.claim;
  }

  async heartbeatStageRun(_input: HeartbeatStageRunParams) {
    return this.heartbeatResult;
  }

  async isStageCancellationRequested() {
    return this.cancelled;
  }

  async completeStageRun(input: CompleteStageRunParams) {
    this.completed.push(input);
    return true;
  }

  async failStageRun(input: FailStageRunParams) {
    this.failed.push(input);
    return true;
  }
}

const createRunner = (leases: InMemoryLeases, scheduler: ManualScheduler) =>
  new WorkerRunner({
    clock: { now: () => new Date('2030-01-01T00:00:01.000Z') },
    heartbeatIntervalMs: 1_000,
    leaseDurationMs: 30_000,
    leases,
    scheduler,
    workerId: 'worker-1',
  });

describe('WorkerRunner', () => {
  it('does not execute a handler when the conditional lease is not acquired', async () => {
    const leases = new InMemoryLeases();
    leases.claim = null;
    const handler = jest.fn<Promise<JsonValue>, []>();

    await expect(
      createRunner(leases, new ManualScheduler()).run('stage-1', handler),
    ).resolves.toEqual({ status: 'NOT_CLAIMED' });
    expect(handler).not.toHaveBeenCalled();
  });

  it('heartbeats and conditionally commits a successful public result', async () => {
    const leases = new InMemoryLeases();
    const scheduler = new ManualScheduler();
    const runner = createRunner(leases, scheduler);

    const result = await runner.run('stage-1', async () => ({ checksum: 'result' }));
    await scheduler.tick();

    expect(result).toEqual({ status: 'SUCCEEDED' });
    expect(leases.completed).toEqual([
      expect.objectContaining({ result: { checksum: 'result' }, workerId: 'worker-1' }),
    ]);
    expect(scheduler.stopped).toBe(true);
  });

  it('records an allowlisted failure without persisting the exception message', async () => {
    const leases = new InMemoryLeases();
    const error = Object.assign(new Error('secret source transcript'), { code: 'MEDIA_INVALID' });

    await expect(
      createRunner(leases, new ManualScheduler()).run('stage-1', async () => {
        throw error;
      }),
    ).resolves.toEqual({ status: 'FAILED' });
    expect(leases.failed[0]?.error).toEqual({ code: 'MEDIA_INVALID', name: 'Error' });
    expect(JSON.stringify(leases.failed)).not.toContain('secret source transcript');
  });

  it('aborts work and refuses to commit after a heartbeat loses the lease', async () => {
    const leases = new InMemoryLeases();
    leases.heartbeatResult = false;
    const scheduler = new ManualScheduler();
    let release!: () => void;
    let markStarted!: () => void;
    const work = new Promise<void>((resolve) => (release = resolve));
    const started = new Promise<void>((resolve) => (markStarted = resolve));
    const running = createRunner(leases, scheduler).run('stage-1', async ({ signal }) => {
      markStarted();
      await work;
      expect(signal.aborted).toBe(true);
      return { ignored: true };
    });

    await started;
    await scheduler.tick();
    release();

    await expect(running).resolves.toEqual({ status: 'LEASE_LOST' });
    expect(leases.completed).toEqual([]);
  });

  it('checks cancellation before executing and does not plan a result', async () => {
    const leases = new InMemoryLeases();
    leases.cancelled = true;
    const handler = jest.fn<Promise<JsonValue>, []>();

    await expect(
      createRunner(leases, new ManualScheduler()).run('stage-1', handler),
    ).resolves.toEqual({ status: 'CANCELLED' });
    expect(handler).not.toHaveBeenCalled();
    expect(leases.completed).toEqual([]);
  });
});
