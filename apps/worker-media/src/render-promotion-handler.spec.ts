import type { WorkerStageContext } from '@gameflow/worker-runtime';

import {
  buildPromotionCompositionFilter,
  createRenderPromotionHandler,
} from './render-promotion-handler';

const source = {
  bucket: 'gameflow-private',
  checksumSha256: 'b'.repeat(64),
  contentType: 'video/mp4',
  objectKey: 'source/video.mp4',
  originalName: 'video.mp4',
};

const payload = {
  source,
  probe: { checksumSha256: 'b'.repeat(64), durationMs: 20_000, audioPresent: true },
  artifacts: {
    voice: {
      bucket: 'gameflow-private',
      objectKey: 'artifacts/run/voice.mp3',
      contentType: 'audio/mpeg',
      checksumSha256: 'c'.repeat(64),
      durationMs: 14_200,
      sampleRateHz: 24_000,
      channels: 1,
      format: 'mp3',
    },
    subtitles: {
      cueCount: 2,
      ass: {
        bucket: 'gameflow-private',
        objectKey: 'artifacts/run/subtitles.ass',
        contentType: 'text/x-ass',
        checksumSha256: 'd'.repeat(64),
      },
      srt: {
        bucket: 'gameflow-private',
        objectKey: 'artifacts/run/subtitles.srt',
        contentType: 'application/x-subrip',
        checksumSha256: 'e'.repeat(64),
      },
    },
  },
  content: {
    openingHook: '合成大作战：这一关你能过吗？',
    narration: '抓住合成时机，完成逆转。',
    callToAction: '打开合成大作战，立即试玩。',
    title: '合成大作战',
    targetDurationMs: 15_000,
    subtitleSegments: [
      { startMs: 0, endMs: 4_000, text: '抓住合成时机' },
      { startMs: 4_000, endMs: 14_200, text: '完成逆转' },
    ],
  },
};

describe('createRenderPromotionHandler', () => {
  it('builds PNG overlays and audio mixing without FFmpeg text filters', () => {
    const filter = buildPromotionCompositionFilter({
      audioPresent: true,
      durationSeconds: 15,
      layers: [
        { endSeconds: 3, inputIndex: 2, startSeconds: 0 },
        { endSeconds: 8, inputIndex: 3, startSeconds: 3 },
      ],
    });

    expect(filter).toContain('overlay=0:0');
    expect(filter).toContain('fade=t=in');
    expect(filter).toContain('amix=inputs=2');
    expect(filter).toContain('format=yuv420p');
    expect(filter).toContain('out_range=tv');
    expect(filter).toContain('setparams=range=limited');
    expect(filter).not.toMatch(/subtitles=|drawtext=|ass=/);
  });

  it('stores MP4 and cover only after promotion completeness passes', async () => {
    const writeObject = jest.fn(async (input) => ({
      bucket: input.bucket,
      key: input.key,
      sizeBytes: input.body.byteLength,
      etag: 'etag',
      contentType: input.contentType,
      metadata: input.metadata,
    }));
    const render = jest.fn(async () => ({
      bytes: new Uint8Array([1, 2, 3]),
      checksumSha256: 'f'.repeat(64),
      coverBytes: new Uint8Array([4, 5, 6]),
      coverChecksumSha256: 'a'.repeat(64),
      durationMs: 15_000,
      height: 1_920,
      width: 1_080,
      composition: {
        coverGenerated: true,
        ctaVisible: true,
        hookVisible: true,
        subtitleBurnedIn: true,
        voiceMixed: true,
      },
      quality: { findings: [], passed: true },
    }));
    const handler = createRenderPromotionHandler({
      maxWorkspaceBytes: 1024,
      render,
      rootDirectory: '/tmp',
      storage: { readObject: jest.fn(), writeObject },
    });

    const result = await handler(
      {
        schemaVersion: '1',
        logicalJobId: '11111111-1111-4111-8111-111111111111:1',
        stageRunId: '11111111-1111-4111-8111-111111111111',
        attempt: 1,
        pipelineRunId: '22222222-2222-4222-8222-222222222222',
        stageKey: 'render-promotion-video',
        stageVersion: '2',
        scopeType: 'RUN',
        scopeId: '22222222-2222-4222-8222-222222222222',
        payload,
      },
      { signal: new AbortController().signal } as WorkerStageContext,
    );

    expect(render).toHaveBeenCalledWith(
      expect.objectContaining({
        voice: expect.objectContaining({ objectKey: 'artifacts/run/voice.mp3' }),
        subtitleSegments: payload.content.subtitleSegments,
      }),
    );
    expect(writeObject).toHaveBeenCalledTimes(2);
    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'video/mp4',
        key: 'exports/22222222-2222-4222-8222-222222222222/final.mp4',
      }),
    );
    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        contentType: 'image/png',
        key: 'exports/22222222-2222-4222-8222-222222222222/cover.png',
      }),
    );
    expect(result).toMatchObject({
      downloadEligible: true,
      cover: { objectKey: 'exports/22222222-2222-4222-8222-222222222222/cover.png' },
      output: { objectKey: 'exports/22222222-2222-4222-8222-222222222222/final.mp4' },
      quality: { passed: true },
      composition: {
        voiceMixed: true,
        subtitleBurnedIn: true,
        hookVisible: true,
        ctaVisible: true,
        coverGenerated: true,
      },
    });
  });

  it('fails the stage when any required promotion element is missing', async () => {
    const handler = createRenderPromotionHandler({
      maxWorkspaceBytes: 1024,
      render: jest.fn(async () => ({
        bytes: new Uint8Array([1]),
        checksumSha256: 'f'.repeat(64),
        coverBytes: new Uint8Array([2]),
        coverChecksumSha256: 'a'.repeat(64),
        durationMs: 15_000,
        height: 1_920,
        width: 1_080,
        composition: {
          coverGenerated: true,
          ctaVisible: true,
          hookVisible: true,
          subtitleBurnedIn: false,
          voiceMixed: true,
        },
        quality: { findings: ['SUBTITLE_MISSING'], passed: false },
      })),
      rootDirectory: '/tmp',
      storage: { readObject: jest.fn(), writeObject: jest.fn() },
    });

    await expect(
      handler(
        {
          schemaVersion: '1',
          logicalJobId: '11111111-1111-4111-8111-111111111111:1',
          stageRunId: '11111111-1111-4111-8111-111111111111',
          attempt: 1,
          pipelineRunId: '22222222-2222-4222-8222-222222222222',
          stageKey: 'render-promotion-video',
          stageVersion: '2',
          scopeType: 'RUN',
          scopeId: '22222222-2222-4222-8222-222222222222',
          payload,
        },
        { signal: new AbortController().signal } as WorkerStageContext,
      ),
    ).rejects.toThrow('Promotion video completeness check failed');
  });
});
