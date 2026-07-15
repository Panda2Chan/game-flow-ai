export type StageStatus =
  | 'PENDING'
  | 'QUEUED'
  | 'RUNNING'
  | 'RETRY_WAIT'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'
  | 'SKIPPED';

export type VariantStatus =
  'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'BLOCKED' | 'CANCELLED';

export type AggregatedRunStatus =
  'PENDING' | 'RUNNING' | 'PARTIALLY_SUCCEEDED' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED';

const allowedStageTransitions: Readonly<Record<StageStatus, ReadonlySet<StageStatus>>> = {
  PENDING: new Set(['QUEUED', 'CANCELLED', 'SKIPPED']),
  QUEUED: new Set(['RUNNING', 'CANCELLED']),
  RUNNING: new Set(['SUCCEEDED', 'FAILED', 'RETRY_WAIT', 'CANCELLED']),
  RETRY_WAIT: new Set(['QUEUED', 'FAILED', 'CANCELLED']),
  SUCCEEDED: new Set(),
  FAILED: new Set(),
  CANCELLED: new Set(),
  SKIPPED: new Set(),
};

export class PipelineStateMachine {
  transitionStage(current: StageStatus, next: StageStatus): StageStatus {
    if (!allowedStageTransitions[current].has(next)) {
      throw new Error(`Illegal stage transition: ${current} -> ${next}`);
    }

    return next;
  }

  canUnlock(
    dependencies: readonly StageStatus[],
    options: { allowSkipped?: boolean } = {},
  ): boolean {
    return dependencies.every(
      (status) => status === 'SUCCEEDED' || (options.allowSkipped === true && status === 'SKIPPED'),
    );
  }

  aggregateRun(variants: readonly VariantStatus[]): AggregatedRunStatus {
    if (variants.length === 0 || variants.every((status) => status === 'PENDING')) {
      return 'PENDING';
    }

    if (variants.some((status) => status === 'PENDING' || status === 'RUNNING')) {
      return 'RUNNING';
    }

    if (variants.every((status) => status === 'CANCELLED')) {
      return 'CANCELLED';
    }

    const succeededCount = variants.filter((status) => status === 'SUCCEEDED').length;
    if (succeededCount === variants.length) {
      return 'SUCCEEDED';
    }
    if (succeededCount > 0) {
      return 'PARTIALLY_SUCCEEDED';
    }

    return 'FAILED';
  }
}
