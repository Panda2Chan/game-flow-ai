import { DeterministicFakeAiProvider } from '@gameflow/ai';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { createPromotionContentHandler } from './promotion-content-handler';

const createEnvelope = (source: Record<string, string>) => ({
  schemaVersion: '1' as const,
  logicalJobId: '11111111-1111-4111-8111-111111111111:1',
  stageRunId: '11111111-1111-4111-8111-111111111111',
  attempt: 1,
  pipelineRunId: '22222222-2222-4222-8222-222222222222',
  stageKey: 'generate-promotion-content',
  stageVersion: '2',
  scopeType: 'RUN' as const,
  scopeId: '22222222-2222-4222-8222-222222222222',
  payload: {
    probe: { checksumSha256: 'b'.repeat(64), durationMs: 20_000, source },
    projectConfig: {
      maxVariants: 1,
      scriptStyle: 'ENERGETIC',
      targetDurationsSeconds: [15],
      promotionBrief: {
        schemaVersion: '1',
        gameName: '合成大作战',
        gameCategory: 'H5_MINI_GAME',
        conversionObjective: 'OPEN_H5_GAME',
        targetAudience: '休闲玩家',
        targetPlatforms: ['DOUYIN'],
      },
    },
    promotionBrief: {
      schemaVersion: '1',
      gameName: '合成大作战',
      gameCategory: 'H5_MINI_GAME',
      conversionObjective: 'OPEN_H5_GAME',
      targetAudience: '休闲玩家',
      targetPlatforms: ['DOUYIN'],
    },
  },
});

describe('createPromotionContentHandler', () => {
  it('persists real voice and subtitle artifacts using the probed voice duration', async () => {
    const provider = new DeterministicFakeAiProvider();
    const synthesizeSpeech = jest.spyOn(provider, 'synthesizeSpeech');
    const alignSubtitles = jest.spyOn(provider, 'alignSubtitles');
    const writeObject = jest.fn(async (input) => ({
      bucket: input.bucket,
      key: input.key,
      sizeBytes: input.body.byteLength,
      etag: 'etag',
      contentType: input.contentType,
      metadata: input.metadata ?? {},
    }));
    const probeAudio = jest.fn(async () => ({
      channels: 1,
      checksumSha256: 'c'.repeat(64),
      durationMs: 8_640,
      format: 'pcm_s16le',
      sampleRateHz: 16_000,
    }));
    const handler = createPromotionContentHandler({
      mediaProbe: { probeAudio },
      provider,
      storage: { writeObject },
    });
    const source = {
      bucket: 'gameflow-private',
      checksumSha256: 'b'.repeat(64),
      contentType: 'video/mp4',
      objectKey: 'source/video.mp4',
      originalName: 'video.mp4',
    };
    const result = await handler(createEnvelope(source), {
      signal: new AbortController().signal,
    } as WorkerStageContext);

    expect(synthesizeSpeech).toHaveBeenCalledWith(
      expect.objectContaining({
        text: expect.stringContaining('合成大作战'),
        voiceStyle: expect.objectContaining({ voiceCatalogId: 'GF_ENERGETIC_01' }),
      }),
    );
    expect(probeAudio).toHaveBeenCalledWith(
      expect.objectContaining({ contentType: 'audio/wav', bytes: expect.any(Uint8Array) }),
    );
    expect(alignSubtitles).toHaveBeenCalledWith(
      expect.objectContaining({
        audioAssetId: 'artifacts/22222222-2222-4222-8222-222222222222/voice.wav',
        audioDurationMs: 8_640,
      }),
    );
    expect(writeObject).toHaveBeenCalledTimes(3);
    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'gameflow-private',
        contentType: 'audio/wav',
        key: 'artifacts/22222222-2222-4222-8222-222222222222/voice.wav',
      }),
    );
    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'text/x-ass',
        key: 'artifacts/22222222-2222-4222-8222-222222222222/subtitles.ass',
      }),
    );
    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'application/x-subrip',
        key: 'artifacts/22222222-2222-4222-8222-222222222222/subtitles.srt',
      }),
    );
    expect(result).toMatchObject({
      source,
      artifacts: {
        voice: {
          bucket: 'gameflow-private',
          objectKey: 'artifacts/22222222-2222-4222-8222-222222222222/voice.wav',
          checksumSha256: 'c'.repeat(64),
          durationMs: 8_640,
          sampleRateHz: 16_000,
          channels: 1,
        },
        subtitles: {
          cueCount: expect.any(Number),
          ass: {
            objectKey: 'artifacts/22222222-2222-4222-8222-222222222222/subtitles.ass',
          },
          srt: {
            objectKey: 'artifacts/22222222-2222-4222-8222-222222222222/subtitles.srt',
          },
        },
      },
      content: {
        openingHook: expect.stringContaining('合成大作战'),
        callToAction: expect.stringContaining('试玩'),
        narration: expect.any(String),
        subtitleSegments: expect.any(Array),
        title: expect.any(String),
      },
      generation: { provider: 'fake' },
    });
    expect(JSON.stringify(result)).not.toContain('audioBytes');
    expect(JSON.stringify(result)).not.toContain('[Events]');
  });

  it('uses the configured local speech fallback when provider audio is not decodable', async () => {
    const provider = new DeterministicFakeAiProvider();
    const fallbackSpeech = new DeterministicFakeAiProvider();
    const fallback = jest.spyOn(fallbackSpeech, 'synthesizeSpeech');
    const probeAudio = jest
      .fn()
      .mockRejectedValueOnce(new Error('provider returned non-audio bytes'))
      .mockResolvedValueOnce({
        channels: 1,
        checksumSha256: 'f'.repeat(64),
        durationMs: 7_200,
        format: 'pcm_s16le',
        sampleRateHz: 16_000,
      });
    const handler = createPromotionContentHandler({
      mediaProbe: { probeAudio },
      provider,
      speechFallback: fallbackSpeech,
      storage: { writeObject: jest.fn(async () => ({})) },
    });
    const source = {
      bucket: 'gameflow-private',
      checksumSha256: 'b'.repeat(64),
      contentType: 'video/mp4',
      objectKey: 'source/video.mp4',
      originalName: 'video.mp4',
    };

    const result = await handler(createEnvelope(source), {
      signal: new AbortController().signal,
    } as WorkerStageContext);

    expect(fallback).toHaveBeenCalledTimes(1);
    expect(probeAudio).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      generation: { speechFallbackUsed: true },
      artifacts: { voice: { checksumSha256: 'f'.repeat(64) } },
    });
  });
});
