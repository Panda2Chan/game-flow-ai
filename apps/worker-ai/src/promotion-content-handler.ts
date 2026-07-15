import type { AiProviderBundle } from '@gameflow/ai';
import {
  promotionBriefSchema,
  scriptStyleSchema,
  targetDurationSecondsSchema,
  type StageJobEnvelope,
} from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

const jsonRecord = (value: JsonValue | undefined, label: string): Record<string, JsonValue> => {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, JsonValue>;
};

export function createPromotionContentHandler(provider: AiProviderBundle) {
  return async (envelope: StageJobEnvelope, _context: WorkerStageContext): Promise<JsonValue> => {
    const payload = jsonRecord(envelope.payload, 'Promotion stage payload');
    const projectConfig = jsonRecord(payload.projectConfig, 'Project config');
    const scriptStyle = scriptStyleSchema.parse(projectConfig.scriptStyle);
    const targetDurations = projectConfig.targetDurationsSeconds;
    if (!Array.isArray(targetDurations) || targetDurations.length === 0) {
      throw new Error('Project config requires a target duration');
    }
    const targetDurationSeconds = targetDurationSecondsSchema.parse(targetDurations[0]);
    const promotionBrief = promotionBriefSchema.parse(payload.promotionBrief);
    const probe = jsonRecord(payload.probe, 'Probe result');
    const source = jsonRecord(probe.source, 'Probe source');
    const durationMs = probe.durationMs;
    if (typeof durationMs !== 'number' || !Number.isInteger(durationMs) || durationMs < 1) {
      throw new Error('Probe duration is invalid');
    }
    const context = {
      sourceEvidence: [
        {
          id: `media-${envelope.pipelineRunId}`,
          kind: 'MEDIA_FACT' as const,
          startMs: 0,
          endMs: Math.min(durationMs, targetDurationSeconds * 1_000),
          summary: `源视频是 ${promotionBrief.gameName} 的真实玩法画面。`,
        },
      ],
      referenceGuidance: null,
      userIntent: `为 ${promotionBrief.gameName} 创作 H5 小游戏推广视频，面向${promotionBrief.targetAudience}，目标是引导打开游戏试玩。`,
    };
    const script = await provider.generateScript({
      context,
      style: scriptStyle,
      targetDurationSeconds,
    });
    const subtitles = await provider.alignSubtitles({
      audioAssetId: `virtual-${envelope.pipelineRunId}`,
      audioDurationMs: Math.min(
        targetDurationSeconds * 1_000,
        script.data.estimatedSpeechDurationMs,
      ),
      beats: script.data.beats,
    });
    const titles = await provider.generateTitles({
      context,
      narration: script.data.narration,
      platforms: promotionBrief.targetPlatforms,
    });
    const platformTitle = titles.data.titles[0]?.title ?? promotionBrief.gameName;

    return {
      content: {
        callToAction: `打开 ${promotionBrief.gameName}，立即试玩。`,
        narration: `${script.data.narration} 打开 ${promotionBrief.gameName}，现在就来一局。`,
        openingHook: `${promotionBrief.gameName}：这一关你能过吗？`,
        subtitleSegments: subtitles.data.segments,
        subtitleSrt: subtitles.data.srt,
        title: platformTitle,
        titles: titles.data.titles,
      },
      generation: {
        model: script.metadata.model,
        provider: script.metadata.provider,
      },
      probe,
      promotionBrief,
      source,
    };
  };
}
