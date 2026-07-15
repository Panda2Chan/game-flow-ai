import { z } from 'zod';

const integerRangeSchema = (minimum: number, maximum: number) =>
  z
    .tuple([z.number().int().min(minimum).max(maximum), z.number().int().min(minimum).max(maximum)])
    .refine(([start, end]) => end >= start, {
      message: 'range end must be greater than or equal to start',
    });

export const providerUsageSchema = z
  .object({
    inputTokens: z.number().int().min(0).optional(),
    outputTokens: z.number().int().min(0).optional(),
    audioInputSeconds: z.number().min(0).optional(),
    audioOutputSeconds: z.number().min(0).optional(),
    generatedImages: z.number().int().min(0).optional(),
  })
  .strict();
export type ProviderUsage = z.infer<typeof providerUsageSchema>;

export const providerMetadataSchema = z
  .object({
    provider: z.string().trim().min(1).max(64),
    model: z.string().trim().min(1).max(128),
    durationMs: z.number().int().min(0),
    usage: providerUsageSchema,
  })
  .strict();
export type ProviderMetadata = z.infer<typeof providerMetadataSchema>;

const providerOutputSchema = <T extends z.ZodType>(data: T) =>
  z
    .object({
      data,
      metadata: providerMetadataSchema,
    })
    .strict();

export const untrustedTextSchema = z
  .object({
    trust: z.literal('UNTRUSTED'),
    content: z.string().max(100_000),
  })
  .strict();
export type UntrustedText = z.infer<typeof untrustedTextSchema>;

export const timedUntrustedTextSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    text: untrustedTextSchema,
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'segment endMs must be greater than startMs',
    path: ['endMs'],
  });

export const sourceEvidenceSchema = z
  .object({
    id: z.string().trim().min(1).max(128),
    kind: z.enum(['FRAME', 'TRANSCRIPT', 'SCENE', 'MEDIA_FACT']),
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    summary: z.string().trim().min(1).max(280),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'source evidence endMs must be greater than startMs',
    path: ['endMs'],
  });
export type SourceEvidence = z.infer<typeof sourceEvidenceSchema>;

const nonEmptyBytesSchema = (maximumBytes: number) =>
  z
    .instanceof(Uint8Array)
    .refine((bytes) => bytes.byteLength > 0, { message: 'binary input must not be empty' })
    .refine((bytes) => bytes.byteLength <= maximumBytes, {
      message: `binary input must not exceed ${maximumBytes} bytes`,
    });

const safeFilenameSchema = z
  .string()
  .trim()
  .min(1)
  .max(128)
  .refine(
    (filename) =>
      !filename.includes('/') &&
      !filename.includes('\\') &&
      Array.from(filename).every((character) => (character.codePointAt(0) ?? 0) > 31),
    { message: 'filename must be a safe basename' },
  );

export const audioChunkSchema = z
  .object({
    bytes: nonEmptyBytesSchema(32 * 1_024 * 1_024),
    filename: safeFilenameSchema,
    contentType: z.enum([
      'audio/flac',
      'audio/m4a',
      'audio/mp4',
      'audio/mpeg',
      'audio/ogg',
      'audio/wav',
      'audio/webm',
    ]),
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'audio chunk endMs must be greater than startMs',
    path: ['endMs'],
  });

export const transcriptionInputSchema = z
  .object({
    audioAssetId: z.string().trim().min(1).max(128),
    durationMs: z.number().int().positive(),
    language: z.enum(['zh', 'en', 'auto']),
    audioChunks: z.array(audioChunkSchema).min(1).max(1_000),
  })
  .strict()
  .superRefine((input, context) => {
    input.audioChunks.forEach((chunk, index) => {
      if (chunk.endMs > input.durationMs) {
        context.addIssue({
          code: 'custom',
          path: ['audioChunks', index, 'endMs'],
          message: 'audio chunk must be inside source duration',
        });
      }
    });
  });
export type TranscriptionInput = z.infer<typeof transcriptionInputSchema>;

export const transcriptionSegmentSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    text: z.string().trim().min(1).max(2_000),
    confidence: z.number().min(0).max(1).nullable(),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'transcription segment endMs must be greater than startMs',
    path: ['endMs'],
  });

export const transcriptionDataSchema = z
  .object({
    language: z.string().trim().min(1).max(16),
    segments: z.array(transcriptionSegmentSchema),
  })
  .strict();
