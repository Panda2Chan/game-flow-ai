import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';

import { MediaProcessError, runMediaProcess } from './process-runner';

export type MediaProbeErrorCode =
  | 'DURATION_LIMIT_EXCEEDED'
  | 'FILE_SIZE_LIMIT_EXCEEDED'
  | 'INVALID_CONTAINER'
  | 'INVALID_METADATA'
  | 'PATH_OUTSIDE_ALLOWED_ROOT'
  | 'PROBE_FAILED'
  | 'UNSUPPORTED_DIMENSIONS'
  | 'UNSUPPORTED_EXTENSION'
  | 'UNSUPPORTED_MIME_TYPE'
  | 'VIDEO_STREAM_MISSING';

export class MediaProbeError extends Error {
  readonly code: MediaProbeErrorCode;
  readonly recoverable = false;

  constructor(code: MediaProbeErrorCode, message: string) {
    super(message);
    this.name = 'MediaProbeError';
    this.code = code;
  }
}

export interface MediaProbeLimits {
  readonly maxBytes: number;
  readonly maxDurationMs: number;
  readonly maxHeight: number;
  readonly maxWidth: number;
}

export interface ProbeMediaInput {
  readonly allowedRoot: string;
  readonly ffprobeCommand?: string | undefined;
  readonly filePath: string;
  readonly limits: MediaProbeLimits;
  readonly mimeType: string;
  readonly originalFileName: string;
  readonly signal?: AbortSignal | undefined;
}

export interface ValidatedMediaMetadata {
  readonly audio: {
    readonly channels: number;
    readonly codec: string;
    readonly sampleRate: number;
  } | null;
  readonly checksum: string;
  readonly durationMs: number;
  readonly formatName: string;
  readonly sizeBytes: number;
  readonly tool: {
    readonly name: 'ffprobe';
    readonly version: string;
  };
  readonly video: {
    readonly averageFrameRate: number;
    readonly codec: string;
    readonly height: number;
    readonly nominalFrameRate: number;
    readonly pixelFormat: string;
    readonly variableFrameRate: boolean;
    readonly width: number;
  };
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requiredString(record: JsonRecord, key: string): string {
  const value = record[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new MediaProbeError('INVALID_METADATA', `FFprobe field ${key} is invalid.`);
  }
  return value;
}

function requiredPositiveNumber(record: JsonRecord, key: string): number {
  const value = record[key];
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new MediaProbeError('INVALID_METADATA', `FFprobe field ${key} is invalid.`);
  }
  return parsed;
}

function parseFrameRate(value: unknown): number {
  if (typeof value !== 'string') return 0;
  const [numeratorText, denominatorText] = value.split('/');
  const numerator = Number(numeratorText);
  const denominator = Number(denominatorText);
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator === 0) {
    return 0;
  }
  return numerator / denominator;
}

export async function sha256File(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}

async function assertIsoBmffContainer(filePath: string) {
  const handle = await open(filePath, 'r');
  try {
    const header = Buffer.alloc(12);
    const { bytesRead } = await handle.read(header, 0, header.byteLength, 0);
    if (bytesRead < 12 || header.subarray(4, 8).toString('ascii') !== 'ftyp') {
      throw new MediaProbeError('INVALID_CONTAINER', 'Media is not an ISO BMFF container.');
    }
  } finally {
    await handle.close();
  }
}

