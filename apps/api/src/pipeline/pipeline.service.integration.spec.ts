import { createGameFlowDatabase, type GameFlowDatabase } from '@gameflow/db';

import { PipelineService } from './pipeline.service';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const runIntegration = process.env.RUN_PIPELINE_INTEGRATION === '1' && Boolean(testDatabaseUrl);
const describePipelineIntegration = runIntegration ? describe : describe.skip;

describePipelineIntegration('PipelineService PostgreSQL integration', () => {
  let database: GameFlowDatabase;

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
  });

  beforeEach(async () => database.resetForTests());
  afterAll(async () => database.disconnect());

  it('persists one run and one initial dispatch for repeated start requests', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 2, targetDurationsSeconds: [15, 30] },
      idempotencyKey: 'project-pipeline-integration',
      name: 'pipeline integration',
    });
    const service = new PipelineService(database.repository);
    const input = {
      configSnapshot: project.config,
      idempotencyKey: 'start-v1',
      pipelineVersion: 'v1',
      projectId: project.id,
      sourceAsset: {
        bucket: 'gameflow-private',
        checksum: 'd'.repeat(64),
        contentType: 'video/mp4',
        id: 'source-asset',
        objectKey: 'integration/source.mp4',
        originalName: 'source.mp4',
      },
    } as const;

    const first = await service.start(input);
    const repeated = await service.start(input);

    expect(repeated.run.id).toBe(first.run.id);
    expect(repeated.initialStage.stage.id).toBe(first.initialStage.stage.id);
    expect(repeated.initialStage.dispatch.id).toBe(first.initialStage.dispatch.id);
    expect(repeated.initialStage.dispatch.jobId).toBe(`${first.initialStage.stage.id}:1`);
  });

  it('persists optional skip policies without unlocking strong media dependencies', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'project-stage-gating',
      name: 'stage gating',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: project.config,
      idempotencyKey: 'run-stage-gating',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const transcribe = await database.repository.createStageRun({
      attempt: 1,
      inputHash: '1'.repeat(64),
      pipelineRunId: run.id,
      scopeId: 'source',
      scopeType: 'ASSET',
      stageKey: 'transcribe-source',
      stageVersion: '1',
    });
    const analyze = await database.repository.createStageRun({
      attempt: 1,
      inputHash: '2'.repeat(64),
      pipelineRunId: run.id,
      scopeId: 'source',
      scopeType: 'ASSET',
      stageKey: 'analyze-highlights',
      stageVersion: '1',
    });
    const voice = await database.repository.createStageRun({
      attempt: 1,
      inputHash: '3'.repeat(64),
      pipelineRunId: run.id,
      scopeId: 'variant-1',
      scopeType: 'VARIANT',
      stageKey: 'synthesize-voice:variant-1',
      stageVersion: '1',
    });
    const compose = await database.repository.createStageRun({
      attempt: 1,
      inputHash: '4'.repeat(64),
      pipelineRunId: run.id,
      scopeId: 'variant-1',
      scopeType: 'VARIANT',
      stageKey: 'compose:variant-1',
      stageVersion: '1',
    });
    await database.repository.createStageRunDependency({
      dependsOnStageRunId: transcribe.id,
      stageRunId: analyze.id,
    });
    await database.repository.createStageRunDependency({
      dependsOnStageRunId: voice.id,
      stageRunId: compose.id,
    });
    const service = new PipelineService(database.repository);
    const occurredAt = new Date();

    await service.transitionStage({
      expectedStatus: 'PENDING',
      nextStatus: 'SKIPPED',
      occurredAt,
      stageRunId: transcribe.id,
    });
    await service.transitionStage({
      expectedStatus: 'PENDING',
      nextStatus: 'SKIPPED',
      occurredAt,
      stageRunId: voice.id,
    });

    const analysisQueue = await service.queueStageWhenReady(analyze.id);
    const composeQueue = await service.queueStageWhenReady(compose.id);

    expect(analysisQueue).toMatchObject({
      outcome: 'QUEUED',
      queued: { dispatch: { queueName: 'ai' }, stage: { status: 'QUEUED' } },
    });
    expect(composeQueue).toEqual({
      blockingStageRunIds: [voice.id],
      outcome: 'BLOCKED',
      stageRunId: compose.id,
    });
  });

  it('aggregates mixed persisted variant outcomes into partial success', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 2 },
      idempotencyKey: 'project-run-aggregation',
      name: 'run aggregation',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: project.config,
      idempotencyKey: 'run-aggregation',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const highlight = await database.repository.createHighlight({
      endMs: 10_000,
      evidence: { source: 'fixture' },
      pipelineRunId: run.id,
      rank: 1,
      reason: 'conversion moment',
      score: 0.9,
      startMs: 1_000,
    });
    const first = await database.repository.createVariant({
      highlightId: highlight.id,
      pipelineRunId: run.id,
      scriptStyle: 'CHALLENGE',
      targetDurationSeconds: 15,
    });
    const second = await database.repository.createVariant({
      highlightId: highlight.id,
      pipelineRunId: run.id,
      scriptStyle: 'TUTORIAL',
      targetDurationSeconds: 15,
    });
    await database.repository.updateVariantStatus(first.id, 'SUCCEEDED');
    await database.repository.updateVariantStatus(second.id, 'FAILED');

    const aggregated = await new PipelineService(database.repository).refreshRunStatus(run.id);

    expect(aggregated.status).toBe('PARTIALLY_SUCCEEDED');
  });
});
