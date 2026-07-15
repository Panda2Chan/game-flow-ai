import { Queue, type ConnectionOptions } from 'bullmq';

import { BullMqDispatchQueue, toBullMqJobId } from './bullmq-dispatch-queue';

const runRedisIntegration = process.env.RUN_REDIS_INTEGRATION_TESTS === '1';
const describeWithRedis = runRedisIntegration ? describe : describe.skip;

function redisConnection(): ConnectionOptions {
  const url = new URL(process.env.REDIS_URL ?? 'redis://127.0.0.1:6379');
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.password ? { password: url.password } : {}),
    ...(url.username ? { username: url.username } : {}),
  };
}

describeWithRedis('BullMqDispatchQueue', () => {
  const queueName = `gameflow-dispatch-${process.pid}`;
  const connection = redisConnection();
  let adapter: BullMqDispatchQueue;
  let inspector: Queue;

  beforeEach(async () => {
    adapter = new BullMqDispatchQueue({ connection });
    inspector = new Queue(queueName, { connection });
    await inspector.waitUntilReady();
    await inspector.obliterate({ force: true });
  });

  afterEach(async () => {
    await adapter.close();
    await inspector.obliterate({ force: true });
    await inspector.close();
  });

  it('deduplicates retries while preserving the stageRunId:attempt logical id', async () => {
    const logicalJobId = '11111111-1111-4111-8111-111111111111:1';
    const input = {
      jobId: logicalJobId,
      jobName: 'probe-and-validate',
      payload: { runId: 'run-1' },
      queueName,
    } as const;

    await adapter.enqueue(input);
    await adapter.enqueue(input);

    const jobs = await inspector.getJobs(['wait', 'prioritized', 'delayed']);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      data: { logicalJobId },
      id: toBullMqJobId(logicalJobId),
      name: 'probe-and-validate',
    });
  });
});
