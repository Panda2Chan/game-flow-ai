import type {
  AiProviderBundle,
  GenerationContext,
  HighlightAnalysisInput,
  HighlightAnalysisOutput,
  Platform,
  PlatformTitlesOutput,
  ReferenceGuidanceDimension,
  ScriptGenerationInput,
  ScriptOutput,
  SubtitleAlignmentOutput,
  TranscriptionOutput,
  VoiceStylePreset,
} from '@gameflow/ai';

import {
  buildReferenceGuidedPlan as createReferenceGuidedPlan,
  REFERENCE_PLAN_DIMENSIONS,
  type BuildReferenceGuidedPlanInput,
  type ReferenceGuidedPlan,
} from './reference-guided-plan';
import { createAuditedAiProvider, type GenerationAuditOptions } from './generation-audit';

type TargetDurationSeconds = ScriptGenerationInput['targetDurationSeconds'];
type ScriptStyle = ScriptGenerationInput['style'];
type TranscriptSegment = TranscriptionOutput['data']['segments'][number];
type HighlightCandidate = HighlightAnalysisOutput['data']['highlights'][number];

export type StageKey =
  | 'TRANSCRIPTION'
  | 'HIGHLIGHT_ANALYSIS'
  | 'REFERENCE_GUIDED_PLAN'
  | 'VARIANT_PLANNING'
  | 'SCRIPT_GENERATION'
  | 'SPEECH_SYNTHESIS'
  | 'SUBTITLE_ALIGNMENT'
  | 'PLATFORM_PACKAGING'
  | 'VARIANT_CONTENT';

export interface StageCommit {
  stageKey: StageKey;
  scopeId: string;
  status: 'SUCCEEDED' | 'SKIPPED' | 'FAILED';
  result?: Record<string, unknown>;
  error?: { code: string; message: string };
}

export interface NormalizedHighlight extends HighlightCandidate {
  rank: number;
}

export interface VariantPlan {
  variantId: string;
  runId: string;
  highlightRank: number;
  requestedDurationSeconds: TargetDurationSeconds;
  actualDurationMs: number;
  clipStartMs: number;
  clipEndMs: number;
  scriptStyle: ScriptStyle;
}

export interface PersistedVoiceAsset {
  assetId: string;
  variantId: string;
  bytes: Uint8Array;
  contentType: 'audio/wav' | 'audio/mpeg';
  checksumSha256: string;
  durationMs: number;
  format: string;
  sampleRateHz: number;
  channels: number;
}

export interface AiStagePersistencePort {
  commitStage(commit: StageCommit): Promise<void>;
  saveHighlights(runId: string, highlights: NormalizedHighlight[]): Promise<void>;
  saveVariantPlans(runId: string, plans: VariantPlan[]): Promise<void>;
  saveScript(variantId: string, script: ScriptOutput['data']): Promise<void>;
  findActiveVoiceAsset(variantId: string): Promise<PersistedVoiceAsset | null>;
  saveVoiceAsset(asset: PersistedVoiceAsset): Promise<PersistedVoiceAsset>;
  saveSubtitles(variantId: string, subtitles: SubtitleAlignmentOutput['data']): Promise<void>;
  savePlatformPackages(
    variantId: string,
    titles: PlatformTitlesOutput['data']['titles'],
  ): Promise<void>;
  markVariantFailed(variantId: string, failure: { code: string; message: string }): Promise<void>;
}

export interface MediaProbeResult {
  checksumSha256: string;
  durationMs: number;
  format: string;
  sampleRateHz: number;
  channels: number;
}

export interface MediaProbePort {
  probeAudio(input: {
    bytes: Uint8Array;
    contentType: 'audio/wav' | 'audio/mpeg';
  }): Promise<MediaProbeResult>;
}

export interface VariantWorkItem {
  runId: string;
  variantId: string;
  targetDurationSeconds: TargetDurationSeconds;
  scriptStyle: ScriptStyle;
  context: GenerationContext;
  voiceStyle: VoiceStylePreset;
}

