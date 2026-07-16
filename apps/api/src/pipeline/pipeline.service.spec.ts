import type {
  CreatePipelineRunParams,
  CreateStageWithDispatchParams,
  JsonValue,
  PipelineRunRecord,
  StageRunRecord,
  StageWithDispatchRecord,
  VariantStatus,
} from '@gameflow/db';

import { PipelineService, type PipelineRepositoryPort } from './pipeline.service';
import type { StageStatus } from './pipeline-state-machine';

function stageRun(
  id: string,
  stageKey: string,
  status: StageRunRecord['status'],
  options: { scopeId?: string; scopeType?: string } = {},
): StageRunRecord {
  return {
    attempt: 1,
    id,
    inputHash: 'a'.repeat(64),
    pipelineRunId: 'run-1',
    scopeId: options.scopeId ?? 'variant-1',
    scopeType: options.scopeType ?? 'VARIANT',
    stageKey,
    stageVersion: '1',
    status,
  };
}

class InMemoryPipelineRepository implements PipelineRepositoryPort {
  readonly dependencies = new Map<string, string[]>();
  readonly dispatchPayloads = new Map<string, JsonValue>();
  readonly queuedStageIds: string[] = [];
  readonly runs = new Map<string, PipelineRunRecord>();
  readonly stageRuns = new Map<string, StageRunRecord>();
  readonly stages = new Map<string, StageWithDispatchRecord>();
  readonly variantStatuses = new Map<string, VariantStatus[]>();

  async listVariantStatuses(pipelineRunId: string) {
    return this.variantStatuses.get(pipelineRunId) ?? [];
  }

  async updatePipelineRunStatus(input: {
    occurredAt: Date;
    pipelineRunId: string;
    status: PipelineRunRecord['status'];
  }) {
    const run = this.runs.get(input.pipelineRunId)!;
    const updated = { ...run, status: input.status };
    this.runs.set(input.pipelineRunId, updated);
    return updated;
  }

  async getStageRunWithDependencies(stageRunId: string) {
    const stage = this.stageRuns.get(stageRunId);
    if (!stage) return null;
    return {
      dependencies: (this.dependencies.get(stageRunId) ?? []).map((dependencyId) =>
        this.stageRuns.get(dependencyId)!,
      ),
      stage,
    };
  }

  async queueStageRunWithDispatch(input: {
    eventType: string;
    payload: JsonValue;
    queueName: string;
    stageRunId: string;
  }): Promise<StageWithDispatchRecord> {
    const stage = this.stageRuns.get(input.stageRunId)!;
    const queued: StageWithDispatchRecord = {
      dispatch: {
        attempt: stage.attempt,
        availableAt: new Date('2026-07-15T00:00:00.000Z'),
        claimExpiresAt: null,
        claimOwner: null,
        dispatchAttempts: 0,
        id: `dispatch-${input.stageRunId}`,
        jobId: `${input.stageRunId}:${stage.attempt}`,
        lastError: null,
        queueName: input.queueName,
        stageRunId: input.stageRunId,
        status: 'PENDING',
      },
      stage: { ...stage, status: 'QUEUED' },
    };
    this.stageRuns.set(input.stageRunId, queued.stage);
    this.queuedStageIds.push(input.stageRunId);
    return queued;
  }

  async transitionStageRun(input: {
    eventType: string;
    expectedStatus: StageStatus;
    nextStatus: StageStatus;
    occurredAt: Date;
    stageRunId: string;
  }) {
    const current = this.stageRuns.get(input.stageRunId)!;
    if (current.status !== input.expectedStatus) {
      throw new Error('Stage status changed');
    }
    const stage = { ...current, status: input.nextStatus };
    this.stageRuns.set(input.stageRunId, stage);
    return stage;
  }

  async createPipelineRun(input: CreatePipelineRunParams): Promise<PipelineRunRecord> {
    const key = `${input.projectId}:${input.idempotencyKey}`;
    const existing = this.runs.get(key);
    if (existing) return existing;
    const run: PipelineRunRecord = {
      configSnapshot: input.configSnapshot,
      createdAt: new Date('2026-07-15T00:00:00.000Z'),
      id: 'run-1',
      idempotencyKey: input.idempotencyKey,
      pipelineVersion: input.pipelineVersion,
      projectId: input.projectId,
      status: 'PENDING',
    };
    this.runs.set(key, run);
    return run;
  }

  async createStageWithDispatch(
    input: CreateStageWithDispatchParams,
  ): Promise<StageWithDispatchRecord> {
    const key = [
      input.stage.pipelineRunId,
      input.stage.stageKey,
      input.stage.scopeId,
      input.stage.inputHash,
      input.stage.attempt,
    ].join(':');
    const existing = this.stages.get(key);
    if (existing) return existing;
    const stage = {
      ...input.stage,
      id: 'stage-1',
      status: 'QUEUED' as const,
    };
    const record: StageWithDispatchRecord = {
      stage,
      dispatch: {
        attempt: 1,
        availableAt: new Date('2026-07-15T00:00:00.000Z'),
        claimExpiresAt: null,
        claimOwner: null,
        dispatchAttempts: 0,
        id: 'dispatch-1',
        jobId: 'stage-1:1',
        lastError: null,
        queueName: input.queueName,
        stageRunId: stage.id,
        status: 'PENDING',
      },
    };
    this.stages.set(key, record);
    this.stageRuns.set(stage.id, stage);
    this.dispatchPayloads.set(stage.id, input.payload);
    return record;
  }
}

