import {
  ReliableDispatcher,
  type ClaimedDispatch,
  type DispatchQueue,
  type DispatchRepository,
  type EnqueueDispatchInput,
  type MarkDispatchFailedInput,
  type MarkDispatchSucceededInput,
} from './reliable-dispatcher';

const dispatch: ClaimedDispatch = {
  attempt: 1,
  claimOwner: 'dispatcher-a',
  id: 'dispatch-1',
  jobId: 'stage-1:1',
  jobName: 'probe-and-validate',
  payload: { runId: 'run-1' },
  pipelineRunId: 'run-1',
  queueName: 'media',
  scopeId: 'asset-1',
  scopeType: 'ASSET',
  stageRunId: 'stage-1',
  stageVersion: '1',
  status: 'PENDING',
};

class InMemoryQueue implements DispatchQueue {
  readonly enqueueAttempts: string[] = [];
  readonly jobs = new Map<string, EnqueueDispatchInput>();
  failNext = false;

  async enqueue(input: EnqueueDispatchInput): Promise<void> {
    this.enqueueAttempts.push(input.logicalJobId);
    if (this.failNext) {
      this.failNext = false;
      throw new Error('redis unavailable');
    }
    this.jobs.set(input.logicalJobId, input);
  }

  async close(): Promise<void> {}
}

class ScriptedDispatchRepository implements DispatchRepository {
  readonly failed: MarkDispatchFailedInput[] = [];
  readonly succeeded: MarkDispatchSucceededInput[] = [];
  private claimIndex = 0;

  constructor(
    private readonly claimBatches: ClaimedDispatch[][],
    private readonly failFirstSuccessMark = false,
  ) {}

  async claimPendingDispatches(): Promise<ClaimedDispatch[]> {
    const batch = this.claimBatches[this.claimIndex] ?? [];
    this.claimIndex += 1;
    return batch;
  }

  async markDispatchFailed(input: MarkDispatchFailedInput): Promise<void> {
    this.failed.push(input);
  }

  async markDispatchSucceeded(input: MarkDispatchSucceededInput): Promise<void> {
    if (this.failFirstSuccessMark && this.succeeded.length === 0) {
      this.succeeded.push(input);
      throw new Error('database acknowledgement failed');
    }
    this.succeeded.push(input);
  }
}

describe('ReliableDispatcher', () => {
  it('keeps a failed queue write retryable and later dispatches the same job id', async () => {
    const queue = new InMemoryQueue();
    queue.failNext = true;
    const repository = new ScriptedDispatchRepository([[dispatch], [dispatch]]);
    const dispatcher = new ReliableDispatcher(repository, queue, {
      batchSize: 10,
      claimOwner: 'dispatcher-a',
      leaseDurationMs: 30_000,
      retryDelayMs: 1_000,
    });

    await expect(dispatcher.dispatchOnce(new Date('2030-01-01T00:00:00.000Z'))).resolves.toEqual({
      claimed: 1,
      dispatched: 0,
      failed: 1,
    });
    await expect(dispatcher.dispatchOnce(new Date('2030-01-01T00:00:01.000Z'))).resolves.toEqual({
      claimed: 1,
      dispatched: 1,
      failed: 0,
    });

    expect(repository.failed).toHaveLength(1);
    expect(queue.jobs.size).toBe(1);
    expect(queue.jobs.get('stage-1:1')).toEqual({
      schemaVersion: '1',
      logicalJobId: 'stage-1:1',
      stageRunId: 'stage-1',
      attempt: 1,
      pipelineRunId: 'run-1',
      stageKey: 'probe-and-validate',
      stageVersion: '1',
      scopeType: 'ASSET',
      scopeId: 'asset-1',
      payload: { runId: 'run-1' },
      queueName: 'media',
    });
  });

  it('uses queue idempotency when database acknowledgement fails after enqueue', async () => {
    const queue = new InMemoryQueue();
    const repository = new ScriptedDispatchRepository([[dispatch], [dispatch]], true);
    const dispatcher = new ReliableDispatcher(repository, queue, {
      batchSize: 10,
      claimOwner: 'dispatcher-a',
      leaseDurationMs: 30_000,
      retryDelayMs: 1_000,
    });

    await dispatcher.dispatchOnce(new Date('2030-01-01T00:00:00.000Z'));
    await dispatcher.dispatchOnce(new Date('2030-01-01T00:00:01.000Z'));

    expect(queue.enqueueAttempts).toEqual(['stage-1:1', 'stage-1:1']);
    expect(queue.jobs.size).toBe(1);
  });

  it('does not enqueue twice when concurrent dispatchers share a claimed store', async () => {
    const queue = new InMemoryQueue();
    const repository = new ScriptedDispatchRepository([[dispatch], []]);
    const first = new ReliableDispatcher(repository, queue, {
      batchSize: 1,
      claimOwner: 'dispatcher-a',
      leaseDurationMs: 30_000,
      retryDelayMs: 1_000,
    });
    const second = new ReliableDispatcher(repository, queue, {
      batchSize: 1,
      claimOwner: 'dispatcher-b',
      leaseDurationMs: 30_000,
      retryDelayMs: 1_000,
    });

    await Promise.all([
      first.dispatchOnce(new Date('2030-01-01T00:00:00.000Z')),
      second.dispatchOnce(new Date('2030-01-01T00:00:00.000Z')),
    ]);

    expect(queue.jobs.size).toBe(1);
    expect(queue.enqueueAttempts).toHaveLength(1);
  });
});
