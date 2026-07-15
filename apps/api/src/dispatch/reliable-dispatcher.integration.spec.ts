import { createGameFlowDatabase, type GameFlowDatabase } from '@gameflow/db';
import { Queue, type ConnectionOptions } from 'bullmq';

import { BullMqDispatchQueue, toBullMqJobId } from './bullmq-dispatch-queue';
import { ReliableDispatcher } from './reliable-dispatcher';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const runIntegration =
  process.env.RUN_RELIABLE_DISPATCH_INTEGRATION === '1' && Boolean(testDatabaseUrl);
const describeReliableDispatch = runIntegration ? describe : describe.skip;

function redisConnection(): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: url.password } : {}),
    ...(url.username ? { username: url.username } : {}),
  };
}

describeReliableDispatch('PostgreSQL to BullMQ reliable dispatch', () => {
  const connection = redisConnection();
  const queueName = `gameflow-reliable-dispatch-${process.pid}`;
  let database: GameFlowDatabase;
  let queue: BullMqDispatchQueue;
  let inspector: Queue;

  beforeAll(async () => {
    database = createGameFlowDatabase({ databaseUrl: testDatabaseUrl! });
    await database.connect();
  });

  beforeEach(async () => {
    await database.resetForTests();
    queue = new BullMqDispatchQueue({ connection });
    inspector = new Queue(queueName, { connection });
    await inspector.waitUntilReady();
    await inspector.obliterate({ force: true });
  });

  afterEach(async () => {
    await queue.close();
    await inspector.obliterate({ force: true });
    await inspector.close();
  });

  afterAll(async () => {
    await database.disconnect();
  });

  it('commits, claims, enqueues and acknowledges one durable business job', async () => {
    const project = await database.repository.createProject({
      config: { maxVariants: 1 },
      idempotencyKey: 'combined-dispatch-project',
      name: 'Combined dispatch project',
    });
    const run = await database.repository.createPipelineRun({
      configSnapshot: { maxVariants: 1 },
      idempotencyKey: 'combined-dispatch-run',
      pipelineVersion: 'v1',
      projectId: project.id,
    });
    const planned = await database.repository.createStageWithDispatch({
      availableAt: new Date('2030-01-01T00:00:00.000Z'),
      eventType: 'STAGE_QUEUED',
      payload: { projectId: project.id, runId: run.id },
      queueName,
      stage: {
        attempt: 1,
        inputHash: '3'.repeat(64),
        pipelineRunId: run.id,
        scopeId: project.id,
        scopeType: 'PROJECT',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
      },
    });
    const dispatcher = new ReliableDispatcher(database.repository, queue, {
      batchSize: 10,
      claimOwner: 'combined-dispatcher',
      leaseDurationMs: 30_000,
      retryDelayMs: 1_000,
    });

    await expect(dispatcher.dispatchOnce(new Date('2030-01-01T00:00:01.000Z'))).resolves.toEqual({
      claimed: 1,
      dispatched: 1,
      failed: 0,
    });
    await expect(dispatcher.dispatchOnce(new Date('2030-01-01T00:00:02.000Z'))).resolves.toEqual({
      claimed: 0,
      dispatched: 0,
      failed: 0,
    });

    const job = await inspector.getJob(toBullMqJobId(planned.dispatch.jobId));
    expect(job).toMatchObject({
      data: { logicalJobId: planned.dispatch.jobId },
      name: 'probe-and-validate',
    });
  });
});
