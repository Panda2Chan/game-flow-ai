import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Worker, type ConnectionOptions } from 'bullmq';
import {
  createOpenAiSdkClient,
  DeterministicFakeAiProvider,
  OpenAiProvider,
  type AiProviderBundle,
} from '@gameflow/ai';
import { parseEnv, type AppEnv } from '@gameflow/config';
import { stageJobEnvelopeSchema, type StageJobEnvelope } from '@gameflow/contracts';
import { createGameFlowDatabase } from '@gameflow/db';
import { S3StorageAdapter } from '@gameflow/storage';
import { WorkerRunner, type WorkerRunResult } from '@gameflow/worker-runtime';

import { FfprobeAudioAdapter } from './ffprobe-audio.adapter';
import { MacOsSaySpeechProvider } from './macos-say-speech-provider';
import { createPromotionContentHandler } from './promotion-content-handler';

const redisConnection = (redisUrl: string): ConnectionOptions => {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    ...(url.username ? { username: url.username } : {}),
    ...(url.password ? { password: url.password } : {}),
  };
};

const createProvider = (env: AppEnv): AiProviderBundle => {
  if (env.AI_PROVIDER === 'fake') return new DeterministicFakeAiProvider();
  return new OpenAiProvider({
    client: createOpenAiSdkClient({
      apiKey: env.OPENAI_API_KEY!,
      ...(env.OPENAI_BASE_URL === undefined ? {} : { baseURL: env.OPENAI_BASE_URL }),
      maxRetries: 1,
      timeoutMs: env.OPENAI_TIMEOUT_MS,
    }),
    models: {
      image: env.OPENAI_IMAGE_MODEL,
      responses: env.OPENAI_RESPONSES_MODEL,
      transcription: env.OPENAI_TRANSCRIPTION_MODEL,
      tts: env.OPENAI_TTS_MODEL,
    },
    promptVersions: {
      highlight: 'v1',
      referenceStyle: 'v1',
      script: 'v1-h5-promotion',
      subtitle: 'v1',
      title: 'v1-h5-promotion',
    },
    referenceStyleSchemaVersion: '1.0.0',
    speechResponseFormat: 'mp3',
    voiceCatalog: { GF_ENERGETIC_01: 'verse', GF_NEUTRAL_01: 'coral' },
  });
};

export function createAiWorkerApplication(environment: NodeJS.ProcessEnv = process.env) {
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
    workerId: `ai-${process.pid}-${randomUUID()}`,
  });
  const handler = createPromotionContentHandler({
    mediaProbe: new FfprobeAudioAdapter({
      maxBytes: Math.min(env.SOURCE_MAX_BYTES, 64 * 1_024 * 1_024),
      rootDirectory: environment.GAMEFLOW_TEMP_ROOT ?? join(tmpdir(), 'gameflow-ai'),
    }),
    provider: createProvider(env),
    ...(process.platform === 'darwin'
      ? {
          speechFallback: new MacOsSaySpeechProvider({
            maxBytes: 64 * 1_024 * 1_024,
            rootDirectory: environment.GAMEFLOW_TEMP_ROOT ?? join(tmpdir(), 'gameflow-ai'),
          }),
        }
      : {}),
    storage,
  });
  let worker: Worker<StageJobEnvelope, WorkerRunResult> | undefined;
  let closePromise: Promise<void> | undefined;

  return {
    async start() {
      if (worker !== undefined) return;
      await database.connect();
      worker = new Worker<StageJobEnvelope, WorkerRunResult>(
        'ai',
        async (job) => {
          const envelope = stageJobEnvelopeSchema.parse(job.data);
          if (
            job.name !== envelope.stageKey ||
            envelope.stageKey !== 'generate-promotion-content'
          ) {
            throw new Error('Unsupported or mismatched AI stage job');
          }
          return runner.run(envelope.stageRunId, (context) => handler(envelope, context));
        },
        {
          connection: redisConnection(env.REDIS_URL),
          concurrency: env.AI_MAX_CONCURRENCY,
        },
      );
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
