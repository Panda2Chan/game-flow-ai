import type { StageJobEnvelope } from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';

export type ClaimedDispatch = {
  attempt: number;
  claimOwner: string;
  id: string;
  jobId: string;
  jobName: string;
  payload: JsonValue;
  pipelineRunId: string;
  queueName: string;
  scopeId: string;
  scopeType: string;
  stageRunId: string;
  stageVersion: string;
  status: 'DISPATCHED' | 'FAILED' | 'PENDING';
};

export type ClaimPendingDispatchesInput = {
  claimOwner: string;
  leaseDurationMs: number;
  limit: number;
  now: Date;
};

export type MarkDispatchSucceededInput = {
  claimOwner: string;
  dispatchId: string;
  dispatchedAt: Date;
};

export type MarkDispatchFailedInput = {
  claimOwner: string;
  dispatchId: string;
  error: string;
  nextAttemptAt: Date;
};

export type DispatchRepository = {
  claimPendingDispatches(input: ClaimPendingDispatchesInput): Promise<ClaimedDispatch[]>;
  markDispatchFailed(input: MarkDispatchFailedInput): Promise<unknown>;
  markDispatchSucceeded(input: MarkDispatchSucceededInput): Promise<unknown>;
};

export type EnqueueDispatchInput = StageJobEnvelope & {
  queueName: string;
};

export type DispatchQueue = {
  close(): Promise<void>;
  enqueue(input: EnqueueDispatchInput): Promise<void>;
};

export type ReliableDispatcherOptions = {
  batchSize: number;
  claimOwner: string;
  leaseDurationMs: number;
  retryDelayMs: number;
};

export type DispatchBatchResult = {
  claimed: number;
  dispatched: number;
  failed: number;
};

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'unknown queue dispatch error';
}

export class ReliableDispatcher {
  constructor(
    private readonly repository: DispatchRepository,
    private readonly queue: DispatchQueue,
    private readonly options: ReliableDispatcherOptions,
  ) {
    if (!options.claimOwner.trim()) {
      throw new Error('Dispatcher claim owner is required');
    }
    if (!Number.isInteger(options.batchSize) || options.batchSize < 1) {
      throw new Error('Dispatcher batch size must be a positive integer');
    }
    if (options.leaseDurationMs < 1_000 || options.retryDelayMs < 0) {
      throw new Error('Dispatcher lease and retry delay are invalid');
    }
  }

  async dispatchOnce(now = new Date()): Promise<DispatchBatchResult> {
    const claims = await this.repository.claimPendingDispatches({
      claimOwner: this.options.claimOwner,
      leaseDurationMs: this.options.leaseDurationMs,
      limit: this.options.batchSize,
      now,
    });
    let dispatched = 0;
    let failed = 0;

    for (const claim of claims) {
      try {
        await this.queue.enqueue({
          schemaVersion: '1',
          logicalJobId: claim.jobId,
          stageRunId: claim.stageRunId,
          attempt: claim.attempt,
          pipelineRunId: claim.pipelineRunId,
          stageKey: claim.jobName,
          stageVersion: claim.stageVersion,
          scopeType: claim.scopeType,
          scopeId: claim.scopeId,
          payload: claim.payload,
          queueName: claim.queueName,
        });
        await this.repository.markDispatchSucceeded({
          claimOwner: claim.claimOwner,
          dispatchId: claim.id,
          dispatchedAt: now,
        });
        dispatched += 1;
      } catch (error) {
        await this.repository.markDispatchFailed({
          claimOwner: claim.claimOwner,
          dispatchId: claim.id,
          error: errorMessage(error),
          nextAttemptAt: new Date(now.getTime() + this.options.retryDelayMs),
        });
        failed += 1;
      }
    }

    return { claimed: claims.length, dispatched, failed };
  }

  close(): Promise<void> {
    return this.queue.close();
  }
}