describe('PipelineService', () => {
  it('persists partial success when variants have mixed terminal outcomes', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);
    repository.runs.set('run-1', {
      configSnapshot: {},
      createdAt: new Date('2026-07-15T00:00:00.000Z'),
      id: 'run-1',
      idempotencyKey: 'run-1',
      pipelineVersion: 'v1',
      projectId: 'project-1',
      status: 'RUNNING',
    });
    repository.variantStatuses.set('run-1', ['SUCCEEDED', 'FAILED']);

    const run = await service.refreshRunStatus('run-1', new Date('2026-07-15T03:00:00.000Z'));

    expect(run.status).toBe('PARTIALLY_SUCCEEDED');
    expect(repository.runs.get('run-1')?.status).toBe('PARTIALLY_SUCCEEDED');
  });

  it('persists an allowed skipped stage transition', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);
    repository.stageRuns.set(
      'transcribe',
      stageRun('transcribe', 'transcribe-source', 'PENDING', {
        scopeId: 'source-asset',
        scopeType: 'ASSET',
      }),
    );

    const skipped = await service.transitionStage({
      expectedStatus: 'PENDING',
      nextStatus: 'SKIPPED',
      occurredAt: new Date('2026-07-15T01:00:00.000Z'),
      stageRunId: 'transcribe',
    });

    expect(skipped.status).toBe('SKIPPED');
    expect(repository.stageRuns.get('transcribe')?.status).toBe('SKIPPED');
  });

  it('keeps a stage pending when a required dependency failed', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);
    repository.stageRuns.set('clip', stageRun('clip', 'cut-clip:variant-1', 'SUCCEEDED'));
    repository.stageRuns.set('voice', stageRun('voice', 'synthesize-voice:variant-1', 'FAILED'));
    repository.stageRuns.set(
      'subtitle',
      stageRun('subtitle', 'align-subtitles:variant-1', 'SUCCEEDED'),
    );
    repository.stageRuns.set('compose', stageRun('compose', 'compose:variant-1', 'PENDING'));
    repository.dependencies.set('compose', ['clip', 'voice', 'subtitle']);

    const result = await service.queueStageWhenReady('compose');

    expect(result).toEqual({
      blockingStageRunIds: ['voice'],
      outcome: 'BLOCKED',
      stageRunId: 'compose',
    });
    expect(repository.stageRuns.get('compose')?.status).toBe('PENDING');
    expect(repository.queuedStageIds).toEqual([]);
  });

  it('freezes a config snapshot and queues the initial media validation stage', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);

    const result = await service.start({
      configSnapshot: { maxVariants: 2, targetDurationsSeconds: [15, 30] },
      idempotencyKey: 'start-1',
      pipelineVersion: 'v1',
      projectId: 'project-1',
      sourceAsset: {
        bucket: 'gameflow-private',
        checksum: 'a'.repeat(64),
        contentType: 'video/mp4',
        id: 'asset-source',
        objectKey: 'projects/project-1/source.mp4',
        originalName: 'source.mp4',
      },
    });

    expect(result.run.configSnapshot).toEqual({
      maxVariants: 2,
      targetDurationsSeconds: [15, 30],
    });
    expect(result.initialStage).toMatchObject({
      dispatch: {
        jobId: 'stage-1:1',
        queueName: 'media',
        status: 'PENDING',
      },
      stage: {
        scopeId: 'asset-source',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
        status: 'QUEUED',
      },
    });
    expect(repository.dispatchPayloads.get('stage-1')).toMatchObject({
      source: {
        bucket: 'gameflow-private',
        checksumSha256: 'a'.repeat(64),
        contentType: 'video/mp4',
        objectKey: 'projects/project-1/source.mp4',
        originalName: 'source.mp4',
      },
    });
  });

  it('returns the same run and stage for the same start idempotency key', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);
    const input = {
      configSnapshot: { maxVariants: 1 },
      idempotencyKey: 'start-1',
      pipelineVersion: 'v1',
      projectId: 'project-1',
      sourceAsset: {
        bucket: 'gameflow-private',
        checksum: 'b'.repeat(64),
        contentType: 'video/mp4',
        id: 'asset-source',
        objectKey: 'projects/project-1/source.mp4',
        originalName: 'source.mp4',
      },
    } as const;

    const first = await service.start(input);
    const second = await service.start(input);

    expect(second).toEqual(first);
    expect([...repository.runs.values()]).toHaveLength(1);
    expect([...repository.stages.values()]).toHaveLength(1);
  });
});
