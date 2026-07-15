import { z } from 'zod';

export const assetRoleSchema = z.enum(['SOURCE_VIDEO', 'REFERENCE_VIDEO']);
export type AssetRole = z.infer<typeof assetRoleSchema>;

export const rightsBasisSchema = z.enum(['OWNED', 'LICENSED', 'PUBLIC_DOMAIN', 'OTHER_AUTHORIZED']);
export type RightsBasis = z.infer<typeof rightsBasisSchema>;

export const uploadSessionStatusSchema = z.enum([
  'PENDING',
  'UPLOADING',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
]);
export type UploadSessionStatus = z.infer<typeof uploadSessionStatusSchema>;

export const assetStatusSchema = z.enum([
  'QUARANTINED',
  'VALIDATING',
  'READY',
  'REJECTED',
  'DELETED',
]);
export type AssetStatus = z.infer<typeof assetStatusSchema>;

export const pipelineRunStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'PARTIALLY_SUCCEEDED',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
]);
export type PipelineRunStatus = z.infer<typeof pipelineRunStatusSchema>;

export const stageRunStatusSchema = z.enum([
  'PENDING',
  'QUEUED',
  'RUNNING',
  'RETRY_WAIT',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'SKIPPED',
]);
export type StageRunStatus = z.infer<typeof stageRunStatusSchema>;

export type ContractJsonValue =
  | boolean
  | number
  | string
  | null
  | readonly ContractJsonValue[]
  | { readonly [key: string]: ContractJsonValue };

const isContractJsonValue = (value: unknown): value is ContractJsonValue => {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every(isContractJsonValue);
  if (typeof value !== 'object') return false;
  return Object.values(value).every(isContractJsonValue);
};

export const stageJobEnvelopeSchema = z
  .object({
    schemaVersion: z.literal('1'),
    logicalJobId: z
      .string()
      .trim()
      .regex(/^[0-9a-f-]{36}:[1-9][0-9]*$/i),
    stageRunId: z.string().uuid(),
    attempt: z.number().int().positive(),
    pipelineRunId: z.string().uuid(),
    stageKey: z.string().trim().min(1).max(96),
    stageVersion: z.string().trim().min(1).max(32),
    scopeType: z.string().trim().min(1).max(32),
    scopeId: z.string().trim().min(1).max(128),
    payload: z.custom<ContractJsonValue>(isContractJsonValue, 'payload must be JSON-compatible'),
  })
  .strict();
export type StageJobEnvelope = z.infer<typeof stageJobEnvelopeSchema>;

export const probeMediaStagePayloadSchema = z
  .object({
    assetId: z.string().uuid(),
    inputHash: z.string().regex(/^[a-f0-9]{64}$/),
    pipelineRunId: z.string().uuid(),
    source: z
      .object({
        bucket: z.string().trim().min(3).max(63),
        checksumSha256: z.string().regex(/^[a-f0-9]{64}$/),
        contentType: z.enum(['video/mp4', 'video/quicktime']),
        objectKey: z.string().trim().min(1).max(512),
        originalName: z.string().trim().min(1).max(255),
      })
      .strict(),
    stageKey: z.literal('probe-and-validate'),
  })
  .strict();
export type ProbeMediaStagePayload = z.infer<typeof probeMediaStagePayloadSchema>;

export const variantStatusSchema = z.enum([
  'PENDING',
  'RUNNING',
  'SUCCEEDED',
  'FAILED',
  'BLOCKED',
  'CANCELLED',
]);
export type VariantStatus = z.infer<typeof variantStatusSchema>;

export const exportStatusSchema = z.enum([
  'PENDING',
  'RENDERING',
  'QUALITY_CHECKING',
  'READY',
  'QUALITY_FAILED',
  'BLOCKED',
  'FAILED',
]);
export type ExportStatus = z.infer<typeof exportStatusSchema>;

export const scriptStyleSchema = z.enum([
  'ENERGETIC',
  'TACTICAL',
  'HUMOROUS',
  'STORYTELLING',
  'CONCISE',
]);
export type ScriptStyle = z.infer<typeof scriptStyleSchema>;

export const targetDurationSecondsSchema = z.union([
  z.literal(15),
  z.literal(30),
  z.literal(45),
  z.literal(60),
]);

export const platformSchema = z.enum([
  'DOUYIN',
  'KUAISHOU',
  'BILIBILI',
  'XIAOHONGSHU',
  'WECHAT_CHANNELS',
]);
export type Platform = z.infer<typeof platformSchema>;

const singleLineTextSchema = (maxLength: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(maxLength)
    .refine(
      (value) =>
        [...value].every((character) => {
          const codePoint = character.codePointAt(0)!;
          return codePoint > 31 && codePoint !== 127;
        }),
      'must be a single line without control characters',
    );

export const promotionBriefSchema = z
  .object({
    schemaVersion: z.literal('1'),
    gameName: singleLineTextSchema(80),
    gameCategory: z.literal('H5_MINI_GAME'),
    conversionObjective: z.literal('OPEN_H5_GAME'),
    targetAudience: singleLineTextSchema(160),
    targetPlatforms: z
      .array(platformSchema)
      .min(1)
      .max(5)
      .refine((values) => new Set(values).size === values.length, {
        message: 'target platforms must be unique',
      }),
  })
  .strict();
export type PromotionBrief = z.infer<typeof promotionBriefSchema>;

export const createProjectInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    targetDurationsSeconds: z
      .array(targetDurationSecondsSchema)
      .min(1)
      .max(4)
      .refine((values) => new Set(values).size === values.length, {
        message: 'target durations must be unique',
      }),
    scriptStyle: scriptStyleSchema,
    maxVariants: z.number().int().min(1).max(8),
    promotionBrief: promotionBriefSchema,
  })
  .strict();
export type CreateProjectInput = z.infer<typeof createProjectInputSchema>;

export const createUploadInputSchema = z.object({
  role: assetRoleSchema,
  filename: z.string().trim().min(1).max(255),
  contentType: z.enum(['video/mp4', 'video/quicktime']),
  sizeBytes: z.number().int().positive(),
  rights: z
    .object({
      basis: rightsBasisSchema,
      termsVersion: z.string().trim().min(1).max(32),
      acknowledged: z.literal(true),
    })
    .optional(),
});
export type CreateUploadInput = z.infer<typeof createUploadInputSchema>;

export const highlightSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    score: z.number().min(0).max(1),
    reason: z.string().trim().min(1).max(280),
    evidenceIds: z.array(z.string().trim().min(1)).min(1),
  })
  .refine((value) => value.endMs > value.startMs, {
    message: 'highlight endMs must be greater than startMs',
    path: ['endMs'],
  });
export type Highlight = z.infer<typeof highlightSchema>;

export const pipelineErrorCategorySchema = z.enum([
  'TRANSIENT',
  'INPUT',
  'PROVIDER_OUTPUT',
  'SYSTEM',
  'CANCELLED',
]);

export const pipelineErrorSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9_]+$/),
  category: pipelineErrorCategorySchema,
  message: z.string().trim().min(1).max(500),
  recoverable: z.boolean(),
  recoveryAction: z
    .string()
    .trim()
    .regex(/^[A-Z][A-Z0-9_]+$/)
    .optional(),
});
export type PipelineError = z.infer<typeof pipelineErrorSchema>;

export const originalityDecisionSchema = z.enum(['PASS', 'REWRITE_REQUIRED', 'BLOCKED']);
export type OriginalityDecision = z.infer<typeof originalityDecisionSchema>;
