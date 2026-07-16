import { access, copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { probeAndValidateMedia } from '../src';

const fixturesDirectory = join(__dirname, 'fixtures');

describe('probeAndValidateMedia', () => {
  it('validates a playable video and returns normalized stream metadata', async () => {
    const result = await probeAndValidateMedia({
      allowedRoot: fixturesDirectory,
      filePath: join(fixturesDirectory, 'landscape.mp4'),
      limits: {
        maxBytes: 64 * 1024,
        maxDurationMs: 5_000,
        maxHeight: 1080,
        maxWidth: 1920,
      },
      mimeType: 'video/mp4',
      originalFileName: 'gameplay.mp4',
    });

    expect(result).toMatchObject({
      audio: {
        channels: 1,
        codec: 'aac',
        sampleRate: 16_000,
      },
      checksum: '9beb63b5808da4b48344cc0d35643283cc28f5e0d96ecbb6f3c115084d22d100',
      durationMs: 1_200,
      formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
      sizeBytes: 16_612,
      tool: {
        name: 'ffprobe',
      },
      video: {
        averageFrameRate: 10,
        codec: 'h264',
        height: 90,
        nominalFrameRate: 10,
        pixelFormat: 'yuv420p',
        variableFrameRate: false,
        width: 160,
      },
    });
    expect(result.tool.version).toMatch(/^\d+\.\d+/);
  });

  it('accepts a valid video without an audio stream', async () => {
    const result = await probeAndValidateMedia({
      allowedRoot: fixturesDirectory,
      filePath: join(fixturesDirectory, 'no-audio.mp4'),
      limits: {
        maxBytes: 64 * 1024,
        maxDurationMs: 5_000,
        maxHeight: 1080,
        maxWidth: 1920,
      },
      mimeType: 'video/mp4',
      originalFileName: 'silent-gameplay.mp4',
    });

    expect(result.audio).toBeNull();
    expect(result.video.codec).toBe('h264');
    expect(result.durationMs).toBe(800);
  });

  it('returns stable codes for invalid media and configured limits', async () => {
    const baseInput = {
      allowedRoot: fixturesDirectory,
      limits: {
        maxBytes: 64 * 1024,
        maxDurationMs: 5_000,
        maxHeight: 1080,
        maxWidth: 1920,
      },
      mimeType: 'video/mp4',
      originalFileName: 'gameplay.mp4',
    } as const;

    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'damaged.mp4'),
      }),
    ).rejects.toMatchObject({ code: 'INVALID_CONTAINER', recoverable: false });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'truncated.mp4'),
      }),
    ).rejects.toMatchObject({ code: 'PROBE_FAILED' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'audio-only.mp4'),
      }),
    ).rejects.toMatchObject({ code: 'VIDEO_STREAM_MISSING' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'landscape.mp4'),
        mimeType: 'text/plain',
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_MIME_TYPE' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'landscape.mp4'),
        originalFileName: 'gameplay.avi',
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_EXTENSION' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'landscape.mp4'),
        limits: { ...baseInput.limits, maxBytes: 100 },
      }),
    ).rejects.toMatchObject({ code: 'FILE_SIZE_LIMIT_EXCEEDED' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'landscape.mp4'),
        limits: { ...baseInput.limits, maxDurationMs: 100 },
      }),
    ).rejects.toMatchObject({ code: 'DURATION_LIMIT_EXCEEDED' });
    await expect(
      probeAndValidateMedia({
        ...baseInput,
        filePath: join(fixturesDirectory, 'landscape.mp4'),
        limits: { ...baseInput.limits, maxWidth: 100 },
      }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_DIMENSIONS' });
  });

  it('preserves portrait dimensions and identifies variable frame rate', async () => {
    const limits = {
      maxBytes: 64 * 1024,
      maxDurationMs: 5_000,
      maxHeight: 1080,
      maxWidth: 1920,
    };
    const [portrait, vfr] = await Promise.all([
      probeAndValidateMedia({
        allowedRoot: fixturesDirectory,
        filePath: join(fixturesDirectory, 'portrait.mp4'),
        limits,
        mimeType: 'video/mp4',
        originalFileName: 'portrait.mp4',
      }),
      probeAndValidateMedia({
        allowedRoot: fixturesDirectory,
        filePath: join(fixturesDirectory, 'vfr.mp4'),
        limits,
        mimeType: 'video/mp4',
        originalFileName: 'vfr.mp4',
      }),
    ]);

    expect(portrait.video).toMatchObject({ height: 160, width: 90 });
    expect(vfr.video).toMatchObject({
      averageFrameRate: 11.25,
      nominalFrameRate: 12,
      variableFrameRate: true,
    });
  });

  it('blocks path traversal and treats shell characters as a literal file path', async () => {
    const temporaryRoot = await mkdtemp(join(tmpdir(), 'gameflow-probe-'));
    const literalPath = join(temporaryRoot, 'clip;touch never.mp4');
    const markerPath = join(temporaryRoot, 'never');
    const limits = {
      maxBytes: 64 * 1024,
      maxDurationMs: 5_000,
      maxHeight: 1080,
      maxWidth: 1920,
    };

    try {
      await copyFile(join(fixturesDirectory, 'landscape.mp4'), literalPath);
      await expect(
        probeAndValidateMedia({
          allowedRoot: fixturesDirectory,
          filePath: join(fixturesDirectory, '..', 'media-probe.test.ts'),
          limits,
          mimeType: 'video/mp4',
          originalFileName: 'display.mp4',
        }),
      ).rejects.toMatchObject({ code: 'PATH_OUTSIDE_ALLOWED_ROOT' });

      const result = await probeAndValidateMedia({
        allowedRoot: temporaryRoot,
        filePath: literalPath,
        limits,
        mimeType: 'video/mp4',
        originalFileName: '../../display;still-metadata.mp4',
      });

      expect(result.video.codec).toBe('h264');
      await expect(access(markerPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(temporaryRoot, { force: true, recursive: true });
    }
  });
});
