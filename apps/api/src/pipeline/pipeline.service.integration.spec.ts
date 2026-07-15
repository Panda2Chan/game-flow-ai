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
      sourceAsset: { checksum: 'd'.repeat(64), id: 'source-asset' },
    } as const;

    const first = await service.start(input);
    const repeated = await service.start(input);

    expect(repeated.run.id).toBe(first.run.id);
    expect(repeated.initialStage.stage.id).toBe(first.initialStage.stage.id);
    expect(repeated.initialStage.dispatch.id).toBe(first.initialStage.dispatch.id);
    expect(repeated.initialStage.dispatch.jobId).toBe(`${first.initialStage.stage.id}:1`);
  });
});