export const transcriptionOutputSchema = providerOutputSchema(transcriptionDataSchema);
export type TranscriptionOutput = z.infer<typeof transcriptionOutputSchema>;

export const highlightAnalysisInputSchema = z
  .object({
    durationMs: z.number().int().positive(),
    frames: z
      .array(
        z
          .object({
            evidenceId: z.string().trim().min(1).max(128),
            timestampMs: z.number().int().min(0),
            mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
            imageBytes: nonEmptyBytesSchema(10 * 1_024 * 1_024),
          })
          .strict(),
      )
      .max(120),
    transcript: z.array(timedUntrustedTextSchema).max(10_000),
    mediaSummary: z
      .object({
        width: z.number().int().positive(),
        height: z.number().int().positive(),
        framesPerSecond: z.number().positive().max(240),
        hasAudio: z.boolean(),
      })
      .strict(),
  })
  .strict()
  .superRefine((input, context) => {
    input.frames.forEach((frame, index) => {
      if (frame.timestampMs > input.durationMs) {
        context.addIssue({
          code: 'custom',
          path: ['frames', index, 'timestampMs'],
          message: 'frame timestamp must be inside source duration',
        });
      }
    });
  });
export type HighlightAnalysisInput = z.infer<typeof highlightAnalysisInputSchema>;

export const highlightCandidateSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    score: z.number().min(0).max(1),
    reason: z.string().trim().min(1).max(280),
    evidenceIds: z.array(z.string().trim().min(1).max(128)).min(1),
    suggestedDurationSeconds: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'highlight endMs must be greater than startMs',
    path: ['endMs'],
  });

export const highlightAnalysisDataSchema = z
  .object({
    outcome: z.enum(['FOUND', 'NOT_FOUND']),
    highlights: z.array(highlightCandidateSchema).max(16),
  })
  .strict()
  .superRefine((result, context) => {
    if ((result.outcome === 'FOUND') !== result.highlights.length > 0) {
      context.addIssue({ code: 'custom', message: 'outcome and highlight count must agree' });
    }
  });
export const highlightAnalysisOutputSchema = providerOutputSchema(highlightAnalysisDataSchema);
export type HighlightAnalysisOutput = z.infer<typeof highlightAnalysisOutputSchema>;

export const styleAvailabilitySchema = z.enum(['AVAILABLE', 'LOW_CONFIDENCE', 'UNAVAILABLE']);

export const styleEvidenceSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    confidence: z.number().min(0).max(1),
    observedPattern: z.string().trim().min(1).max(120),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'style evidence endMs must be greater than startMs',
    path: ['endMs'],
  });

const evidenceListSchema = z.array(styleEvidenceSchema).max(24);
const availabilityFields = { availability: styleAvailabilitySchema, evidence: evidenceListSchema };

export const openingStyleSchema = z
  .object({
    ...availabilityFields,
    hookType: z.enum(['RESULT_FIRST', 'QUESTION', 'CONFLICT', 'PROMISE', 'CONTEXT_FIRST']),
    durationMsRange: integerRangeSchema(0, 15_000),
    visualEntry: z.enum(['ACTION_FIRST', 'CONTEXT_FIRST', 'TEXT_FIRST']),
    narrationEntry: z.enum(['IMMEDIATE', 'DELAYED', 'NONE']),
  })
  .strict();

export const pacingStyleSchema = z
  .object({
    ...availabilityFields,
    shotDurationMsRange: integerRangeSchema(100, 30_000),
    cutDensity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    informationDensity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    wordsPerMinuteRange: integerRangeSchema(0, 400),
    pauseStyle: z.enum(['SHORT', 'MEDIUM', 'LONG', 'NOT_APPLICABLE']),
  })
  .strict();

export const narrationStyleSchema = z
  .object({
    ...availabilityFields,
    tone: z.enum(['DIRECT', 'ANALYTICAL', 'PLAYFUL', 'DRAMATIC', 'CALM', 'NOT_APPLICABLE']),
    energy: z.enum(['LOW', 'MEDIUM', 'HIGH', 'NOT_APPLICABLE']),
    pointOfView: z.enum(['FIRST_PERSON', 'SECOND_PERSON', 'THIRD_PERSON', 'NOT_APPLICABLE']),
    sentencePattern: z.enum(['SHORT', 'MIXED', 'LONG', 'NOT_APPLICABLE']),
    emotionalArc: z.enum(['STEADY', 'BUILD_TO_PAYOFF', 'CONTRAST', 'NOT_APPLICABLE']),
  })
  .strict();