async function resolveAllowedMediaPath(allowedRoot: string, filePath: string) {
  const [rootPath, mediaPath] = await Promise.all([
    realpath(resolve(allowedRoot)),
    realpath(resolve(filePath)),
  ]);
  const relativePath = relative(rootPath, mediaPath);
  if (
    relativePath === '' ||
    isAbsolute(relativePath) ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`)
  ) {
    throw new MediaProbeError(
      'PATH_OUTSIDE_ALLOWED_ROOT',
      'Media path is outside the configured root.',
    );
  }
  return mediaPath;
}

function parseProbeDocument(document: unknown) {
  if (!isRecord(document) || !Array.isArray(document.streams) || !isRecord(document.format)) {
    throw new MediaProbeError('INVALID_METADATA', 'FFprobe output has an invalid shape.');
  }
  const streams = document.streams.filter(isRecord);
  const video = streams.find((stream) => stream.codec_type === 'video');
  const audio = streams.find((stream) => stream.codec_type === 'audio');
  if (video === undefined) {
    throw new MediaProbeError('VIDEO_STREAM_MISSING', 'Media does not contain a video stream.');
  }
  return { audio, format: document.format, video };
}

export function parseFfprobeVersion(output: string) {
  const match = /^ffprobe version ([^\s]+)/m.exec(output);
  if (match?.[1] === undefined) {
    throw new MediaProbeError('INVALID_METADATA', 'FFprobe version could not be parsed.');
  }
  return match[1];
}

function validateDisplayMetadata(input: ProbeMediaInput) {
  const extension = extname(input.originalFileName).toLowerCase();
  if (extension !== '.mp4' && extension !== '.mov') {
    throw new MediaProbeError('UNSUPPORTED_EXTENSION', 'Only MP4 and MOV files are supported.');
  }
  const mimeType = input.mimeType.split(';', 1)[0]?.trim().toLowerCase();
  if (mimeType !== 'video/mp4' && mimeType !== 'video/quicktime') {
    throw new MediaProbeError('UNSUPPORTED_MIME_TYPE', 'Media MIME type is not supported.');
  }
}

export async function probeAndValidateMedia(
  input: ProbeMediaInput,
): Promise<ValidatedMediaMetadata> {
  validateDisplayMetadata(input);
  const filePath = await resolveAllowedMediaPath(input.allowedRoot, input.filePath);
  const fileStat = await stat(filePath);
  if (!fileStat.isFile()) {
    throw new MediaProbeError('INVALID_CONTAINER', 'Media path is not a regular file.');
  }
  if (fileStat.size > input.limits.maxBytes) {
    throw new MediaProbeError(
      'FILE_SIZE_LIMIT_EXCEEDED',
      'Media exceeds the configured file size limit.',
    );
  }
  await assertIsoBmffContainer(filePath);

  const ffprobeCommand = input.ffprobeCommand ?? 'ffprobe';
  let probeOutput: string;
  let versionOutput: string;
  let checksum: string;
  try {
    const [probeResult, versionResult, fileChecksum] = await Promise.all([
      runMediaProcess(
        ffprobeCommand,
        ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', '--', filePath],
        { maxStdoutBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 15_000 },
      ),
      runMediaProcess(ffprobeCommand, ['-version'], {
        maxStdoutBytes: 64 * 1024,
        signal: input.signal,
        timeoutMs: 5_000,
      }),
      sha256File(filePath),
    ]);
    probeOutput = probeResult.stdout;
    versionOutput = versionResult.stdout;
    checksum = fileChecksum;
  } catch (error) {
    if (error instanceof MediaProcessError) {
      throw new MediaProbeError('PROBE_FAILED', 'FFprobe could not decode the media.');
    }
    throw error;
  }

  let parsedDocument: unknown;
  try {
    parsedDocument = JSON.parse(probeOutput) as unknown;
  } catch {
    throw new MediaProbeError('INVALID_METADATA', 'FFprobe returned invalid JSON.');
  }
  const { audio, format, video } = parseProbeDocument(parsedDocument);
  const durationMs = Math.round(requiredPositiveNumber(format, 'duration') * 1000);
  const width = requiredPositiveNumber(video, 'width');
  const height = requiredPositiveNumber(video, 'height');
  if (durationMs > input.limits.maxDurationMs) {
    throw new MediaProbeError(
      'DURATION_LIMIT_EXCEEDED',
      'Media exceeds the configured duration limit.',
    );
  }
  if (width > input.limits.maxWidth || height > input.limits.maxHeight) {
    throw new MediaProbeError(
      'UNSUPPORTED_DIMENSIONS',
      'Media exceeds the configured dimension limit.',
    );
  }
  const nominalFrameRate = parseFrameRate(video.r_frame_rate);
  const averageFrameRate = parseFrameRate(video.avg_frame_rate);
  if (nominalFrameRate <= 0 || averageFrameRate <= 0) {
    throw new MediaProbeError('INVALID_METADATA', 'Video frame rate is invalid.');
  }

  return {
    audio:
      audio === undefined
        ? null
        : {
            channels: requiredPositiveNumber(audio, 'channels'),
            codec: requiredString(audio, 'codec_name'),
            sampleRate: requiredPositiveNumber(audio, 'sample_rate'),
          },
    checksum,
    durationMs,
    formatName: requiredString(format, 'format_name'),
    sizeBytes: fileStat.size,
    tool: {
      name: 'ffprobe',
      version: parseFfprobeVersion(versionOutput),
    },
    video: {
      averageFrameRate,
      codec: requiredString(video, 'codec_name'),
      height,
      nominalFrameRate,
      pixelFormat: requiredString(video, 'pix_fmt'),
      variableFrameRate: Math.abs(nominalFrameRate - averageFrameRate) > 0.001,
      width,
    },
  };
}
