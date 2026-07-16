import { z } from 'zod';

const integerFromEnv = (minimum: number, maximum: number, defaultValue: number) =>
  z.coerce.number().int().min(minimum).max(maximum).default(defaultValue);

const positiveNumberFromEnv = (defaultValue: number) =>
  z.coerce.number().positive().default(defaultValue);

const booleanFromEnv = (defaultValue: boolean) =>
  z.preprocess((value) => {
    if (value === 'true') return true;
    if (value === 'false') return false;
    return value;
  }, z.boolean().default(defaultValue));

const optionalStringFromEnv = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalUrlFromEnv = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z.string().url().optional(),
);

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: integerFromEnv(1, 65_535, 3001),
    WEB_PORT: integerFromEnv(1, 65_535, 3000),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
    DATABASE_URL: z.string().url().startsWith('postgresql://'),
    REDIS_URL: z.string().url().startsWith('redis://'),
    S3_ENDPOINT: z.string().url(),
    S3_PUBLIC_ENDPOINT: z.string().url().optional(),
    S3_REGION: z.string().trim().min(1).default('us-east-1'),
    S3_ACCESS_KEY: z.string().trim().min(1),
    S3_SECRET_KEY: z.string().trim().min(8),
    S3_BUCKET: z
      .string()
      .trim()
      .regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    S3_FORCE_PATH_STYLE: booleanFromEnv(true),
    SIGNED_URL_TTL_SECONDS: integerFromEnv(60, 3_600, 900),
    AI_PROVIDER: z.enum(['fake', 'openai']).default('fake'),
    OPENAI_API_KEY: optionalStringFromEnv,
    OPENAI_BASE_URL: optionalUrlFromEnv,
    OPENAI_RESPONSES_MODEL: z.string().trim().min(1).default('gpt-5-mini'),
    OPENAI_TRANSCRIPTION_MODEL: z.string().trim().min(1).default('gpt-4o-mini-transcribe'),
    OPENAI_TTS_MODEL: z.string().trim().min(1).default('gpt-4o-mini-tts'),
    OPENAI_IMAGE_MODEL: z.string().trim().min(1).default('gpt-image-2'),
    OPENAI_MAX_COST_USD_PER_RUN: positiveNumberFromEnv(3),
    OPENAI_TIMEOUT_MS: integerFromEnv(1_000, 300_000, 60_000),
    AI_MAX_CONCURRENCY: integerFromEnv(1, 16, 2),
    SOURCE_MAX_BYTES: integerFromEnv(1_048_576, 21_474_836_480, 10_737_418_240),
    SOURCE_MAX_DURATION_SECONDS: integerFromEnv(15, 21_600, 7_200),
    REFERENCE_MAX_BYTES: integerFromEnv(1_048_576, 5_368_709_120, 2_147_483_648),
    REFERENCE_MAX_DURATION_SECONDS: integerFromEnv(15, 3_600, 600),
    MULTIPART_PART_SIZE_BYTES: integerFromEnv(5_242_880, 536_870_912, 33_554_432),
    MAX_VARIANTS_PER_RUN: integerFromEnv(1, 8, 8),
    MAX_HIGHLIGHTS_PER_RUN: integerFromEnv(1, 16, 8),
    MAX_REFERENCE_FRAMES: integerFromEnv(4, 120, 48),
    ORIGINALITY_MAX_CONTIGUOUS_CJK_CHARS: integerFromEnv(4, 40, 12),
    ORIGINALITY_MAX_CONTIGUOUS_WORDS: integerFromEnv(4, 24, 8),
    ORIGINALITY_MAX_REWRITES: integerFromEnv(0, 1, 1),
    STAGE_MAX_ATTEMPTS: integerFromEnv(1, 5, 3),
    STAGE_LEASE_SECONDS: integerFromEnv(15, 3_600, 120),
    STAGE_HEARTBEAT_SECONDS: integerFromEnv(5, 300, 30),
    SOURCE_RETENTION_DAYS: integerFromEnv(1, 365, 30),
    REFERENCE_RETENTION_DAYS: integerFromEnv(1, 90, 7),
    EXPORT_RETENTION_DAYS: integerFromEnv(1, 365, 30),
    TEMP_RETENTION_HOURS: integerFromEnv(1, 168, 24),
    PIPELINE_V1_ENABLED: booleanFromEnv(false),
    REMOTE_CONTROL_PLANE_PROTECTED: booleanFromEnv(false),
  })
  .superRefine((env, context) => {
    if (env.AI_PROVIDER === 'openai' && !env.OPENAI_API_KEY) {
      context.addIssue({
        code: 'custom',
        path: ['OPENAI_API_KEY'],
        message: 'OPENAI_API_KEY is required when AI_PROVIDER=openai',
      });
    }

    if (env.NODE_ENV === 'production' && env.AI_PROVIDER !== 'openai') {
      context.addIssue({
        code: 'custom',
        path: ['AI_PROVIDER'],
        message: 'production must use the real OpenAI provider',
      });
    }

    if (env.NODE_ENV === 'production' && !env.REMOTE_CONTROL_PLANE_PROTECTED) {
      context.addIssue({
        code: 'custom',
        path: ['REMOTE_CONTROL_PLANE_PROTECTED'],
        message: 'production control plane must be protected',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(input: NodeJS.ProcessEnv | Record<string, string | undefined>): AppEnv {
  const result = envSchema.safeParse(input);
  if (result.success) {
    return result.data;
  }

  const details = result.error.issues
    .map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${details}`);
}
