import type {
  CreatePipelineRunParams,
  CreateStageWithDispatchParams,
  PipelineRunRecord,
  StageWithDispatchRecord,
} from '@gameflow/db';

import { PipelineService, type PipelineRepositoryPort } from './pipeline.service';

class InMemoryPipelineRepository implements PipelineRepositoryPort {
  readonly runs = new Map<string, PipelineRunRecord>();
  readonly stages = new Map<string, StageWithDispatchRecord>();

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
    return record;
  }
}

describe('PipelineService', () => {
  it('freezes a config snapshot and queues the initial media validation stage', async () => {
    const repository = new InMemoryPipelineRepository();
    const service = new PipelineService(repository);

    const result = await service.start({
      configSnapshot: { maxVariants: 2, targetDurationsSeconds: [15, 30] },
      idempotencyKey: 'start-1',
      pipelineVersion: 'v1',
      projectId: 'project-1',
      sourceAsset: { checksum: 'a'.repeat(64), id: 'asset-source' },
    });

    expect(result.run.configSnapshot).toEqual({
      maxVariants: 2,
      targetDurationsSeconds: [15, 30],
    });
    expect(result.initialStage).toMatchObject({
      dispatch: { jobId: 'stage-1:1', queueName: 'media', status: 'PENDING' },
      stage: {
        scopeId: 'asset-source',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
        status: 'QUEUED',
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
      sourceAsset: { checksum: 'b'.repeat(64), id: 'asset-source' },
    } as const;

    const first = await service.start(input);
    const second = await service.start(input);

    expect(second).toEqual(first);
    expect([...repository.runs.values()]).toHaveLength(1);
    expect([...repository.stages.values()]).toHaveLength(1);
  });
});
