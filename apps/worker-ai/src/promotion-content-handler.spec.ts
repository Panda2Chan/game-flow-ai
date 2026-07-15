import { DeterministicFakeAiProvider } from '@gameflow/ai';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { createPromotionContentHandler } from './promotion-content-handler';

describe('createPromotionContentHandler', () => {
  it('creates H5 conversion content while preserving the source render input', async () => {
    const handler = createPromotionContentHandler(new DeterministicFakeAiProvider());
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
        stageKey: 'generate-promotion-content',
        stageVersion: '1',
        scopeType: 'RUN',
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
      },
      { signal: new AbortController().signal } as WorkerStageContext,
    );

    expect(result).toMatchObject({
      source,
      content: {
        openingHook: expect.stringContaining('合成大作战'),
        callToAction: expect.stringContaining('试玩'),
        narration: expect.any(String),
        subtitleSrt: expect.any(String),
        title: expect.any(String),
      },
      generation: { provider: 'fake' },
    });
  });
});
