import { createGameFlowDatabase, type GameFlowDatabase } from '../src';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase('reliable dispatch repository', () => {
  let database: GameFlowDatabase;

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
  });

  beforeEach(async () => {
    await database.resetForTests();
  });

  afterAll(async () => {
    await database.disconnect();
  });

  it('commits a stage and dispatch together, then retries the same logical job after failure', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'dispatch-project',
      name: 'Dispatch project',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1 },
      idempotencyKey: 'dispatch-run',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const planned = await database.repository.createStageWithDispatch({
      availableAt: new Date('2030-01-01T00:00:00.000Z'),
      eventType: 'STAGE_QUEUED',
      payload: { projectId: project.id, runId: run.id },
      queueName: 'media',
      stage: {
        attempt: 1,
        inputHash: '2'.repeat(64),
        pipelineRunId: run.id,
        scopeId: project.id,
        scopeType: 'PROJECT',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
      },
    });
    expect(planned.dispatch.jobId).toBe(`${planned.stage.id}:1`);

    const claimTime = new Date('2030-01-01T00:00:01.000Z');
    const [firstClaim, concurrentClaim] = await Promise.all([
      database.repository.claimPendingDispatches({
        claimOwner: 'dispatcher-a',
        leaseDurationMs: 30_000,
        limit: 1,
        now: claimTime,
      }),
      database.repository.claimPendingDispatches({
        claimOwner: 'dispatcher-b',
        leaseDurationMs: 30_000,
        limit: 1,
        now: claimTime,
      }),
    ]);
    expect([...firstClaim, ...concurrentClaim]).toHaveLength(1);
    const claimed = [...firstClaim, ...concurrentClaim][0]!;

    const retryAt = new Date('2030-01-01T00:01:00.000Z');
    await database.repository.markDispatchFailed({
      claimOwner: claimed.claimOwner,
      dispatchId: claimed.id,
      error: 'redis temporarily unavailable',
      nextAttemptAt: retryAt,
    });
    await expect(
      database.repository.claimPendingDispatches({
        claimOwner: 'dispatcher-c',
        leaseDurationMs: 30_000,
        limit: 1,
        now: new Date('2030-01-01T00:00:30.000Z'),
      }),
    ).resolves.toEqual([]);

    const retryClaim = await database.repository.claimPendingDispatches({
      claimOwner: 'dispatcher-c',
      leaseDurationMs: 30_000,
      limit: 1,
      now: retryAt,
    });
    expect(retryClaim).toHaveLength(1);
    expect(retryClaim[0]).toMatchObject({
      id: planned.dispatch.id,
      jobId: planned.dispatch.jobId,
      status: 'FAILED',
    });
    await database.repository.markDispatchSucceeded({
      claimOwner: 'dispatcher-c',
      dispatchId: planned.dispatch.id,
      dispatchedAt: retryAt,
    });
    await expect(
      database.repository.claimPendingDispatches({
        claimOwner: 'dispatcher-d',
        leaseDurationMs: 30_000,
        limit: 1,
        now: new Date('2030-01-01T00:02:00.000Z'),
      }),
    ).resolves.toEqual([]);
  });
});
