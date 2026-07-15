import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  adaptVideoToVerticalCanvas,
  buildFinalRenderCommand,
  cutVideoClip,
  detectFfmpegCapabilities,
  FINAL_RENDER_PRESET,
  probeAndValidateMedia,
  qualityCheckVideo,
  renderFinalVideo,
  sampleVideoPixel,
  validateAssSubtitleFile,
  withTaskWorkspace,
} from '../src';

const fixturesDirectory = join(__dirname, 'fixtures');

describe('video rendering', () => {
  it('cuts real clips at source boundaries and reuses an identical window', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-render-'));

    try {
      await withTaskWorkspace({ maxBytes: 4 * 1024 * 1024, rootDirectory }, async (workspace) => {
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
        const opening = await cutVideoClip({
          centerMs: 50,
          source,
          sourcePath,
          targetDurationMs: 500,
          workspace,
        });
        const ending = await cutVideoClip({
          centerMs: 1_150,
          source,
          sourcePath,
          targetDurationMs: 500,
          workspace,
        });

        expect(opening.window).toEqual({ endMs: 500, startMs: 0 });
        expect(ending.window).toEqual({ endMs: 1_200, startMs: 700 });
        for (const clip of [opening, ending]) {
          expect(clip).toMatchObject({
            kind: 'CLIP',
            sourceChecksum: source.checksum,
            sourceRole: 'SOURCE_VIDEO',
          });
          expect(clip.actualDurationMs).toBeGreaterThanOrEqual(480);
          expect(clip.actualDurationMs).toBeLessThanOrEqual(560);
          expect(clip.checksum).toHaveLength(64);
          expect(clip.toolVersions.ffmpeg).toMatch(/^\d+\.\d+/);
        }

        const reused = await cutVideoClip({
          centerMs: 80,
          reuse: async (inputHash) => (inputHash === opening.inputHash ? opening : undefined),
          source,
          sourcePath: join(workspace.directory, 'does-not-exist.mp4'),
          targetDurationMs: 500,
          workspace,
        });
        expect(reused).toBe(opening);
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('renders landscape and portrait clips to a non-stretched 1080x1920 canvas', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-render-'));

    try {
      await withTaskWorkspace({ maxBytes: 32 * 1024 * 1024, rootDirectory }, async (workspace) => {
        const landscapePath = workspace.allocateFilePath('.mp4');
        const portraitPath = workspace.allocateFilePath('.mp4');
        await Promise.all([
          copyFile(join(fixturesDirectory, 'landscape.mp4'), landscapePath),
          copyFile(join(fixturesDirectory, 'portrait.mp4'), portraitPath),
        ]);
        const limits = {
          maxBytes: 64 * 1024,
          maxDurationMs: 5_000,
          maxHeight: 1080,
          maxWidth: 1920,
        };
        const [landscape, portrait] = await Promise.all([
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: landscapePath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'landscape.mp4',
          }),
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: portraitPath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'portrait.mp4',
          }),
        ]);
        const [landscapeOutput, portraitOutput] = await Promise.all([
          adaptVideoToVerticalCanvas({
            source: landscape,
            sourcePath: landscapePath,
            workspace,
          }),
          adaptVideoToVerticalCanvas({
            source: portrait,
            sourcePath: portraitPath,
            workspace,
          }),
        ]);

        expect(landscapeOutput).toMatchObject({
          canvas: {
            contentRect: { height: 608, width: 1080, x: 0, y: 656 },
            height: 1920,
            strategy: 'BLURRED_BACKGROUND_FIT',
            width: 1080,
          },
          metadata: {
            video: { height: 1920, width: 1080 },
          },
        });
        expect(
          landscapeOutput.canvas.contentRect.width / landscapeOutput.canvas.contentRect.height,
        ).toBeCloseTo(landscape.video.width / landscape.video.height, 2);
        const [topPixel, centerPixel] = await Promise.all([
          sampleVideoPixel({
            sourcePath: landscapeOutput.filePath,
            timestampMs: 200,
            workspace,
            x: 540,
            y: 100,
          }),
          sampleVideoPixel({
            sourcePath: landscapeOutput.filePath,
            timestampMs: 200,
            workspace,
            x: 540,
            y: 960,
          }),
        ]);
        expect(topPixel).not.toEqual(centerPixel);

        expect(portraitOutput).toMatchObject({
          canvas: {
            contentRect: { height: 1920, width: 1080, x: 0, y: 0 },
            height: 1920,
            strategy: 'SAFE_FILL',
            width: 1080,
          },
          metadata: {
            video: { height: 1920, width: 1080 },
          },
        });
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('validates ASS safe-area timing and builds a fixed final encoding command', async () => {
    const subtitle = await validateAssSubtitleFile({
      durationMs: 1_200,
      filePath: join(fixturesDirectory, 'safe.ass'),
      safeArea: {
        maxCharsPerLine: 24,
        maxLines: 2,
        minimumBottomMarginPx: 180,
      },
    });
    expect(subtitle).toMatchObject({
      cueCount: 1,
      cues: [{ endMs: 900, lineCount: 2, startMs: 100 }],
      playResolution: { height: 1920, width: 1080 },
    });

    const command = buildFinalRenderCommand({
      assPath: '/server/task/safe.ass',
      durationMs: 1_200,
      outputPath: '/server/task/final.mp4',
      sourceHasAudio: true,
      sourcePath: '/server/task/source.mp4',
      voicePath: '/server/task/voice.wav',
    });
    expect(command.preset).toEqual(FINAL_RENDER_PRESET);
    expect(command.args).toEqual(
      expect.arrayContaining([
        '-c:v',
        'libx264',
        '-c:a',
        'aac',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
      ]),
    );
    expect(command.filterComplex).toContain('highpass=f=80');
    expect(command.filterComplex).toContain('volume=0.25');
    expect(command.filterComplex).toContain('amix=inputs=2');
    expect(command.filterComplex).toContain('loudnorm=I=-16:TP=-1.5:LRA=11');
    expect(command.filterComplex).toContain("ass='/server/task/safe.ass'");

    const noSourceAudio = buildFinalRenderCommand({
      durationMs: 1_200,
      outputPath: '/server/task/no-source-audio.mp4',
      sourceHasAudio: false,
      sourcePath: '/server/task/source.mp4',
      voicePath: '/server/task/voice.wav',
    });
    expect(noSourceAudio.filterComplex).not.toContain('[0:a]');
    expect(noSourceAudio.filterComplex).toContain('[1:a]aresample=48000,volume=1');
  });

  it('mixes approved voice with or without source audio into a fixed final MP4', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-render-'));

    try {
      await withTaskWorkspace({ maxBytes: 64 * 1024 * 1024, rootDirectory }, async (workspace) => {
        const sourceWithAudioPath = workspace.allocateFilePath('.mp4');
        const sourceWithoutAudioPath = workspace.allocateFilePath('.mp4');
        const voicePath = workspace.allocateFilePath('.wav');
        await Promise.all([
          copyFile(join(fixturesDirectory, 'landscape.mp4'), sourceWithAudioPath),
          copyFile(join(fixturesDirectory, 'no-audio.mp4'), sourceWithoutAudioPath),
          copyFile(join(fixturesDirectory, 'voice.wav'), voicePath),
        ]);
        const limits = {
          maxBytes: 64 * 1024,
          maxDurationMs: 5_000,
          maxHeight: 1080,
          maxWidth: 1920,
        };
        const [sourceWithAudio, sourceWithoutAudio] = await Promise.all([
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: sourceWithAudioPath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'with-audio.mp4',
          }),
          probeAndValidateMedia({
            allowedRoot: workspace.directory,
            filePath: sourceWithoutAudioPath,
            limits,
            mimeType: 'video/mp4',
            originalFileName: 'without-audio.mp4',
          }),
        ]);
        const [verticalWithAudio, verticalWithoutAudio] = await Promise.all([
          adaptVideoToVerticalCanvas({
            source: sourceWithAudio,
            sourcePath: sourceWithAudioPath,
            workspace,
          }),
          adaptVideoToVerticalCanvas({
            source: sourceWithoutAudio,
            sourcePath: sourceWithoutAudioPath,
            workspace,
          }),
        ]);
        const [mixed, voiceOnly] = await Promise.all([
          renderFinalVideo({
            source: verticalWithAudio.metadata,
            sourcePath: verticalWithAudio.filePath,
            voicePath,
            workspace,
          }),
          renderFinalVideo({
            source: verticalWithoutAudio.metadata,
            sourcePath: verticalWithoutAudio.filePath,
            voicePath,
            workspace,
          }),
        ]);

        for (const artifact of [mixed, voiceOnly]) {
          expect(artifact).toMatchObject({
            fastStart: true,
            kind: 'FINAL_CANDIDATE',
            metadata: {
              audio: { codec: 'aac' },
              video: {
                codec: 'h264',
                height: 1920,
                pixelFormat: 'yuv420p',
                width: 1080,
              },
            },
            preset: FINAL_RENDER_PRESET,
          });
          expect(artifact.metadata.durationMs).toBeGreaterThan(700);
          expect(artifact.checksum).toHaveLength(64);
          expect(artifact.toolVersions.ffmpeg).toMatch(/^\d+\.\d+/);
          const quality = await qualityCheckVideo({
            allowedRoot: workspace.directory,
            expectedDurationMs: artifact.metadata.durationMs,
            filePath: artifact.filePath,
            workspace,
          });
          expect(quality).toMatchObject({
            downloadEligible: true,
            findings: [],
            passed: true,
          });
        }

        const outOfTimelineAssPath = await workspace.writeFile(
          (await readFile(join(fixturesDirectory, 'safe.ass'), 'utf8')).replace(
            '0:00:00.90',
            '0:00:05.00',
          ),
          '.ass',
        );
        const subtitleFailure = await qualityCheckVideo({
          allowedRoot: workspace.directory,
          assPath: outOfTimelineAssPath,
          expectedDurationMs: mixed.metadata.durationMs,
          filePath: mixed.filePath,
          workspace,
        });
        expect(subtitleFailure).toMatchObject({
          downloadEligible: false,
          passed: false,
        });
        expect(subtitleFailure.findings.map((finding) => finding.code)).toContain(
          'SUBTITLE_INVALID',
        );
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('burns ASS when supported or returns an explicit libass capability diagnostic', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-render-'));

    try {
      await withTaskWorkspace({ maxBytes: 48 * 1024 * 1024, rootDirectory }, async (workspace) => {
        const sourcePath = workspace.allocateFilePath('.mp4');
        const voicePath = workspace.allocateFilePath('.wav');
        const assPath = workspace.allocateFilePath('.ass');
        await Promise.all([
          copyFile(join(fixturesDirectory, 'portrait.mp4'), sourcePath),
          copyFile(join(fixturesDirectory, 'voice.wav'), voicePath),
          copyFile(join(fixturesDirectory, 'safe.ass'), assPath),
        ]);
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
          originalFileName: 'portrait.mp4',
        });
        const vertical = await adaptVideoToVerticalCanvas({
          source,
          sourcePath,
          workspace,
        });
        const capabilities = await detectFfmpegCapabilities({ workspace });

        expect(capabilities).toMatchObject({
          blackDetectFilter: true,
          silenceDetectFilter: true,
        });
        const render = renderFinalVideo({
          assPath,
          source: vertical.metadata,
          sourcePath: vertical.filePath,
          voicePath,
          workspace,
        });
        if (capabilities.assFilter || capabilities.subtitlesFilter) {
          await expect(render).resolves.toMatchObject({
            subtitle: { cueCount: 1 },
          });
        } else {
          await expect(render).rejects.toMatchObject({
            code: 'ASS_FILTER_UNAVAILABLE',
          });
        }
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('blocks damaged, missing-audio, silent, and black exports with stable findings', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-render-'));

    try {
      await withTaskWorkspace({ maxBytes: 8 * 1024 * 1024, rootDirectory }, async (workspace) => {
        const [damaged, missingAudio, silent, black] = await Promise.all([
          qualityCheckVideo({
            allowedRoot: fixturesDirectory,
            expectedDurationMs: 1_000,
            filePath: join(fixturesDirectory, 'damaged.mp4'),
            workspace,
          }),
          qualityCheckVideo({
            allowedRoot: fixturesDirectory,
            expectedDurationMs: 800,
            filePath: join(fixturesDirectory, 'no-audio.mp4'),
            workspace,
          }),
          qualityCheckVideo({
            allowedRoot: fixturesDirectory,
            expectedDurationMs: 1_000,
            filePath: join(fixturesDirectory, 'silent.mp4'),
            workspace,
          }),
          qualityCheckVideo({
            allowedRoot: fixturesDirectory,
            expectedDurationMs: 800,
            filePath: join(fixturesDirectory, 'black.mp4'),
            workspace,
          }),
        ]);
        const codes = (report: typeof damaged) => report.findings.map((finding) => finding.code);

        expect(codes(damaged)).toContain('DECODE_FAILED');
        expect(codes(missingAudio)).toContain('AUDIO_MISSING');
        expect(codes(silent)).toContain('EXCESSIVE_SILENCE');
        expect(codes(black)).toContain('EXCESSIVE_BLACK_FRAMES');
        for (const report of [damaged, missingAudio, silent, black]) {
          expect(report.passed).toBe(false);
          expect(report.downloadEligible).toBe(false);
        }
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });
});
