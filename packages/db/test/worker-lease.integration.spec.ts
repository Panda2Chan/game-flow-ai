import { createGameFlowDatabase, type GameFlowDatabase } from '../src';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const describeWithDatabase = testDatabaseUrl ? describe : describe.skip;

describeWithDatabase('stage worker leases', () => {
  let database: GameFlowDatabase;

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
  });

  beforeEach(async () => database.resetForTests());
  afterAll(async () => database.disconnect());

  async function createQueuedStage(suffix: string) {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: `worker-project-${suffix}`,
      name: `Worker project ${suffix}`,
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: project.config,
      idempotencyKey: `worker-run-${suffix}`,
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    return database.repository.createStageWithDispatch({
      eventType: 'STAGE_QUEUED',
      payload: { runId: run.id },
      queueName: 'media',
      stage: {
        attempt: 1,
        inputHash: suffix.padEnd(64, 'a').slice(0, 64),
        pipelineRunId: run.id,
        scopeId: project.id,
        scopeType: 'PROJECT',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
      },
    });
  }

  it('allows only one concurrent worker to renew and commit a stage result', async () => {
    const planned = await createQueuedStage('1');
    const now = new Date('2030-01-01T00:00:00.000Z');
    const [workerA, workerB] = await Promise.all([
      database.repository.claimStageRun({
        leaseDurationMs: 30_000,
        now,
        stageRunId: planned.stage.id,
        workerId: 'worker-a',
      }),
      database.repository.claimStageRun({
        leaseDurationMs: 30_000,
        now,
        stageRunId: planned.stage.id,
        workerId: 'worker-b',
      }),
    ]);
    const winner = workerA ?? workerB;
    const loserId = winner?.leaseOwner === 'worker-a' ? 'worker-b' : 'worker-a';

    expect([workerA, workerB].filter(Boolean)).toHaveLength(1);
    expect(winner).not.toBeNull();
    await expect(
      database.repository.heartbeatStageRun({
        leaseDurationMs: 30_000,
        now: new Date('2030-01-01T00:00:01.000Z'),
        stageRunId: planned.stage.id,
        workerId: loserId,
      }),
    ).resolves.toBe(false);
    await expect(
      database.repository.heartbeatStageRun({
        leaseDurationMs: 30_000,
        now: new Date('2030-01-01T00:00:01.000Z'),
        stageRunId: planned.stage.id,
        workerId: winner!.leaseOwner,
      }),
    ).resolves.toBe(true);
    await expect(
      database.repository.completeStageRun({
        now: new Date('2030-01-01T00:00:02.000Z'),
        result: { checksum: 'result-1' },
        stageRunId: planned.stage.id,
        workerId: loserId,
      }),
    ).resolves.toBe(false);
    await expect(
      database.repository.completeStageRun({
        now: new Date('2030-01-01T00:00:02.000Z'),
        result: { checksum: 'result-1' },
        stageRunId: planned.stage.id,
        workerId: winner!.leaseOwner,
      }),
    ).resolves.toBe(true);
    await expect(
      database.repository.claimStageRun({
        leaseDurationMs: 30_000,
        now: new Date('2030-01-01T00:01:00.000Z'),
        stageRunId: planned.stage.id,
        workerId: 'worker-c',
      }),
    ).resolves.toBeNull();
  });

  it('lets a second worker recover an expired lease and rejects the stale completion', async () => {
    const planned = await createQueuedStage('2');
    await database.repository.claimStageRun({
      leaseDurationMs: 10_000,
      now: new Date('2030-01-01T00:00:00.000Z'),
      stageRunId: planned.stage.id,
      workerId: 'worker-a',
    });
    const recovered = await database.repository.claimStageRun({
      leaseDurationMs: 10_000,
      now: new Date('2030-01-01T00:00:11.000Z'),
      stageRunId: planned.stage.id,
      workerId: 'worker-b',
    });

    expect(recovered?.leaseOwner).toBe('worker-b');
    await expect(
      database.repository.completeStageRun({
        now: new Date('2030-01-01T00:00:12.000Z'),
        result: { stale: true },
        stageRunId: planned.stage.id,
        workerId: 'worker-a',
      }),
    ).resolves.toBe(false);
    await expect(
      database.repository.failStageRun({
        error: { category: 'INPUT', code: 'CORRUPT_MEDIA' },
        now: new Date('2030-01-01T00:00:12.000Z'),
        stageRunId: planned.stage.id,
        workerId: 'worker-b',
      }),
    ).resolves.toBe(true);
    await expect(database.repository.isStageCancellationRequested(planned.stage.id)).resolves.toBe(
      false,
    );
  });
});
