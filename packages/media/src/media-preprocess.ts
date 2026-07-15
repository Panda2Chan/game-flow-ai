import { createHash, randomUUID } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import {
  parseFfprobeVersion,
  probeAndValidateMedia,
  sha256File,
  type ValidatedMediaMetadata,
} from './media-probe';
import type { TaskWorkspace } from './task-workspace';

export interface AnalysisProxyArtifact {
  readonly checksum: string;
  readonly filePath: string;
  readonly inputHash: string;
  readonly kind: 'ANALYSIS_PROXY';
  readonly metadata: ValidatedMediaMetadata;
  readonly parameters: {
    readonly maxDimension: number;
    readonly maxFrameRate: number;
    readonly targetHeight: number;
    readonly targetWidth: number;
  };
  readonly renderEligible: true;
  readonly sourceChecksum: string;
  readonly sourceRole: 'SOURCE_VIDEO';
  readonly toolVersions: {
    readonly ffmpeg: string;
    readonly ffprobe: string;
  };
}

export interface CreateAnalysisProxyInput {
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly maxDimension: number;
  readonly maxFrameRate: number;
  readonly reuse?: (inputHash: string) => Promise<AnalysisProxyArtifact | undefined>;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly workspace: TaskWorkspace;
}

export interface AnalysisAudioArtifact {
  readonly audio: {
    readonly channels: number;
    readonly codec: string;
    readonly sampleRate: number;
  };
  readonly checksum: string;
  readonly durationMs: number;
  readonly filePath: string;
  readonly inputHash: string;
  readonly kind: 'ANALYSIS_AUDIO';
  readonly renderEligible: true;
  readonly sourceChecksum: string;
  readonly sourceRole: 'SOURCE_VIDEO';
  readonly toolVersions: {
    readonly ffmpeg: string;
    readonly ffprobe: string;
  };
}

export type AnalysisAudioResult =
  | {
      readonly artifact: AnalysisAudioArtifact;
      readonly inputHash: string;
      readonly status: 'CREATED';
    }
  | {
      readonly artifact: null;
      readonly inputHash: string;
      readonly status: 'SKIPPED_NO_AUDIO';
    };

export interface ExtractAnalysisAudioInput {
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly reuse?: (inputHash: string) => Promise<AnalysisAudioArtifact | undefined>;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly workspace: TaskWorkspace;
}

export interface SceneDetectionResult {
  readonly inputHash: string;
  readonly sourceChecksum: string;
  readonly timestampsMs: readonly number[];
  readonly toolVersion: string;
}

export interface DetectSceneTimestampsInput {
  readonly ffmpegCommand?: string;
  readonly maxScenes: number;
  readonly sceneThreshold: number;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly workspace: TaskWorkspace;
}

export type FrameSamplingReason = 'OPENING' | 'PERIODIC' | 'SCENE' | 'UNIFORM';

export interface AnalysisFrameArtifact {
  readonly checksum: string;
  readonly filePath: string;
  readonly fileSizeBytes: number;
  readonly inputHash: string;
  readonly kind: 'ANALYSIS_FRAME';
  readonly renderEligible: boolean;
  readonly samplingReason: FrameSamplingReason;
  readonly sourceChecksum: string;
  readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
  readonly sourceTimestampMs: number;
  readonly toolVersion: string;
}

export interface ExtractAnalysisFramesInput {
  readonly ffmpegCommand?: string;
  readonly samples: ReadonlyArray<{
    readonly reason: FrameSamplingReason;
    readonly timestampMs: number;
  }>;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
  readonly workspace: TaskWorkspace;
}

export interface AnalyzeAudioRhythmInput {
  readonly ffmpegCommand?: string;
  readonly minSilenceMs?: number;
  readonly noiseDb?: number;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
  readonly workspace: TaskWorkspace;
}