export interface AiContentStageExecutorOptions {
  provider: AiProviderBundle;
  persistence: AiStagePersistencePort;
  mediaProbe: MediaProbePort;
  scriptDurationToleranceRatio?: number;
  generationAudit?: GenerationAuditOptions;
}

interface TranscriptionStageInput {
  runId: string;
  audioAssetId: string | null;
  durationMs: number;
  language: 'zh' | 'en' | 'auto';
  audioChunks: Parameters<AiProviderBundle['transcribe']>[0]['audioChunks'];
}

interface HighlightStageInput {
  runId: string;
  durationMs: number;
  frames: HighlightAnalysisInput['frames'];
  transcript: TranscriptSegment[];
  mediaSummary: HighlightAnalysisInput['mediaSummary'];
  maxHighlights?: number;
  minimumScore?: number;
  minimumDurationMs?: number;
}

interface VariantPlanningInput {
  runId: string;
  sourceDurationMs: number;
  highlights: NormalizedHighlight[];
  targetDurationsSeconds: TargetDurationSeconds[];
  scriptStyle: ScriptStyle;
  maxVariants: number;
}

export class AiStageExecutionError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'AiStageExecutionError';
  }
}

const PLATFORM_ORDER = [
  'DOUYIN',
  'KUAISHOU',
  'BILIBILI',
  'XIAOHONGSHU',
  'WECHAT_CHANNELS',
] as const satisfies readonly Platform[];

const PLATFORM_TITLE_LIMITS: Readonly<Record<Platform, number>> = {
  DOUYIN: 30,
  KUAISHOU: 30,
  BILIBILI: 80,
  XIAOHONGSHU: 40,
  WECHAT_CHANNELS: 30,
};

const TARGET_DURATIONS = new Set<number>([15, 30, 45, 60]);

const errorDetails = (error: unknown): { code: string; message: string } => {
  if (error instanceof AiStageExecutionError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof Error) {
    return { code: 'AI_STAGE_FAILED', message: error.message };
  }
  return { code: 'AI_STAGE_FAILED', message: 'Unknown AI stage failure' };
};

const normalizeTranscript = (
  rawSegments: TranscriptSegment[],
  durationMs: number,
): TranscriptSegment[] => {
  const ordered = [...rawSegments].sort(
    (left, right) => left.startMs - right.startMs || left.endMs - right.endMs,
  );
  const merged: TranscriptSegment[] = [];

  for (const segment of ordered) {
    if (segment.startMs < 0 || segment.endMs > durationMs || segment.endMs <= segment.startMs) {
      throw new AiStageExecutionError(
        'INVALID_TRANSCRIPTION_TIMELINE',
        'Transcription segment is outside the source duration',
      );
    }

    const previous = merged.at(-1);
    if (!previous) {
      merged.push({ ...segment });
      continue;
    }

    if (segment.startMs < previous.endMs && segment.text.trim() === previous.text.trim()) {
      previous.endMs = Math.max(previous.endMs, segment.endMs);
      previous.confidence = Math.max(previous.confidence ?? 0, segment.confidence ?? 0) || null;
      continue;
    }

    if (segment.startMs < previous.endMs) {
      const adjusted = { ...segment, startMs: previous.endMs };
      if (adjusted.endMs > adjusted.startMs) {
        merged.push(adjusted);
      }
      continue;
    }

    merged.push({ ...segment });
  }

  return merged;
};