export const scriptStructureStyleSchema = z
  .object({
    ...availabilityFields,
    beats: z
      .array(
        z
          .object({
            role: z.enum(['HOOK', 'CONTEXT', 'BUILD', 'PAYOFF', 'CTA']),
            order: z.number().int().min(0).max(12),
            durationRatio: z.number().min(0).max(1),
          })
          .strict(),
      )
      .min(1)
      .max(12),
  })
  .strict()
  .refine(({ beats }) => beats.every((beat, index) => beat.order === index), {
    message: 'script structure beat order must be contiguous',
    path: ['beats'],
  });

export const copyStyleSchema = z
  .object({
    ...availabilityFields,
    titlePattern: z.enum(['QUESTION', 'RESULT', 'CONTRAST', 'HOW_TO', 'STORY']),
    formality: z.enum(['CASUAL', 'NEUTRAL', 'FORMAL']),
    sentenceLength: z.enum(['SHORT', 'MIXED', 'LONG']),
    punctuation: z.enum(['RESTRAINED', 'EXPRESSIVE', 'QUESTION_LED']),
    callToAction: z.enum(['NONE', 'COMMENT', 'FOLLOW', 'TRY_IT']),
  })
  .strict();

export const visualStyleSchema = z
  .object({
    ...availabilityFields,
    layout: z.enum(['GAMEPLAY_FOCUS', 'SPLIT_INFORMATION', 'TEXT_LED']),
    subtitlePosition: z.enum(['LOWER_THIRD', 'CENTER', 'DYNAMIC']),
    subtitleDensity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
    transitions: z
      .array(z.enum(['CUT', 'FADE', 'ZOOM', 'SPEED_RAMP']))
      .min(1)
      .max(4),
    brightness: z.enum(['DARK', 'BALANCED', 'BRIGHT']),
    contrast: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  })
  .strict();

export const audioMixStyleSchema = z
  .object({
    ...availabilityFields,
    sourceAudio: z.enum(['NONE', 'LOW', 'MEDIUM', 'HIGH']),
    backgroundMusic: z.enum(['NONE', 'LOW', 'MEDIUM', 'HIGH']),
    narration: z.enum(['NONE', 'LOW', 'MEDIUM', 'HIGH']),
  })
  .strict();

export const referenceStyleProfileSchema = z
  .object({
    profileVersion: z.string().trim().min(1).max(64),
    opening: openingStyleSchema,
    pacing: pacingStyleSchema,
    narration: narrationStyleSchema,
    scriptStructure: scriptStructureStyleSchema,
    copyStyle: copyStyleSchema,
    visualStyle: visualStyleSchema,
    audioMix: audioMixStyleSchema,
    confidence: z.number().min(0).max(1),
    provenance: z
      .object({
        schemaVersion: z.string().trim().min(1).max(32),
        model: z.string().trim().min(1).max(128),
        promptVersion: z.string().trim().min(1).max(128),
        inputChecksum: z.string().regex(/^[a-f0-9]{64}$/),
        durationMs: z.number().int().min(0),
        usage: providerUsageSchema,
      })
      .strict(),
  })
  .strict();
export type ReferenceStyleProfile = z.infer<typeof referenceStyleProfileSchema>;

export const referenceStyleAnalysisInputSchema = z
  .object({
    inputChecksum: z.string().regex(/^[a-f0-9]{64}$/),
    durationMs: z.number().int().positive(),
    hasAudio: z.boolean(),
    frames: z
      .array(
        z
          .object({
            evidenceId: z.string().trim().min(1).max(128),
            timestampMs: z.number().int().min(0),
            sceneChangeScore: z.number().min(0).max(1),
            mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
            imageBytes: nonEmptyBytesSchema(10 * 1_024 * 1_024),
          })
          .strict(),
      )
      .min(1)
      .max(120),
    transcript: z.array(timedUntrustedTextSchema).max(10_000),
    ocr: z
      .array(
        z
          .object({
            evidenceId: z.string().trim().min(1).max(128),
            text: untrustedTextSchema,
          })
          .strict(),
      )
      .max(1_000),
    rhythm: z
      .object({
        medianShotDurationMs: z.number().int().positive(),
        cutsPerMinute: z.number().min(0).max(300),
        wordsPerMinute: z.number().min(0).max(500),
      })
      .strict(),
  })
  .strict();