export type AudioRhythmAnalysis =
  | {
      readonly activeRatio: number;
      readonly available: true;
      readonly inputHash: string;
      readonly pauseIntervals: ReadonlyArray<{
        readonly endMs: number;
        readonly startMs: number;
      }>;
      readonly renderEligible: boolean;
      readonly sourceChecksum: string;
      readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
      readonly toolVersion: string;
    }
  | {
      readonly activeRatio: null;
      readonly available: false;
      readonly inputHash: string;
      readonly pauseIntervals: readonly [];
      readonly reason: 'NO_AUDIO';
      readonly renderEligible: boolean;
      readonly sourceChecksum: string;
      readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
    };

export class MediaLineageError extends Error {
  readonly code: 'ARTIFACT_NOT_RENDER_ELIGIBLE' | 'REFERENCE_ASSET_FORBIDDEN';

  constructor(code: MediaLineageError['code'], message: string) {
    super(message);
    this.name = 'MediaLineageError';
    this.code = code;
  }
}

export function assertRenderEligibleArtifacts(
  artifacts: ReadonlyArray<{
    readonly renderEligible: boolean;
    readonly sourceRole: 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
  }>,
) {
  for (const artifact of artifacts) {
    if (artifact.sourceRole === 'REFERENCE_VIDEO') {
      throw new MediaLineageError(
        'REFERENCE_ASSET_FORBIDDEN',
        'Reference-derived media cannot enter render inputs.',
      );
    }
    if (!artifact.renderEligible) {
      throw new MediaLineageError(
        'ARTIFACT_NOT_RENDER_ELIGIBLE',
        'Media artifact is not eligible for rendering.',
      );
    }
  }
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value);
}

export function buildMediaOperationHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function parseFfmpegVersion(output: string) {
  const match = /^ffmpeg version ([^\s]+)/m.exec(output);
  if (match?.[1] === undefined) {
    throw new Error('FFmpeg version could not be parsed.');
  }
  return match[1];
}

function evenDimension(value: number) {
  return Math.max(2, Math.round(value / 2) * 2);
}

function fitWithinDimension(width: number, height: number, maxDimension: number) {
  const scale = Math.min(1, maxDimension / Math.max(width, height));
  return {
    targetHeight: evenDimension(height * scale),
    targetWidth: evenDimension(width * scale),
  };
}

export async function createAnalysisProxy(
  input: CreateAnalysisProxyInput,
): Promise<AnalysisProxyArtifact> {
  if (!Number.isSafeInteger(input.maxDimension) || input.maxDimension < 2) {
    throw new RangeError('maxDimension must be an integer of at least 2.');
  }
  if (!Number.isFinite(input.maxFrameRate) || input.maxFrameRate <= 0) {
    throw new RangeError('maxFrameRate must be positive.');
  }
  const { targetHeight, targetWidth } = fitWithinDimension(
    input.source.video.width,
    input.source.video.height,
    input.maxDimension,
  );
  const parameters = {
    maxDimension: input.maxDimension,
    maxFrameRate: input.maxFrameRate,
    targetHeight,
    targetWidth,
  };
  const inputHash = buildMediaOperationHash({
    operation: 'analysis-proxy',
    parameters,
    sourceChecksum: input.source.checksum,
    version: 1,
  });
  const reusable = await input.reuse?.(inputHash);
  if (reusable !== undefined) return reusable;

  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const outputPath = input.workspace.allocateFilePath('.mp4');
  const [versionResult] = await Promise.all([
    input.workspace.runProcess(ffmpegCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
    input.workspace.runProcess(
      ffmpegCommand,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-n',
        '-i',
        input.sourcePath,
        '-map',
        '0:v:0',
        '-vf',
        `scale=${targetWidth}:${targetHeight},fps=${input.maxFrameRate}`,
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '32',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '--',
        outputPath,
      ],
      { signal: input.signal, timeoutMs: 30_000 },
    ),
  ]);
  const metadata = await probeAndValidateMedia({
    allowedRoot: input.workspace.directory,
    ffprobeCommand: input.ffprobeCommand,
    filePath: outputPath,
    limits: {
      maxBytes: 512 * 1024 * 1024,
      maxDurationMs: input.source.durationMs + 1_000,
      maxHeight: targetHeight,
      maxWidth: targetWidth,
    },
    mimeType: 'video/mp4',
    originalFileName: 'analysis-proxy.mp4',
    signal: input.signal,
  });

  return {
    checksum: metadata.checksum,
    filePath: outputPath,
    inputHash,
    kind: 'ANALYSIS_PROXY',
    metadata,
    parameters,
    renderEligible: true,
    sourceChecksum: input.source.checksum,
    sourceRole: 'SOURCE_VIDEO',
    toolVersions: {
      ffmpeg: parseFfmpegVersion(versionResult.stdout),
      ffprobe: metadata.tool.version,
    },
  };
}

