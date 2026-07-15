import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import {
  analyzeAudioRhythm,
  assertRenderEligibleArtifacts,
  createAnalysisProxy,
  detectSceneTimestamps,
  extractAnalysisAudio,
  extractAnalysisFrames,
  planPeriodicFrameTimestamps,
  planReferenceSamples,
  probeAndValidateMedia,
  withTaskWorkspace,
} from '../src';

const fixturesDirectory = join(__dirname, 'fixtures');

describe('media preprocessing', () => {
  it('creates a validated analysis proxy and reuses a matching input hash', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-preprocess-'));

    try {
      await withTaskWorkspace({ maxBytes: 512 * 1024, rootDirectory }, async (workspace) => {
        const sourcePath = workspace.allocateFilePath('.mp4');
        await copyFile(join(fixturesDirectory, 'landscape.mp4'), sourcePath);
        const source = await probeAndValidateMedia({
          allowedRoot: workspace.directory,
          filePath: sourcePath,
          limits: {
            maxBytes: 64 * 1024,
            maxDurationMs: 5_000,
            maxHeight: 1080,
            maxWidth: 1920,
          },
          mimeType: 'video/mp4',
          originalFileName: 'source.mp4',
        });
        const artifact = await createAnalysisProxy({
          maxDimension: 120,
          maxFrameRate: 5,
          source,
          sourcePath,
          workspace,
        });

        expect(artifact).toMatchObject({
          kind: 'ANALYSIS_PROXY',
          sourceChecksum: source.checksum,
          metadata: {
            audio: null,
            durationMs: 1_200,
            video: {
              averageFrameRate: 5,
              height: 68,
              width: 120,
            },
          },
        });
        expect(artifact.checksum).toHaveLength(64);
        expect(artifact.inputHash).toHaveLength(64);
        expect(artifact.toolVersions.ffmpeg).toMatch(/^\d+\.\d+/);

        const reused = await createAnalysisProxy({
          maxDimension: 120,
          maxFrameRate: 5,
          reuse: async (inputHash) => (inputHash === artifact.inputHash ? artifact : undefined),
          source,
          sourcePath: join(workspace.directory, 'does-not-exist.mp4'),
          workspace,
        });
        expect(reused).toBe(artifact);
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('extracts normalized audio and explicitly skips a source without audio', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-preprocess-'));

    try {
      await withTaskWorkspace({ maxBytes: 512 * 1024, rootDirectory }, async (workspace) => {
        const sourcePath = workspace.allocateFilePath('.mp4');
        const noAudioPath = workspace.allocateFilePath('.mp4');
        await Promise.all([
          copyFile(join(fixturesDirectory, 'landscape.mp4'), sourcePath),
          copyFile(join(fixturesDirectory, 'no-audio.mp4'), noAudioPath),
        ]);
        const limits = {
          maxBytes: 64 * 1024,
          maxDurationMs: 5_000,
          maxHeight: 1080,
          maxWidth: 1920,
        };
        const [source, noAudioSource] = await Promise.all([
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: sourcePath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'source.mp4',
          }),
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: noAudioPath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'no-audio.mp4',
          }),
        ]);

        const extracted = await extractAnalysisAudio({
          source,
          sourcePath,
          workspace,
        });
        expect(extracted).toMatchObject({
          status: 'CREATED',
          artifact: {
            audio: {
              channels: 1,
              codec: 'pcm_s16le',
              sampleRate: 16_000,
            },
            kind: 'ANALYSIS_AUDIO',
            sourceChecksum: source.checksum,
          },
        });
        if (extracted.status !== 'CREATED') throw new Error('Audio was not created.');
        expect(extracted.artifact.checksum).toHaveLength(64);
        expect(extracted.artifact.durationMs).toBeGreaterThanOrEqual(source.durationMs);
        expect(extracted.artifact.durationMs).toBeLessThan(source.durationMs + 100);

        await expect(
          extractAnalysisAudio({
            source: noAudioSource,
            sourcePath: noAudioPath,
            workspace,
          }),
        ).resolves.toMatchObject({
          artifact: null,
          status: 'SKIPPED_NO_AUDIO',
        });
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('detects hard scene cuts and extracts traceable PNG frames', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-preprocess-'));

    try {
      await withTaskWorkspace({ maxBytes: 512 * 1024, rootDirectory }, async (workspace) => {
        const sourcePath = workspace.allocateFilePath('.mp4');
        await copyFile(join(fixturesDirectory, 'scene-cuts.mp4'), sourcePath);
        const source = await probeAndValidateMedia({
          allowedRoot: workspace.directory,
          filePath: sourcePath,
          limits: {
            maxBytes: 64 * 1024,
            maxDurationMs: 5_000,
            maxHeight: 1080,
            maxWidth: 1920,
          },
          mimeType: 'video/mp4',
          originalFileName: 'scenes.mp4',
        });
        const scenes = await detectSceneTimestamps({
          maxScenes: 4,
          sceneThreshold: 0.2,
          source,
          sourcePath,
          workspace,
        });

        expect(scenes.timestampsMs).toEqual([400, 800]);
        expect(scenes.sourceChecksum).toBe(source.checksum);
        const frames = await extractAnalysisFrames({
          samples: scenes.timestampsMs.map((timestampMs) => ({
            reason: 'SCENE' as const,
            timestampMs,
          })),
          source,
          sourcePath,
          sourceRole: 'SOURCE_VIDEO',
          workspace,
        });

        expect(frames).toHaveLength(2);
        expect(frames.map((frame) => frame.sourceTimestampMs)).toEqual([400, 800]);
        for (const frame of frames) {
          expect(frame).toMatchObject({
            kind: 'ANALYSIS_FRAME',
            renderEligible: true,
            samplingReason: 'SCENE',
            sourceChecksum: source.checksum,
            sourceRole: 'SOURCE_VIDEO',
          });
          expect(frame.checksum).toHaveLength(64);
          expect(frame.inputHash).toHaveLength(64);
        }
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('isolates reference frames and derives rhythm without exposing reference media to render', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-preprocess-'));

    try {
      await withTaskWorkspace({ maxBytes: 512 * 1024, rootDirectory }, async (workspace) => {
        const referencePath = workspace.allocateFilePath('.mp4');
        const silentPath = workspace.allocateFilePath('.mp4');
        await Promise.all([
          copyFile(join(fixturesDirectory, 'scene-cuts.mp4'), referencePath),
          copyFile(join(fixturesDirectory, 'silent.mp4'), silentPath),
        ]);
        const limits = {
          maxBytes: 64 * 1024,
          maxDurationMs: 5_000,
          maxHeight: 1080,
          maxWidth: 1920,
        };
        const [reference, silent] = await Promise.all([
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: referencePath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'reference.mp4',
          }),
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: silentPath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'silent.mp4',
          }),
        ]);
        const samplePlan = planReferenceSamples({
          durationMs: reference.durationMs,
          maxFrames: 4,
          sceneTimestampsMs: [400, 800],
        });
        const frames = await extractAnalysisFrames({
          samples: samplePlan,
          source: reference,
          sourcePath: referencePath,
          sourceRole: 'REFERENCE_VIDEO',
          workspace,
        });

        expect(frames).toHaveLength(4);
        expect(frames[0]).toMatchObject({
          renderEligible: false,
          samplingReason: 'OPENING',
          sourceRole: 'REFERENCE_VIDEO',
          sourceTimestampMs: 0,
        });
        for (const frame of frames) {
          expect(basename(dirname(frame.filePath))).toMatch(/^reference-derived-/);
        }
        expect(() => assertRenderEligibleArtifacts(frames)).toThrow(
          expect.objectContaining({ code: 'REFERENCE_ASSET_FORBIDDEN' }),
        );

        const silentRhythm = await analyzeAudioRhythm({
          source: silent,
          sourcePath: silentPath,
          sourceRole: 'REFERENCE_VIDEO',
          workspace,
        });
        expect(silentRhythm).toMatchObject({
          activeRatio: 0,
          available: true,
          pauseIntervals: [{ endMs: 1_000, startMs: 0 }],
          renderEligible: false,
          sourceRole: 'REFERENCE_VIDEO',
        });
        await expect(
          analyzeAudioRhythm({
            source: reference,
            sourcePath: referencePath,
            sourceRole: 'REFERENCE_VIDEO',
            workspace,
          }),
        ).resolves.toMatchObject({
          available: false,
          reason: 'NO_AUDIO',
        });
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('extracts one deterministic frame from an extremely short video', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-preprocess-'));

    try {
      await withTaskWorkspace({ maxBytes: 256 * 1024, rootDirectory }, async (workspace) => {
        const sourcePath = workspace.allocateFilePath('.mp4');
        await copyFile(join(fixturesDirectory, 'very-short.mp4'), sourcePath);
        const source = await probeAndValidateMedia({
          allowedRoot: workspace.directory,
          filePath: sourcePath,
          limits: {
            maxBytes: 64 * 1024,
            maxDurationMs: 5_000,
            maxHeight: 1080,
            maxWidth: 1920,
          },
          mimeType: 'video/mp4',
          originalFileName: 'short.mp4',
        });
        const timestamps = planPeriodicFrameTimestamps({
          durationMs: source.durationMs,
          intervalMs: 1_000,
          maxFrames: 4,
        });
        const frames = await extractAnalysisFrames({
          samples: timestamps.map((timestampMs) => ({
            reason: 'PERIODIC' as const,
            timestampMs,
          })),
          source,
          sourcePath,
          sourceRole: 'SOURCE_VIDEO',
          workspace,
        });

        expect(timestamps).toEqual([0]);
        expect(frames).toHaveLength(1);
        expect(frames[0]).toMatchObject({
          fileSizeBytes: expect.any(Number),
          sourceTimestampMs: 0,
        });
        expect(frames[0]?.fileSizeBytes).toBeGreaterThan(0);
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });
});
