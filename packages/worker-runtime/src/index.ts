import type {
  ClaimStageRunParams,
  CompleteStageRunParams,
  FailStageRunParams,
  HeartbeatStageRunParams,
  JsonValue,
  StageLeaseRecord,
} from '@gameflow/db';

export type WorkerLeasePort = {
  claimStageRun(input: ClaimStageRunParams): Promise<StageLeaseRecord | null>;
  completeStageRun(input: CompleteStageRunParams): Promise<boolean>;
  failStageRun(input: FailStageRunParams): Promise<boolean>;
  heartbeatStageRun(input: HeartbeatStageRunParams): Promise<boolean>;
  isStageCancellationRequested(stageRunId: string): Promise<boolean>;
};

export interface WorkerClock {
  now(): Date;
}

export interface HeartbeatHandle {
  stop(): void;
}

export interface HeartbeatScheduler {
  start(callback: () => Promise<void>, intervalMs: number): HeartbeatHandle;
}

export interface WorkerStageContext {
  readonly lease: StageLeaseRecord;
  readonly signal: AbortSignal;
  isCancellationRequested(): Promise<boolean>;
}

export type WorkerRunResult =
  | { status: 'CANCELLED' }
  | { status: 'FAILED' }
  | { status: 'LEASE_LOST' }
  | { status: 'NOT_CLAIMED' }
  | { status: 'SUCCEEDED' };

export interface WorkerRunnerOptions {
  clock?: WorkerClock;
  heartbeatIntervalMs: number;
  leaseDurationMs: number;
  leases: WorkerLeasePort;
  scheduler?: HeartbeatScheduler;
  workerId: string;
}

class IntervalHeartbeatScheduler implements HeartbeatScheduler {
  start(callback: () => Promise<void>, intervalMs: number): HeartbeatHandle {
    const timer = setInterval(() => void callback(), intervalMs);
    timer.unref();
    return { stop: () => clearInterval(timer) };
  }
}

function safeFailure(error: unknown): JsonValue {
  if (error instanceof Error) {
    const code =
      'code' in error && typeof error.code === 'string' ? error.code.slice(0, 96) : 'STAGE_FAILED';
    return { code, name: error.name.slice(0, 96) };
  }
  return { code: 'STAGE_FAILED', name: 'UnknownError' };
}

export class WorkerRunner {
  private readonly clock: WorkerClock;
  private readonly scheduler: HeartbeatScheduler;

  constructor(private readonly options: WorkerRunnerOptions) {
    if (!options.workerId.trim()) throw new Error('workerId is required');
    if (
      options.heartbeatIntervalMs < 100 ||
      options.heartbeatIntervalMs >= options.leaseDurationMs
    ) {
      throw new Error('heartbeat interval must be positive and shorter than the lease');
    }
    this.clock = options.clock ?? { now: () => new Date() };
    this.scheduler = options.scheduler ?? new IntervalHeartbeatScheduler();
  }

  async run(
    stageRunId: string,
    handler: (context: WorkerStageContext) => Promise<JsonValue>,
    externalSignal?: AbortSignal,
  ): Promise<WorkerRunResult> {
    const lease = await this.options.leases.claimStageRun({
      leaseDurationMs: this.options.leaseDurationMs,
      now: this.clock.now(),
      stageRunId,
      workerId: this.options.workerId,
    });
    if (lease === null) return { status: 'NOT_CLAIMED' };

    const controller = new AbortController();
    const abortFromExternal = () => controller.abort(externalSignal?.reason);
    externalSignal?.addEventListener('abort', abortFromExternal, { once: true });
    let leaseLost = false;
    const heartbeat = this.scheduler.start(async () => {
      const renewed = await this.options.leases.heartbeatStageRun({
        leaseDurationMs: this.options.leaseDurationMs,
        now: this.clock.now(),
        stageRunId,
        workerId: this.options.workerId,
      });
      if (!renewed) {
        leaseLost = true;
        controller.abort(new Error('Stage lease lost'));
      }
    }, this.options.heartbeatIntervalMs);

    try {
      if (
        controller.signal.aborted ||
        (await this.options.leases.isStageCancellationRequested(stageRunId))
      ) {
        controller.abort(new Error('Stage cancellation requested'));
        return { status: 'CANCELLED' };
      }
      const result = await handler({
        lease,
        signal: controller.signal,
        isCancellationRequested: () => this.options.leases.isStageCancellationRequested(stageRunId),
      });
      if (leaseLost) return { status: 'LEASE_LOST' };
      if (
        controller.signal.aborted ||
        (await this.options.leases.isStageCancellationRequested(stageRunId))
      ) {
        return { status: 'CANCELLED' };
      }
      const committed = await this.options.leases.completeStageRun({
        now: this.clock.now(),
        result,
        stageRunId,
        workerId: this.options.workerId,
      });
      return { status: committed ? 'SUCCEEDED' : 'LEASE_LOST' };
    } catch (error) {
      if (leaseLost) return { status: 'LEASE_LOST' };
      if (controller.signal.aborted) return { status: 'CANCELLED' };
      const committed = await this.options.leases.failStageRun({
        error: safeFailure(error),
        now: this.clock.now(),
        stageRunId,
        workerId: this.options.workerId,
      });
      return { status: committed ? 'FAILED' : 'LEASE_LOST' };
    } finally {
      heartbeat.stop();
      externalSignal?.removeEventListener('abort', abortFromExternal);
    }
  }
}