function parseAudioProbe(output: string) {
  const document = JSON.parse(output) as {
    readonly format?: { readonly duration?: string };
    readonly streams?: ReadonlyArray<{
      readonly channels?: number;
      readonly codec_name?: string;
      readonly codec_type?: string;
      readonly sample_rate?: string;
    }>;
  };
  const audio = document.streams?.find((stream) => stream.codec_type === 'audio');
  const durationSeconds = Number(document.format?.duration);
  const channels = Number(audio?.channels);
  const sampleRate = Number(audio?.sample_rate);
  if (
    audio?.codec_name === undefined ||
    !Number.isFinite(durationSeconds) ||
    durationSeconds <= 0 ||
    !Number.isFinite(channels) ||
    channels <= 0 ||
    !Number.isFinite(sampleRate) ||
    sampleRate <= 0
  ) {
    throw new Error('Extracted audio metadata is invalid.');
  }
  return {
    audio: { channels, codec: audio.codec_name, sampleRate },
    durationMs: Math.round(durationSeconds * 1000),
  };
}

export async function extractAnalysisAudio(
  input: ExtractAnalysisAudioInput,
): Promise<AnalysisAudioResult> {
  const inputHash = buildMediaOperationHash({
    operation: 'analysis-audio',
    parameters: { channels: 1, codec: 'pcm_s16le', sampleRate: 16_000 },
    sourceChecksum: input.source.checksum,
    version: 1,
  });
  if (input.source.audio === null) {
    return { artifact: null, inputHash, status: 'SKIPPED_NO_AUDIO' };
  }
  const reusable = await input.reuse?.(inputHash);
  if (reusable !== undefined) {
    return { artifact: reusable, inputHash, status: 'CREATED' };
  }

  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const ffprobeCommand = input.ffprobeCommand ?? 'ffprobe';
  const outputPath = input.workspace.allocateFilePath('.wav');
  const [versionResult] = await Promise.all([
    input.workspace.runProcess(ffmpegCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
    input.workspace.runProcess(
      ffmpegCommand,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-n',
        '-i',
        input.sourcePath,
        '-map',
        '0:a:0',
        '-vn',
        '-ac',
        '1',
        '-ar',
        '16000',
        '-c:a',
        'pcm_s16le',
        '-f',
        'wav',
        '--',
        outputPath,
      ],
      { signal: input.signal, timeoutMs: 30_000 },
    ),
  ]);
  const [probeResult, probeVersionResult] = await Promise.all([
    input.workspace.runProcess(
      ffprobeCommand,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration:stream=codec_name,codec_type,sample_rate,channels',
        '-of',
        'json',
        '--',
        outputPath,
      ],
      { maxStdoutBytes: 256 * 1024, signal: input.signal, timeoutMs: 10_000 },
    ),
    input.workspace.runProcess(ffprobeCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
  ]);
  const metadata = parseAudioProbe(probeResult.stdout);
  const artifact: AnalysisAudioArtifact = {
    audio: metadata.audio,
    checksum: await sha256File(outputPath),
    durationMs: metadata.durationMs,
    filePath: outputPath,
    inputHash,
    kind: 'ANALYSIS_AUDIO',
    renderEligible: true,
    sourceChecksum: input.source.checksum,
    sourceRole: 'SOURCE_VIDEO',
    toolVersions: {
      ffmpeg: parseFfmpegVersion(versionResult.stdout),
      ffprobe: parseFfprobeVersion(probeVersionResult.stdout),
    },
  };
  return { artifact, inputHash, status: 'CREATED' };
}

