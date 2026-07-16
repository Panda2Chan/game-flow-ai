import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { createProbeStageHandler } from './probe-stage-handler';

describe('createProbeStageHandler', () => {
  it('streams the private source into an isolated workspace and returns probe metadata', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-probe-test-'));
    const readObject = jest.fn(async () => Readable.from([Buffer.from('fixture-video')]));
    const probe = jest.fn(async (input: { filePath: string }) => {
      expect(await readFile(input.filePath, 'utf8')).toBe('fixture-video');
      return {
        audio: { channels: 2, codec: 'aac', sampleRate: 48_000 },
        checksum: 'a'.repeat(64),
        durationMs: 15_000,
        formatName: 'mov,mp4',
        sizeBytes: 13,
        tool: { name: 'ffprobe' as const, version: '7.1' },
        video: {
          averageFrameRate: 30,
          codec: 'h264',
          height: 1_920,
          nominalFrameRate: 30,
          pixelFormat: 'yuv420p',
          variableFrameRate: false,
          width: 1_080,
        },
      };
    });
    const handler = createProbeStageHandler({
      limits: { maxBytes: 1024, maxDurationMs: 60_000 },
      probe,
      rootDirectory,
      storage: { readObject },
    });

    const result = await handler(
      {
        schemaVersion: '1',
        logicalJobId: '11111111-1111-4111-8111-111111111111:1',
        stageRunId: '11111111-1111-4111-8111-111111111111',
        attempt: 1,
        pipelineRunId: '22222222-2222-4222-8222-222222222222',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
        scopeType: 'ASSET',
        scopeId: '33333333-3333-4333-8333-333333333333',
        payload: {
          assetId: '33333333-3333-4333-8333-333333333333',
          inputHash: 'b'.repeat(64),
          pipelineRunId: '22222222-2222-4222-8222-222222222222',
          source: {
            bucket: 'gameflow-private',
            checksumSha256: 'a'.repeat(64),
            contentType: 'video/mp4',
            objectKey: 'projects/project/source.mp4',
            originalName: 'source.mp4',
          },
          stageKey: 'probe-and-validate',
        },
      },
      { signal: new AbortController().signal } as WorkerStageContext,
    );

    expect(readObject).toHaveBeenCalledWith({
      bucket: 'gameflow-private',
      key: 'projects/project/source.mp4',
    });
    expect(result).toMatchObject({
      assetId: '33333333-3333-4333-8333-333333333333',
      checksumSha256: 'a'.repeat(64),
      durationMs: 15_000,
      audioPresent: true,
      width: 1_080,
      height: 1_920,
      toolVersion: '7.1',
    });
    expect(await readdir(rootDirectory)).toEqual([]);
    await rm(rootDirectory, { recursive: true });
  });
});
