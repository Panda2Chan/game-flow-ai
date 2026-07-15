import type { WorkerStageContext } from '@gameflow/worker-runtime';

import {
  buildPromotionVideoFilter,
  createRenderPromotionHandler,
} from './render-promotion-handler';

describe('createRenderPromotionHandler', () => {
  it('falls back to a text-free vertical filter when FFmpeg has no subtitle filter', () => {
    const filter = buildPromotionVideoFilter('/tmp/promotion.srt', false);
    expect(filter).toContain('scale=1080:1920');
    expect(filter).not.toContain('subtitles=');
  });

  it('stores a rendered vertical MP4 under the pipeline export prefix', async () => {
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
      checksumSha256: 'c'.repeat(64),
      durationMs: 15_000,
      height: 1_920,
      width: 1_080,
    }));
    const handler = createRenderPromotionHandler({
      maxWorkspaceBytes: 1024,
      render,
      rootDirectory: '/tmp',
      storage: { readObject: jest.fn(), writeObject },
    });
    const source = {
      bucket: 'gameflow-private',
      checksumSha256: 'b'.repeat(64),
      contentType: 'video/mp4',
      objectKey: 'source/video.mp4',
      originalName: 'video.mp4',
    };

    const result = await handler(
      {
        schemaVersion: '1',
        logicalJobId: '11111111-1111-4111-8111-111111111111:1',
        stageRunId: '11111111-1111-4111-8111-111111111111',
        attempt: 1,
        pipelineRunId: '22222222-2222-4222-8222-222222222222',
        stageKey: 'render-promotion-video',
        stageVersion: '1',
        scopeType: 'RUN',
        scopeId: '22222222-2222-4222-8222-222222222222',
        payload: {
          source,
          probe: { checksumSha256: 'b'.repeat(64), durationMs: 20_000 },
          content: {
            openingHook: '合成大作战：这一关你能过吗？',
            narration: '抓住合成时机，完成逆转。',
            callToAction: '打开合成大作战，立即试玩。',
            title: '合成大作战',
            subtitleSrt: '1',
          },
        },
      },
      { signal: new AbortController().signal } as WorkerStageContext,
    );

    expect(writeObject).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'gameflow-private',
        contentType: 'video/mp4',
        key: 'exports/22222222-2222-4222-8222-222222222222/preview.mp4',
      }),
    );
    expect(result).toMatchObject({
      downloadEligible: true,
      output: {
        bucket: 'gameflow-private',
        objectKey: 'exports/22222222-2222-4222-8222-222222222222/preview.mp4',
        checksumSha256: 'c'.repeat(64),
        width: 1_080,
        height: 1_920,
      },
    });
  });
});