function selectEvenly(values: readonly number[], limit: number) {
  if (values.length <= limit) return [...values];
  if (limit === 1) return [values[0] as number];
  return Array.from({ length: limit }, (_, index) => {
    const sourceIndex = Math.round((index * (values.length - 1)) / (limit - 1));
    return values[sourceIndex] as number;
  });
}

export async function detectSceneTimestamps(
  input: DetectSceneTimestampsInput,
): Promise<SceneDetectionResult> {
  if (!Number.isSafeInteger(input.maxScenes) || input.maxScenes <= 0) {
    throw new RangeError('maxScenes must be a positive integer.');
  }
  if (
    !Number.isFinite(input.sceneThreshold) ||
    input.sceneThreshold <= 0 ||
    input.sceneThreshold >= 1
  ) {
    throw new RangeError('sceneThreshold must be between 0 and 1.');
  }
  const inputHash = buildMediaOperationHash({
    operation: 'scene-detection',
    parameters: {
      maxScenes: input.maxScenes,
      sceneThreshold: input.sceneThreshold,
    },
    sourceChecksum: input.source.checksum,
    version: 1,
  });
  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const [versionResult, detectionResult] = await Promise.all([
    input.workspace.runProcess(ffmpegCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
    input.workspace.runProcess(
      ffmpegCommand,
      [
        '-hide_banner',
        '-nostdin',
        '-i',
        input.sourcePath,
        '-vf',
        `select='gt(scene,${input.sceneThreshold})',showinfo`,
        '-an',
        '-f',
        'null',
        '-',
      ],
      { maxStderrBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 30_000 },
    ),
  ]);
  const timestamps = new Set<number>();
  const pattern = /pts_time:([0-9]+(?:\.[0-9]+)?)/g;
  for (const match of detectionResult.stderr.matchAll(pattern)) {
    const timestampMs = Math.round(Number(match[1]) * 1000);
    if (timestampMs >= 0 && timestampMs < input.source.durationMs) {
      timestamps.add(timestampMs);
    }
  }

  return {
    inputHash,
    sourceChecksum: input.source.checksum,
    timestampsMs: selectEvenly(
      [...timestamps].sort((left, right) => left - right),
      input.maxScenes,
    ),
    toolVersion: parseFfmpegVersion(versionResult.stdout),
  };
}

export async function extractAnalysisFrames(
  input: ExtractAnalysisFramesInput,
): Promise<readonly AnalysisFrameArtifact[]> {
  if (input.samples.length > 64) {
    throw new RangeError('A frame extraction call cannot exceed 64 samples.');
  }
  for (const sample of input.samples) {
    if (
      !Number.isSafeInteger(sample.timestampMs) ||
      sample.timestampMs < 0 ||
      sample.timestampMs >= input.source.durationMs
    ) {
      throw new RangeError('Frame timestamp is outside the source duration.');
    }
  }
  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const scopePrefix = input.sourceRole === 'REFERENCE_VIDEO' ? 'reference' : 'source';
  const outputDirectory = join(input.workspace.directory, `${scopePrefix}-derived-${randomUUID()}`);
  await mkdir(outputDirectory, { recursive: false });
  const versionResult = await input.workspace.runProcess(ffmpegCommand, ['-version'], {
    maxStdoutBytes: 64 * 1024,
    signal: input.signal,
    timeoutMs: 5_000,
  });
  const toolVersion = parseFfmpegVersion(versionResult.stdout);
  const artifacts: AnalysisFrameArtifact[] = [];

  for (const sample of input.samples) {
    const outputPath = join(outputDirectory, `${randomUUID()}.png`);
    await input.workspace.runProcess(
      ffmpegCommand,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-n',
        '-ss',
        (sample.timestampMs / 1000).toFixed(3),
        '-i',
        input.sourcePath,
        '-map',
        '0:v:0',
        '-frames:v',
        '1',
        '-c:v',
        'png',
        '-f',
        'image2',
        '-update',
        '1',
        '--',
        outputPath,
      ],
      { signal: input.signal, timeoutMs: 30_000 },
    );
    const inputHash = buildMediaOperationHash({
      operation: 'analysis-frame',
      parameters: {
        reason: sample.reason,
        sourceRole: input.sourceRole,
        timestampMs: sample.timestampMs,
      },
      sourceChecksum: input.source.checksum,
      version: 1,
    });
    artifacts.push({
      checksum: await sha256File(outputPath),
      filePath: outputPath,
      fileSizeBytes: (await stat(outputPath)).size,
      inputHash,
      kind: 'ANALYSIS_FRAME',
      renderEligible: input.sourceRole === 'SOURCE_VIDEO',
      samplingReason: sample.reason,
      sourceChecksum: input.source.checksum,
      sourceRole: input.sourceRole,
      sourceTimestampMs: sample.timestampMs,
      toolVersion,
    });
  }

  return artifacts;
}