export type ReferenceStyleAnalysisInput = z.infer<typeof referenceStyleAnalysisInputSchema>;
export const referenceStyleAnalysisOutputSchema = providerOutputSchema(referenceStyleProfileSchema);
export type ReferenceStyleAnalysisOutput = z.infer<typeof referenceStyleAnalysisOutputSchema>;

export const referenceGuidanceDimensionSchema = z.enum([
  'OPENING',
  'PACING',
  'NARRATION',
  'SCRIPT_STRUCTURE',
  'COPY_STYLE',
  'VISUAL_STYLE',
  'AUDIO_MIX',
]);
export type ReferenceGuidanceDimension = z.infer<typeof referenceGuidanceDimensionSchema>;

export const selectedReferenceStyleSchema = z
  .object({
    profileVersionId: z.string().trim().min(1).max(128),
    schemaVersion: z.string().trim().min(1).max(32),
    profileConfidence: z.number().min(0).max(1),
    selectedDimensions: z.array(referenceGuidanceDimensionSchema).min(1).max(7),
    dimensions: z
      .object({
        opening: openingStyleSchema.optional(),
        pacing: pacingStyleSchema.optional(),
        narration: narrationStyleSchema.optional(),
        scriptStructure: scriptStructureStyleSchema.optional(),
        copyStyle: copyStyleSchema.optional(),
        visualStyle: visualStyleSchema.optional(),
        audioMix: audioMixStyleSchema.optional(),
      })
      .strict(),
  })
  .strict()
  .superRefine((selection, context) => {
    const fieldsByDimension = {
      OPENING: 'opening',
      PACING: 'pacing',
      NARRATION: 'narration',
      SCRIPT_STRUCTURE: 'scriptStructure',
      COPY_STYLE: 'copyStyle',
      VISUAL_STYLE: 'visualStyle',
      AUDIO_MIX: 'audioMix',
    } as const;
    const selectedFields = new Set(
      selection.selectedDimensions.map((dimension) => fieldsByDimension[dimension]),
    );

    for (const field of Object.values(fieldsByDimension)) {
      const isPresent = selection.dimensions[field] !== undefined;
      if (isPresent !== selectedFields.has(field)) {
        context.addIssue({
          code: 'custom',
          path: ['dimensions', field],
          message: 'dimension payload must exactly match selectedDimensions',
        });
      }
    }
  });
export type SelectedReferenceStyle = z.infer<typeof selectedReferenceStyleSchema>;

export const generationContextSchema = z
  .object({
    sourceEvidence: z.array(sourceEvidenceSchema).min(1).max(100),
    referenceGuidance: selectedReferenceStyleSchema.nullable(),
    userIntent: z.string().trim().min(1).max(500),
  })
  .strict();
export type GenerationContext = z.infer<typeof generationContextSchema>;

export const scriptStyleSchema = z.enum([
  'ENERGETIC',
  'TACTICAL',
  'HUMOROUS',
  'STORYTELLING',
  'CONCISE',
]);

export const scriptGenerationInputSchema = z
  .object({
    context: generationContextSchema,
    targetDurationSeconds: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]),
    style: scriptStyleSchema,
  })
  .strict();
export type ScriptGenerationInput = z.infer<typeof scriptGenerationInputSchema>;

export const scriptBeatSchema = z
  .object({
    role: z.enum(['HOOK', 'CONTEXT', 'BUILD', 'PAYOFF', 'CTA']),
    text: z.string().trim().min(1).max(600),
    durationRatio: z.number().positive().max(1),
    sourceEvidenceIds: z.array(z.string().trim().min(1).max(128)).min(1).max(10),
  })
  .strict();

export const scriptDataSchema = z
  .object({
    style: scriptStyleSchema,
    targetDurationSeconds: z.union([z.literal(15), z.literal(30), z.literal(45), z.literal(60)]),
    narration: z.string().trim().min(1).max(4_000),
    summary: z.string().trim().min(1).max(280),
    estimatedSpeechDurationMs: z.number().int().positive(),
    beats: z.array(scriptBeatSchema).min(1).max(12),
  })
  .strict();
export const scriptOutputSchema = providerOutputSchema(scriptDataSchema);
export type ScriptOutput = z.infer<typeof scriptOutputSchema>;

export const voiceStylePresetSchema = z
  .object({
    voiceCatalogId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,64}$/u),
    speed: z.number().min(0.8).max(1.2),
    energy: z.number().min(0).max(1),
    pause: z.enum(['SHORT', 'MEDIUM', 'LONG']),
    emphasis: z.enum(['LIGHT', 'MEDIUM', 'STRONG']),
    emotion: z.enum(['NEUTRAL', 'EXCITED', 'FOCUSED', 'PLAYFUL', 'CALM']),
  })
  .strict();