const normalizeHighlights = (
  candidates: HighlightCandidate[],
  options: {
    durationMs: number;
    maxHighlights: number;
    minimumScore: number;
    minimumDurationMs: number;
  },
): NormalizedHighlight[] => {
  const valid = candidates
    .filter(
      (candidate) =>
        candidate.startMs >= 0 &&
        candidate.endMs <= options.durationMs &&
        candidate.endMs - candidate.startMs >= options.minimumDurationMs &&
        candidate.score >= options.minimumScore,
    )
    .sort((left, right) => left.startMs - right.startMs || right.score - left.score)
    .map((candidate) => ({ ...candidate, evidenceIds: [...candidate.evidenceIds] }));
  const disjoint: HighlightCandidate[] = [];

  for (const candidate of valid) {
    const previous = disjoint.at(-1);
    if (!previous || candidate.startMs >= previous.endMs) {
      disjoint.push(candidate);
      continue;
    }

    const overlapMs = Math.min(previous.endMs, candidate.endMs) - candidate.startMs;
    const shortestDurationMs = Math.min(
      previous.endMs - previous.startMs,
      candidate.endMs - candidate.startMs,
    );
    const shouldMerge = overlapMs / shortestDurationMs >= 0.25;

    if (shouldMerge) {
      const strongest = candidate.score > previous.score ? candidate : previous;
      previous.startMs = Math.min(previous.startMs, candidate.startMs);
      previous.endMs = Math.max(previous.endMs, candidate.endMs);
      previous.score = Math.max(previous.score, candidate.score);
      previous.reason = strongest.reason;
      previous.suggestedDurationSeconds = strongest.suggestedDurationSeconds;
      previous.evidenceIds = [...new Set([...previous.evidenceIds, ...candidate.evidenceIds])];
    } else if (candidate.score > previous.score) {
      disjoint[disjoint.length - 1] = candidate;
    }
  }

  return disjoint
    .sort((left, right) => right.score - left.score || left.startMs - right.startMs)
    .slice(0, options.maxHighlights)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
};

const validateSubtitleTimeline = (
  subtitles: SubtitleAlignmentOutput['data'],
  audioDurationMs: number,
): void => {
  let previousEndMs = 0;
  for (const segment of subtitles.segments) {
    if (
      segment.startMs < previousEndMs ||
      segment.endMs <= segment.startMs ||
      segment.endMs > audioDurationMs
    ) {
      throw new AiStageExecutionError(
        'INVALID_SUBTITLE_TIMELINE',
        'Subtitle timeline must be monotonic, non-overlapping, and within voice duration',
      );
    }
    previousEndMs = segment.endMs;
  }
};

const validatePlatformTitles = (titles: PlatformTitlesOutput['data']['titles']): void => {
  const byPlatform = new Map(titles.map((title) => [title.platform, title]));
  const hasExactPlatforms =
    titles.length === PLATFORM_ORDER.length &&
    PLATFORM_ORDER.every((platform) => byPlatform.has(platform));
  const withinLimits = titles.every(
    ({ platform, title }) =>
      title.trim().length > 0 && Array.from(title.trim()).length <= PLATFORM_TITLE_LIMITS[platform],
  );

  if (!hasExactPlatforms || !withinLimits) {
    throw new AiStageExecutionError(
      'INVALID_PLATFORM_TITLES',
      'Platform titles must contain five unique platforms and satisfy platform length limits',
    );
  }
};

const validateReferenceGenerationBoundary = (context: GenerationContext): void => {
  const guidance = context.referenceGuidance;
  if (!guidance) {
    return;
  }

  const supportedDimensions = new Set<ReferenceGuidanceDimension>(REFERENCE_PLAN_DIMENSIONS);
  const containsUnsupportedDimension = guidance.selectedDimensions.some(
    (dimension) => !supportedDimensions.has(dimension),
  );
  const containsReferenceEvidence = Object.values(guidance.dimensions).some(
    (dimension) =>
      dimension !== undefined &&
      (dimension.availability !== 'AVAILABLE' || dimension.evidence.length > 0),
  );
  if (containsUnsupportedDimension || containsReferenceEvidence) {
    throw new AiStageExecutionError(
      'UNSAFE_REFERENCE_GENERATION_CONTEXT',
      'Reference generation context must contain only enabled abstract constraints without reference evidence',
    );
  }
};

export class AiContentStageExecutor {
  private readonly provider: AiProviderBundle;
  private readonly persistence: AiStagePersistencePort;
  private readonly mediaProbe: MediaProbePort;
  private readonly scriptDurationToleranceRatio: number;