export async function analyzeAudioRhythm(
  input: AnalyzeAudioRhythmInput,
): Promise<AudioRhythmAnalysis> {
  const noiseDb = input.noiseDb ?? -45;
  const minSilenceMs = input.minSilenceMs ?? 50;
  if (!Number.isFinite(noiseDb) || noiseDb >= 0) {
    throw new RangeError('noiseDb must be a finite negative number.');
  }
  if (!Number.isSafeInteger(minSilenceMs) || minSilenceMs <= 0) {
    throw new RangeError('minSilenceMs must be a positive integer.');
  }
  const inputHash = buildMediaOperationHash({
    operation: 'audio-rhythm',
    parameters: { minSilenceMs, noiseDb },
    sourceChecksum: input.source.checksum,
    sourceRole: input.sourceRole,
    version: 1,
  });
  const lineage = {
    inputHash,
    renderEligible: input.sourceRole === 'SOURCE_VIDEO',
    sourceChecksum: input.source.checksum,
    sourceRole: input.sourceRole,
  } as const;
  if (input.source.audio === null) {
    return {
      ...lineage,
      activeRatio: null,
      available: false,
      pauseIntervals: [],
      reason: 'NO_AUDIO',
    };
  }

  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const [versionResult, detectionResult] = await Promise.all([
    input.workspace.runProcess(ffmpegCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
    input.workspace.runProcess(
      ffmpegCommand,
      [
        '-hide_banner',
        '-nostdin',
        '-i',
        input.sourcePath,
        '-map',
        '0:a:0',
        '-af',
        `silencedetect=noise=${noiseDb}dB:d=${(minSilenceMs / 1000).toFixed(3)}`,
        '-f',
        'null',
        '-',
      ],
      { maxStderrBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 30_000 },
    ),
  ]);
  const pauseIntervals: Array<{ endMs: number; startMs: number }> = [];
  let openStartMs: number | undefined;
  const eventPattern = /silence_(start|end):\s*([0-9]+(?:\.[0-9]+)?)/g;
  for (const match of detectionResult.stderr.matchAll(eventPattern)) {
    const event = match[1];
    const timestampMs = Math.min(
      input.source.durationMs,
      Math.max(0, Math.round(Number(match[2]) * 1000)),
    );
    if (event === 'start') {
      openStartMs = timestampMs;
    } else if (openStartMs !== undefined && timestampMs > openStartMs) {
      pauseIntervals.push({ endMs: timestampMs, startMs: openStartMs });
      openStartMs = undefined;
    }
  }
  if (openStartMs !== undefined && openStartMs < input.source.durationMs) {
    pauseIntervals.push({ endMs: input.source.durationMs, startMs: openStartMs });
  }
  const pausedMs = pauseIntervals.reduce(
    (total, interval) => total + interval.endMs - interval.startMs,
    0,
  );

  return {
    ...lineage,
    activeRatio: Math.max(0, 1 - pausedMs / input.source.durationMs),
    available: true,
    pauseIntervals,
    toolVersion: parseFfmpegVersion(versionResult.stdout),
  };
}