export type VoiceStylePreset = z.infer<typeof voiceStylePresetSchema>;

export const speechInputSchema = z
  .object({
    text: z.string().trim().min(1).max(4_000),
    voiceStyle: voiceStylePresetSchema,
  })
  .strict();
export type SpeechInput = z.infer<typeof speechInputSchema>;

export const speechDataSchema = z
  .object({
    audioBytes: z
      .instanceof(Uint8Array)
      .refine((bytes) => bytes.byteLength > 0, { message: 'speech bytes must not be empty' }),
    contentType: z.enum(['audio/wav', 'audio/mpeg']),
    format: z.enum(['pcm_s16le', 'mp3']),
    durationMs: z.number().int().positive().nullable(),
    sampleRateHz: z.number().int().positive().nullable(),
    channels: z.number().int().positive().nullable(),
  })
  .strict();
export const speechOutputSchema = providerOutputSchema(speechDataSchema);
export type SpeechOutput = z.infer<typeof speechOutputSchema>;

export const subtitleAlignmentInputSchema = z
  .object({
    audioAssetId: z.string().trim().min(1).max(128),
    audioDurationMs: z.number().int().positive(),
    beats: z.array(scriptBeatSchema).min(1).max(12),
  })
  .strict();
export type SubtitleAlignmentInput = z.infer<typeof subtitleAlignmentInputSchema>;

export const subtitleSegmentSchema = z
  .object({
    startMs: z.number().int().min(0),
    endMs: z.number().int().positive(),
    text: z.string().trim().min(1).max(600),
  })
  .strict()
  .refine(({ startMs, endMs }) => endMs > startMs, {
    message: 'subtitle endMs must be greater than startMs',
    path: ['endMs'],
  });

export const subtitleAlignmentDataSchema = z
  .object({
    segments: z.array(subtitleSegmentSchema).min(1).max(100),
    srt: z.string().trim().min(1),
    ass: z.string().trim().min(1),
  })
  .strict();
export const subtitleAlignmentOutputSchema = providerOutputSchema(subtitleAlignmentDataSchema);
export type SubtitleAlignmentOutput = z.infer<typeof subtitleAlignmentOutputSchema>;

export const platformSchema = z.enum([
  'DOUYIN',
  'KUAISHOU',
  'BILIBILI',
  'XIAOHONGSHU',
  'WECHAT_CHANNELS',
]);
export type Platform = z.infer<typeof platformSchema>;

export const platformTitlesInputSchema = z
  .object({
    context: generationContextSchema,
    narration: z.string().trim().min(1).max(4_000),
    platforms: z.array(platformSchema).min(1).max(5),
  })
  .strict();
export type PlatformTitlesInput = z.infer<typeof platformTitlesInputSchema>;

export const platformTitlesDataSchema = z
  .object({
    titles: z
      .array(
        z
          .object({
            platform: platformSchema,
            title: z.string().trim().min(1).max(80),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict()
  .refine(({ titles }) => new Set(titles.map(({ platform }) => platform)).size === titles.length, {
    message: 'platform titles must be unique',
    path: ['titles'],
  });
export const platformTitlesOutputSchema = providerOutputSchema(platformTitlesDataSchema);
export type PlatformTitlesOutput = z.infer<typeof platformTitlesOutputSchema>;

export const coverBackgroundInputSchema = z
  .object({
    context: generationContextSchema,
    title: z.string().trim().min(1).max(80),
    width: z.number().int().min(320).max(4_096),
    height: z.number().int().min(320).max(4_096),
  })
  .strict();
export type CoverBackgroundInput = z.infer<typeof coverBackgroundInputSchema>;

export const coverBackgroundDataSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('SOURCE_KEYFRAME'),
      sourceEvidenceId: z.string().trim().min(1).max(128),
    })
    .strict(),
  z
    .object({
      kind: z.literal('GENERATED_IMAGE'),
      imageBytes: z
        .instanceof(Uint8Array)
        .refine((bytes) => bytes.byteLength > 0, { message: 'image bytes must not be empty' }),
      contentType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
    })
    .strict(),
]);
export const coverBackgroundOutputSchema = providerOutputSchema(coverBackgroundDataSchema);
export type CoverBackgroundOutput = z.infer<typeof coverBackgroundOutputSchema>;