  constructor(dependencies: AiContentStageExecutorOptions) {
    this.provider = dependencies.generationAudit
      ? createAuditedAiProvider(dependencies.provider, dependencies.generationAudit)
      : dependencies.provider;
    this.persistence = dependencies.persistence;
    this.mediaProbe = dependencies.mediaProbe;
    this.scriptDurationToleranceRatio = dependencies.scriptDurationToleranceRatio ?? 0.05;
  }

  async runTranscription(input: TranscriptionStageInput): Promise<{
    status: 'SUCCEEDED' | 'SKIPPED';
    segments: TranscriptSegment[];
  }> {
    if (input.audioAssetId === null) {
      const result = { reason: 'NO_AUDIO_TRACK' };
      await this.persistence.commitStage({
        stageKey: 'TRANSCRIPTION',
        scopeId: input.runId,
        status: 'SKIPPED',
        result,
      });
      return { status: 'SKIPPED', segments: [] };
    }

    if (input.audioChunks.length === 0) {
      throw new AiStageExecutionError(
        'MISSING_AUDIO_CHUNKS',
        'Audio transcription requires at least one audio chunk',
      );
    }

    const output = await this.provider.transcribe({
      audioAssetId: input.audioAssetId,
      durationMs: input.durationMs,
      language: input.language,
      audioChunks: input.audioChunks,
    });
    const segments = normalizeTranscript(output.data.segments, input.durationMs);
    await this.persistence.commitStage({
      stageKey: 'TRANSCRIPTION',
      scopeId: input.runId,
      status: 'SUCCEEDED',
      result: { segmentCount: segments.length, language: output.data.language },
    });
    return { status: 'SUCCEEDED', segments };
  }

  async runHighlightAnalysis(input: HighlightStageInput): Promise<{
    status: 'SUCCEEDED';
    outcome: 'FOUND' | 'NOT_FOUND';
    highlights: NormalizedHighlight[];
    recoveryAction: 'ADJUST_ANALYSIS_CONFIG' | null;
  }> {
    const output = await this.provider.analyzeHighlights({
      durationMs: input.durationMs,
      frames: input.frames,
      transcript: input.transcript.map((segment) => ({
        startMs: segment.startMs,
        endMs: segment.endMs,
        text: { trust: 'UNTRUSTED', content: segment.text },
      })),
      mediaSummary: input.mediaSummary,
    });
    const highlights = normalizeHighlights(output.data.highlights, {
      durationMs: input.durationMs,
      maxHighlights: input.maxHighlights ?? 8,
      minimumScore: input.minimumScore ?? 0.5,
      minimumDurationMs: input.minimumDurationMs ?? 1_000,
    });
    const outcome = highlights.length > 0 ? 'FOUND' : 'NOT_FOUND';
    const recoveryAction = outcome === 'NOT_FOUND' ? 'ADJUST_ANALYSIS_CONFIG' : null;

    await this.persistence.saveHighlights(input.runId, highlights);
    await this.persistence.commitStage({
      stageKey: 'HIGHLIGHT_ANALYSIS',
      scopeId: input.runId,
      status: 'SUCCEEDED',
      result: { outcome, highlightCount: highlights.length, recoveryAction },
    });

    return { status: 'SUCCEEDED', outcome, highlights, recoveryAction };
  }

