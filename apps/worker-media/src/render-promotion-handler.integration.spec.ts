import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { InMemoryStorageFake } from '@gameflow/storage';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { createRenderPromotionHandler } from './render-promotion-handler';

describe('promotion render with real FFmpeg', () => {
  jest.setTimeout(60_000);

  it('renders voice, PNG text overlays and a cover without FFmpeg text filters', async () => {
    const storage = new InMemoryStorageFake();
    const sourceBytes = await readFile(
      resolve(__dirname, '../../../packages/media/test/fixtures/portrait.mp4'),
    );
    const voiceBytes = await readFile(
      resolve(__dirname, '../../../packages/media/test/fixtures/voice.wav'),
    );
    const bucket = 'gameflow-private';
    await Promise.all([
      storage.writeObject({
        body: sourceBytes,
        bucket,
        contentType: 'video/mp4',
        key: 'source/portrait.mp4',
      }),
      storage.writeObject({
        body: voiceBytes,
        bucket,
        contentType: 'audio/wav',
        key: 'artifacts/run/voice.wav',
      }),
      storage.writeObject({
        body: new TextEncoder().encode('[Script Info]\n[Events]'),
        bucket,
        contentType: 'text/x-ass',
        key: 'artifacts/run/subtitles.ass',
      }),
      storage.writeObject({
        body: new TextEncoder().encode('1\n00:00:00,000 --> 00:00:00,600\n抓住时机'),
        bucket,
        contentType: 'application/x-subrip',
        key: 'artifacts/run/subtitles.srt',
      }),
    ]);
    const handler = createRenderPromotionHandler({
      maxWorkspaceBytes: 128 * 1_024 * 1_024,
      rootDirectory: resolve(tmpdir(), 'gameflow-media-integration'),
      storage,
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
        payload: {
          artifacts: {
            voice: {
              bucket,
              channels: 1,
              checksumSha256: 'c'.repeat(64),
              contentType: 'audio/wav',
              durationMs: 1_200,
              format: 'pcm_s16le',
              objectKey: 'artifacts/run/voice.wav',
              sampleRateHz: 16_000,
            },
            subtitles: {
              cueCount: 2,
              ass: {
                bucket,
                checksumSha256: 'd'.repeat(64),
                contentType: 'text/x-ass',
                objectKey: 'artifacts/run/subtitles.ass',
              },
              srt: {
                bucket,
                checksumSha256: 'e'.repeat(64),
                contentType: 'application/x-subrip',
                objectKey: 'artifacts/run/subtitles.srt',
              },
            },
          },
          content: {
            callToAction: '立即试玩',
            narration: '抓住时机，完成逆转。',
            openingHook: '最后一秒，还有机会吗？',
            subtitleSegments: [
              { endMs: 600, startMs: 0, text: '抓住时机' },
              { endMs: 1_200, startMs: 600, text: '完成逆转' },
            ],
            targetDurationMs: 1_200,
            title: '合成大作战',
          },
          probe: {
            audioPresent: true,
            checksumSha256: 'b'.repeat(64),
            durationMs: 1_000,
          },
          source: {
            bucket,
            checksumSha256: 'b'.repeat(64),
            contentType: 'video/mp4',
            objectKey: 'source/portrait.mp4',
            originalName: 'portrait.mp4',
          },
        },
      },
      { signal: new AbortController().signal } as WorkerStageContext,
    );

    expect(result).toMatchObject({
      downloadEligible: true,
      composition: {
        coverGenerated: true,
        ctaVisible: true,
        hookVisible: true,
        subtitleBurnedIn: true,
        voiceMixed: true,
      },
      output: {
        contentType: 'video/mp4',
        height: 1_920,
        width: 1_080,
      },
      cover: {
        contentType: 'image/png',
        height: 1_920,
        width: 1_080,
      },
      quality: { findings: [], passed: true },
    });
    await expect(
      storage.headObject({
        bucket,
        key: 'exports/22222222-2222-4222-8222-222222222222/final.mp4',
      }),
    ).resolves.toMatchObject({ contentType: 'video/mp4' });
    await expect(
      storage.headObject({
        bucket,
        key: 'exports/22222222-2222-4222-8222-222222222222/cover.png',
      }),
    ).resolves.toMatchObject({ contentType: 'image/png' });
  });
});
