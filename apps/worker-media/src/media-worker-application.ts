import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Worker, type ConnectionOptions } from 'bullmq';
import { parseEnv } from '@gameflow/config';
import type { StageJobEnvelope } from '@gameflow/contracts';
import { createGameFlowDatabase } from '@gameflow/db';
import { S3StorageAdapter } from '@gameflow/storage';
import { WorkerRunner, type WorkerRunResult } from '@gameflow/worker-runtime';

import { createProbeStageHandler } from './probe-stage-handler';
import { createRenderPromotionHandler } from './render-promotion-handler';
import { createStageJobProcessor } from './stage-job-processor';

export interface MediaWorkerApplication {
  close(): Promise<void>;
  start(): Promise<void>;
}

const redisConnection = (redisUrl: string): ConnectionOptions => {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: url.username } : {}),
    ...(url.password ? { password: url.password } : {}),
  };
};

export function createMediaWorkerApplication(
  environment: NodeJS.ProcessEnv = process.env,
): MediaWorkerApplication {
  const env = parseEnv(environment);
  const database = createGameFlowDatabase({ databaseUrl: env.DATABASE_URL });
  const storage = new S3StorageAdapter({
    credentials: {
      accessKeyId: env.S3_ACCESS_KEY,
      secretAccessKey: env.S3_SECRET_KEY,
    },
    endpoint: env.S3_ENDPOINT,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    region: env.S3_REGION,
  });
  const runner = new WorkerRunner({
    heartbeatIntervalMs: env.STAGE_HEARTBEAT_SECONDS * 1_000,
    leaseDurationMs: env.STAGE_LEASE_SECONDS * 1_000,
    leases: database.repository,
    workerId: `media-${process.pid}-${randomUUID()}`,
  });
  const processJob = createStageJobProcessor({
    handlers: {
      'probe-and-validate': createProbeStageHandler({
        limits: {
          maxBytes: env.SOURCE_MAX_BYTES,
          maxDurationMs: env.SOURCE_MAX_DURATION_SECONDS * 1_000,
        },
        rootDirectory: environment.GAMEFLOW_TEMP_ROOT ?? join(tmpdir(), 'gameflow-media'),
        storage,
      }),
      'render-promotion-video': createRenderPromotionHandler({
        maxWorkspaceBytes: env.SOURCE_MAX_BYTES * 2,
        rootDirectory: environment.GAMEFLOW_TEMP_ROOT ?? join(tmpdir(), 'gameflow-media'),
        storage,
      }),
    },
    runner,
  });
  let worker: Worker<StageJobEnvelope, WorkerRunResult> | undefined;
  let closePromise: Promise<void> | undefined;

  return {
    async start() {
      if (worker !== undefined) return;
      await database.connect();
      worker = new Worker<StageJobEnvelope, WorkerRunResult>('media', (job) => processJob(job), {
        connection: redisConnection(env.REDIS_URL),
        concurrency: 2,
      });
      await worker.waitUntilReady();
    },
    async close() {
      if (closePromise !== undefined) return closePromise;
      closePromise = (async () => {
        await worker?.close();
        worker = undefined;
        await database.disconnect();
      })();
      return closePromise;
    },
  };
}
