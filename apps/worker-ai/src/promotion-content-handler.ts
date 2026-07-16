import { createHash } from 'node:crypto';

import type { AiProviderBundle, SpeechOutput, SpeechProvider } from '@gameflow/ai';
import {
  promotionBriefSchema,
  scriptStyleSchema,
  targetDurationSecondsSchema,
  type StageJobEnvelope,
} from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

interface VoiceProbeResult {
  readonly channels: number;
  readonly checksumSha256: string;
  readonly durationMs: number;
  readonly format: string;
  readonly sampleRateHz: number;
}

interface PromotionContentHandlerOptions {
  readonly mediaProbe: {
    probeAudio(input: {
      bytes: Uint8Array;
      contentType: 'audio/wav' | 'audio/mpeg';
    }): Promise<VoiceProbeResult>;
  };
  readonly provider: AiProviderBundle;
  readonly speechFallback?: SpeechProvider;
  readonly storage: {
    writeObject(input: {
      body: Uint8Array;
      bucket: string;
      contentType: string;
      key: string;
      metadata?: Readonly<Record<string, string>>;
    }): Promise<unknown>;
  };
}

const jsonRecord = (value: JsonValue | undefined, label: string): Record<string, JsonValue> => {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, JsonValue>;
};

const text = (value: JsonValue | undefined, label: string): string => {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
};

const checksum = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

const encodeText = (value: string): Uint8Array => new TextEncoder().encode(value);

export function createPromotionContentHandler(options: PromotionContentHandlerOptions) {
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
    const script = await options.provider.generateScript({
      context,
      style: scriptStyle,
      targetDurationSeconds,
    });
    const callToAction = `打开 ${promotionBrief.gameName}，立即试玩。`;
    const narration = `${script.data.narration} ${callToAction}`;
    const speechInput = {
      text: narration,
      voiceStyle: {
        voiceCatalogId:
          scriptStyle === 'ENERGETIC' || scriptStyle === 'HUMOROUS'
            ? 'GF_ENERGETIC_01'
            : 'GF_NEUTRAL_01',
        speed: scriptStyle === 'CONCISE' ? 1.1 : 1,
        energy: scriptStyle === 'ENERGETIC' ? 0.9 : 0.68,
        pause: scriptStyle === 'CONCISE' ? 'SHORT' : 'MEDIUM',
        emphasis: scriptStyle === 'ENERGETIC' ? 'STRONG' : 'MEDIUM',
        emotion:
          scriptStyle === 'ENERGETIC'
            ? 'EXCITED'
            : scriptStyle === 'HUMOROUS'
              ? 'PLAYFUL'
              : 'FOCUSED',
      },
    } as const;
    let voice: SpeechOutput;
    let voiceProbe: VoiceProbeResult;
    let speechFallbackUsed = false;
    try {
      voice = await options.provider.synthesizeSpeech(speechInput);
      voiceProbe = await options.mediaProbe.probeAudio({
        bytes: voice.data.audioBytes,
        contentType: voice.data.contentType,
      });
    } catch (primarySpeechError) {
      if (options.speechFallback === undefined) throw primarySpeechError;
      voice = await options.speechFallback.synthesizeSpeech(speechInput);
      voiceProbe = await options.mediaProbe.probeAudio({
        bytes: voice.data.audioBytes,
        contentType: voice.data.contentType,
      });
      speechFallbackUsed = true;
    }
    const voiceExtension = voice.data.contentType === 'audio/wav' ? 'wav' : 'mp3';
    const voiceObjectKey = `artifacts/${envelope.pipelineRunId}/voice.${voiceExtension}`;
    await options.storage.writeObject({
      body: voice.data.audioBytes,
      bucket: text(source.bucket, 'Source bucket'),
      contentType: voice.data.contentType,
      key: voiceObjectKey,
      metadata: {
        'pipeline-run-id': envelope.pipelineRunId,
        kind: 'promotion-voice',
      },
    });
    const sourceEvidenceIds = context.sourceEvidence.map(({ id }) => id);
    const subtitles = await options.provider.alignSubtitles({
      audioAssetId: voiceObjectKey,
      audioDurationMs: voiceProbe.durationMs,
      beats: [
        ...script.data.beats,
        {
          role: 'CTA',
          text: callToAction,
          durationRatio: 0.18,
          sourceEvidenceIds,
        },
      ],
    });
    const assBytes = encodeText(subtitles.data.ass);
    const srtBytes = encodeText(subtitles.data.srt);
    const assObjectKey = `artifacts/${envelope.pipelineRunId}/subtitles.ass`;
    const srtObjectKey = `artifacts/${envelope.pipelineRunId}/subtitles.srt`;
    await options.storage.writeObject({
      body: assBytes,
      bucket: text(source.bucket, 'Source bucket'),
      contentType: 'text/x-ass',
      key: assObjectKey,
      metadata: {
        'pipeline-run-id': envelope.pipelineRunId,
        kind: 'promotion-subtitles-ass',
      },
    });
    await options.storage.writeObject({
      body: srtBytes,
      bucket: text(source.bucket, 'Source bucket'),
      contentType: 'application/x-subrip',
      key: srtObjectKey,
      metadata: {
        'pipeline-run-id': envelope.pipelineRunId,
        kind: 'promotion-subtitles-srt',
      },
    });
    const titles = await options.provider.generateTitles({
      context,
      narration,
      platforms: promotionBrief.targetPlatforms,
    });
    const platformTitle = titles.data.titles[0]?.title ?? promotionBrief.gameName;
    const bucket = text(source.bucket, 'Source bucket');
    const openingBeat = script.data.beats.find((beat) => beat.role === 'HOOK');

    return {
      artifacts: {
        subtitles: {
          ass: {
            bucket,
            checksumSha256: checksum(assBytes),
            contentType: 'text/x-ass',
            objectKey: assObjectKey,
          },
          cueCount: subtitles.data.segments.length,
          srt: {
            bucket,
            checksumSha256: checksum(srtBytes),
            contentType: 'application/x-subrip',
            objectKey: srtObjectKey,
          },
        },
        voice: {
          bucket,
          channels: voiceProbe.channels,
          checksumSha256: voiceProbe.checksumSha256,
          contentType: voice.data.contentType,
          durationMs: voiceProbe.durationMs,
          format: voiceProbe.format,
          objectKey: voiceObjectKey,
          sampleRateHz: voiceProbe.sampleRateHz,
        },
      },
      content: {
        callToAction,
        narration,
        openingHook: `${promotionBrief.gameName}：${openingBeat?.text ?? '这一关你能过吗？'}`,
        subtitleSegments: subtitles.data.segments,
        targetDurationMs: targetDurationSeconds * 1_000,
        title: platformTitle,
        titles: titles.data.titles,
      },
      generation: {
        model: script.metadata.model,
        provider: script.metadata.provider,
        speechFallbackUsed,
        speechModel: voice.metadata.model,
        speechProvider: voice.metadata.provider,
      },
      probe,
      promotionBrief,
      source,
    };
  };
}