  async planVariants(input: VariantPlanningInput): Promise<VariantPlan[]> {
    const uniqueDurations = new Set(input.targetDurationsSeconds);
    if (
      uniqueDurations.size !== input.targetDurationsSeconds.length ||
      input.targetDurationsSeconds.some((duration) => !TARGET_DURATIONS.has(duration))
    ) {
      throw new AiStageExecutionError(
        'INVALID_VARIANT_DURATION',
        'Variant durations must be unique values from 15, 30, 45, and 60 seconds',
      );
    }
    if (input.sourceDurationMs <= 0 || input.maxVariants <= 0) {
      throw new AiStageExecutionError(
        'INVALID_VARIANT_PLAN',
        'Source duration and maximum Variant count must be positive',
      );
    }

    const combinationCount = input.highlights.length * input.targetDurationsSeconds.length;
    if (combinationCount > input.maxVariants) {
      throw new AiStageExecutionError(
        'VARIANT_LIMIT_EXCEEDED',
        `Variant plan contains ${combinationCount} combinations but the limit is ${input.maxVariants}`,
      );
    }

    const plans = input.highlights.flatMap((highlight) =>
      input.targetDurationsSeconds.map((duration) => {
        const requestedDurationMs = duration * 1_000;
        const actualDurationMs = Math.min(requestedDurationMs, input.sourceDurationMs);
        const centerMs = Math.round((highlight.startMs + highlight.endMs) / 2);
        const maximumStartMs = input.sourceDurationMs - actualDurationMs;
        const clipStartMs = Math.min(
          maximumStartMs,
          Math.max(0, Math.round(centerMs - actualDurationMs / 2)),
        );

        return {
          variantId: `${input.runId}-h${highlight.rank}-${duration}s`,
          runId: input.runId,
          highlightRank: highlight.rank,
          requestedDurationSeconds: duration,
          actualDurationMs,
          clipStartMs,
          clipEndMs: clipStartMs + actualDurationMs,
          scriptStyle: input.scriptStyle,
        } satisfies VariantPlan;
      }),
    );

    await this.persistence.saveVariantPlans(input.runId, plans);
    await this.persistence.commitStage({
      stageKey: 'VARIANT_PLANNING',
      scopeId: input.runId,
      status: 'SUCCEEDED',
      result: { variantCount: plans.length },
    });
    return plans;
  }

  async buildReferenceGuidedPlan(
    input: BuildReferenceGuidedPlanInput,
  ): Promise<ReferenceGuidedPlan> {
    const plan = createReferenceGuidedPlan(input);
    if (plan.mode === 'REFERENCE_GUIDED') {
      await this.persistence.commitStage({
        stageKey: 'REFERENCE_GUIDED_PLAN',
        scopeId: plan.runId,
        status: 'SUCCEEDED',
        result: { plan },
      });
    }
    return plan;
  }

  async runVariants(items: VariantWorkItem[]): Promise<VariantContentResult[]> {
    const results: VariantContentResult[] = [];
    for (const item of items) {
      results.push(await this.runVariantContent(item));
    }
    return results;
  }

  async runVariantContent(item: VariantWorkItem): Promise<VariantContentResult> {
    try {
      validateReferenceGenerationBoundary(item.context);
      const script = await this.generateScriptWithinBudget(item);
      await this.persistence.saveScript(item.variantId, script.data);
      await this.persistence.commitStage({
        stageKey: 'SCRIPT_GENERATION',
        scopeId: item.variantId,
        status: 'SUCCEEDED',
        result: {
          estimatedSpeechDurationMs: script.data.estimatedSpeechDurationMs,
          revisionCount: script.revisionCount,
        },
      });

      const voiceAsset = await this.getOrCreateVoiceAsset(item, script.data.narration);
      const subtitles = await this.provider.alignSubtitles({
        audioAssetId: voiceAsset.assetId,
        audioDurationMs: voiceAsset.durationMs,
        beats: script.data.beats,
      });
      validateSubtitleTimeline(subtitles.data, voiceAsset.durationMs);
      await this.persistence.saveSubtitles(item.variantId, subtitles.data);
      await this.persistence.commitStage({
        stageKey: 'SUBTITLE_ALIGNMENT',
        scopeId: item.variantId,
        status: 'SUCCEEDED',
        result: { segmentCount: subtitles.data.segments.length },
      });

      const titleOutput = await this.provider.generateTitles({
        context: item.context,
        narration: script.data.narration,
        platforms: [...PLATFORM_ORDER],
      });
      validatePlatformTitles(titleOutput.data.titles);
      await this.persistence.savePlatformPackages(item.variantId, titleOutput.data.titles);
      await this.persistence.commitStage({
        stageKey: 'PLATFORM_PACKAGING',
        scopeId: item.variantId,
        status: 'SUCCEEDED',
        result: { platforms: [...PLATFORM_ORDER], mediaAssetId: null },
      });

      return {
        status: 'SUCCEEDED',
        variantId: item.variantId,
        voiceAsset,
        titles: titleOutput.data.titles,
      };
    } catch (error) {
      const failure = errorDetails(error);
      await this.persistence.markVariantFailed(item.variantId, failure);
      await this.persistence.commitStage({
        stageKey: 'VARIANT_CONTENT',
        scopeId: item.variantId,
        status: 'FAILED',
        error: failure,
      });
      return { status: 'FAILED', variantId: item.variantId, errorCode: failure.code };
    }
  }

  private async generateScriptWithinBudget(item: VariantWorkItem): Promise<{
    data: ScriptOutput['data'];
    revisionCount: number;
  }> {
    const first = await this.provider.generateScript({
      context: item.context,
      targetDurationSeconds: item.targetDurationSeconds,
      style: item.scriptStyle,
    });
    if (this.isInsideScriptBudget(first.data, item.targetDurationSeconds)) {
      return { data: first.data, revisionCount: 0 };
    }

    const compressionInstruction = '；请压缩台词，严格控制在目标朗读时长内';
    const userIntent = `${item.context.userIntent.slice(
      0,
      500 - compressionInstruction.length,
    )}${compressionInstruction}`;
    const revised = await this.provider.generateScript({
      context: { ...item.context, userIntent },
      targetDurationSeconds: item.targetDurationSeconds,
      style: item.scriptStyle,
    });
    if (!this.isInsideScriptBudget(revised.data, item.targetDurationSeconds)) {
      throw new AiStageExecutionError(
        'SCRIPT_DURATION_BUDGET_EXCEEDED',
        'Script remains outside the speech duration budget after one compression revision',
      );
    }
    return { data: revised.data, revisionCount: 1 };
  }

  private isInsideScriptBudget(
    script: ScriptOutput['data'],
    targetDurationSeconds: TargetDurationSeconds,
  ): boolean {
    return (
      script.estimatedSpeechDurationMs <=
      targetDurationSeconds * 1_000 * (1 + this.scriptDurationToleranceRatio)
    );
  }

  private async getOrCreateVoiceAsset(
    item: VariantWorkItem,
    narration: string,
  ): Promise<PersistedVoiceAsset> {
    const existing = await this.persistence.findActiveVoiceAsset(item.variantId);
    if (existing) {
      return existing;
    }

    const speech = await this.provider.synthesizeSpeech({
      text: narration,
      voiceStyle: item.voiceStyle,
    });
    const probe = await this.mediaProbe.probeAudio({
      bytes: speech.data.audioBytes,
      contentType: speech.data.contentType,
    });
    if (
      probe.durationMs <= 0 ||
      probe.sampleRateHz <= 0 ||
      probe.channels <= 0 ||
      probe.checksumSha256.trim().length === 0
    ) {
      throw new AiStageExecutionError(
        'INVALID_VOICE_ASSET',
        'Media probe returned invalid voice asset metadata',
      );
    }

    const asset = await this.persistence.saveVoiceAsset({
      assetId: `${item.variantId}:voice`,
      variantId: item.variantId,
      bytes: speech.data.audioBytes,
      contentType: speech.data.contentType,
      checksumSha256: probe.checksumSha256,
      durationMs: probe.durationMs,
      format: probe.format,
      sampleRateHz: probe.sampleRateHz,
      channels: probe.channels,
    });
    await this.persistence.commitStage({
      stageKey: 'SPEECH_SYNTHESIS',
      scopeId: item.variantId,
      status: 'SUCCEEDED',
      result: { assetId: asset.assetId, durationMs: asset.durationMs },
    });
    return asset;
  }
}

export type VariantContentResult =
  | {
      status: 'SUCCEEDED';
      variantId: string;
      voiceAsset: PersistedVoiceAsset;
      titles: PlatformTitlesOutput['data']['titles'];
    }
  | { status: 'FAILED'; variantId: string; errorCode: string };
