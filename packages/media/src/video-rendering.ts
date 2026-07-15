import { open, readFile } from 'node:fs/promises';
import { basename } from 'node:path';

import { buildMediaOperationHash, parseFfmpegVersion } from './media-preprocess';
import { probeAndValidateMedia, sha256File, type ValidatedMediaMetadata } from './media-probe';
import type { TaskWorkspace } from './task-workspace';
import { planClipWindow, type ClipWindow } from './timecode';

export interface ClipArtifact {
  readonly actualDurationMs: number;
  readonly checksum: string;
  readonly filePath: string;
  readonly inputHash: string;
  readonly kind: 'CLIP';
  readonly metadata: ValidatedMediaMetadata;
  readonly sourceChecksum: string;
  readonly sourceRole: 'SOURCE_VIDEO';
  readonly sourceTimeMap: {
    readonly outputEndMs: number;
    readonly outputStartMs: 0;
    readonly sourceEndMs: number;
    readonly sourceStartMs: number;
  };
  readonly toolVersions: {
    readonly ffmpeg: string;
    readonly ffprobe: string;
  };
  readonly window: ClipWindow;
}

export interface CutVideoClipInput {
  readonly centerMs: number;
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly reuse?: (inputHash: string) => Promise<ClipArtifact | undefined>;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly targetDurationMs: number;
  readonly workspace: TaskWorkspace;
}

export async function cutVideoClip(input: CutVideoClipInput): Promise<ClipArtifact> {
  const window = planClipWindow({
    centerMs: input.centerMs,
    sourceDurationMs: input.source.durationMs,
    targetDurationMs: input.targetDurationMs,
  });
  const parameters = {
    audioBitrate: '96k',
    crf: 23,
    pixelFormat: 'yuv420p',
    preset: 'ultrafast',
    window,
  } as const;
  const inputHash = buildMediaOperationHash({
    operation: 'cut-video-clip',
    parameters,
    sourceChecksum: input.source.checksum,
    version: 1,
  });
  const reusable = await input.reuse?.(inputHash);
  if (reusable !== undefined) return reusable;

  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const outputPath = input.workspace.allocateFilePath('.mp4');
  const durationMs = window.endMs - window.startMs;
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
        '-ss',
        (window.startMs / 1000).toFixed(3),
        '-t',
        (durationMs / 1000).toFixed(3),
        '-i',
        input.sourcePath,
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        parameters.preset,
        '-crf',
        String(parameters.crf),
        '-pix_fmt',
        parameters.pixelFormat,
        '-c:a',
        'aac',
        '-b:a',
        parameters.audioBitrate,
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
      maxDurationMs: durationMs + 200,
      maxHeight: input.source.video.height,
      maxWidth: input.source.video.width,
    },
    mimeType: 'video/mp4',
    originalFileName: 'clip.mp4',
    signal: input.signal,
  });

  return {
    actualDurationMs: metadata.durationMs,
    checksum: metadata.checksum,
    filePath: outputPath,
    inputHash,
    kind: 'CLIP',
    metadata,
    sourceChecksum: input.source.checksum,
    sourceRole: 'SOURCE_VIDEO',
    sourceTimeMap: {
      outputEndMs: metadata.durationMs,
      outputStartMs: 0,
      sourceEndMs: window.endMs,
      sourceStartMs: window.startMs,
    },
    toolVersions: {
      ffmpeg: parseFfmpegVersion(versionResult.stdout),
      ffprobe: metadata.tool.version,
    },
    window,
  };
}

export interface VerticalCanvasArtifact {
  readonly canvas: {
    readonly contentRect: {
      readonly height: number;
      readonly width: number;
      readonly x: number;
      readonly y: number;
    };
    readonly height: 1920;
    readonly strategy: 'BLURRED_BACKGROUND_FIT' | 'SAFE_FILL';
    readonly width: 1080;
  };
  readonly checksum: string;
  readonly filePath: string;
  readonly inputHash: string;
  readonly kind: 'VERTICAL_VIDEO';
  readonly metadata: ValidatedMediaMetadata;
  readonly sourceChecksum: string;
  readonly sourceRole: 'SOURCE_VIDEO';
  readonly toolVersions: {
    readonly ffmpeg: string;
    readonly ffprobe: string;
  };
}

export interface AdaptVideoToVerticalCanvasInput {
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly workspace: TaskWorkspace;
}

function evenDimension(value: number) {
  return Math.max(2, Math.round(value / 2) * 2);
}

export function buildVerticalCanvasPlan(source: ValidatedMediaMetadata['video']) {
  if (source.width >= source.height) {
    const contentWidth = 1080;
    const contentHeight = evenDimension((contentWidth * source.height) / source.width);
    const y = Math.round((1920 - contentHeight) / 2);
    return {
      contentRect: { height: contentHeight, width: contentWidth, x: 0, y },
      filterComplex:
        `[0:v]split=2[background][foreground];` +
        `[background]scale=1080:1920:force_original_aspect_ratio=increase,` +
        `crop=1080:1920,boxblur=10:2[blurred];` +
        `[foreground]scale=${contentWidth}:${contentHeight}[fitted];` +
        `[blurred][fitted]overlay=0:${y}:format=auto[video]`,
      height: 1920 as const,
      strategy: 'BLURRED_BACKGROUND_FIT' as const,
      width: 1080 as const,
    };
  }

  const scale = Math.max(1080 / source.width, 1920 / source.height);
  const scaledWidth = evenDimension(source.width * scale);
  const scaledHeight = evenDimension(source.height * scale);
  const cropX = Math.max(0, Math.round((scaledWidth - 1080) / 2));
  const cropY = Math.max(0, Math.round((scaledHeight - 1920) / 2));
  return {
    contentRect: { height: 1920, width: 1080, x: 0, y: 0 },
    filterComplex:
      `[0:v]scale=${scaledWidth}:${scaledHeight},` + `crop=1080:1920:${cropX}:${cropY}[video]`,
    height: 1920 as const,
    strategy: 'SAFE_FILL' as const,
    width: 1080 as const,
  };
}

export async function adaptVideoToVerticalCanvas(
  input: AdaptVideoToVerticalCanvasInput,
): Promise<VerticalCanvasArtifact> {
  const canvas = buildVerticalCanvasPlan(input.source.video);
  const encoding = {
    audioBitrate: '128k',
    crf: 24,
    pixelFormat: 'yuv420p',
    preset: 'ultrafast',
  } as const;
  const inputHash = buildMediaOperationHash({
    canvas,
    encoding,
    operation: 'adapt-vertical-canvas',
    sourceChecksum: input.source.checksum,
    version: 1,
  });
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
        '-filter_complex',
        canvas.filterComplex,
        '-map',
        '[video]',
        '-map',
        '0:a:0?',
        '-c:v',
        'libx264',
        '-preset',
        encoding.preset,
        '-crf',
        String(encoding.crf),
        '-pix_fmt',
        encoding.pixelFormat,
        '-c:a',
        'aac',
        '-b:a',
        encoding.audioBitrate,
        '-movflags',
        '+faststart',
        '--',
        outputPath,
      ],
      { signal: input.signal, timeoutMs: 60_000 },
    ),
  ]);
  const metadata = await probeAndValidateMedia({
    allowedRoot: input.workspace.directory,
    ffprobeCommand: input.ffprobeCommand,
    filePath: outputPath,
    limits: {
      maxBytes: 512 * 1024 * 1024,
      maxDurationMs: input.source.durationMs + 200,
      maxHeight: 1920,
      maxWidth: 1080,
    },
    mimeType: 'video/mp4',
    originalFileName: 'vertical-video.mp4',
    signal: input.signal,
  });

  return {
    canvas: {
      contentRect: canvas.contentRect,
      height: canvas.height,
      strategy: canvas.strategy,
      width: canvas.width,
    },
    checksum: metadata.checksum,
    filePath: outputPath,
    inputHash,
    kind: 'VERTICAL_VIDEO',
    metadata,
    sourceChecksum: input.source.checksum,
    sourceRole: 'SOURCE_VIDEO',
    toolVersions: {
      ffmpeg: parseFfmpegVersion(versionResult.stdout),
      ffprobe: metadata.tool.version,
    },
  };
}

export async function sampleVideoPixel(input: {
  readonly ffmpegCommand?: string;
  readonly signal?: AbortSignal;
  readonly sourcePath: string;
  readonly timestampMs: number;
  readonly workspace: TaskWorkspace;
  readonly x: number;
  readonly y: number;
}) {
  for (const [name, value] of [
    ['timestampMs', input.timestampMs],
    ['x', input.x],
    ['y', input.y],
  ] as const) {
    if (!Number.isSafeInteger(value) || value < 0) {
      throw new RangeError(`${name} must be a non-negative integer.`);
    }
  }
  const outputPath = input.workspace.allocateFilePath('.rgb');
  await input.workspace.runProcess(
    input.ffmpegCommand ?? 'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-n',
      '-ss',
      (input.timestampMs / 1000).toFixed(3),
      '-i',
      input.sourcePath,
      '-vf',
      `crop=2:2:${Math.max(0, input.x - 1)}:${Math.max(0, input.y - 1)},scale=1:1`,
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgb24',
      '-f',
      'rawvideo',
      '--',
      outputPath,
    ],
    { signal: input.signal, timeoutMs: 30_000 },
  );
  const pixel = await readFile(outputPath);
  if (pixel.byteLength < 3) throw new Error('Pixel sample is empty.');
  return { blue: pixel[2], green: pixel[1], red: pixel[0] };
}

export const FINAL_RENDER_PRESET = {
  audioBitrate: '192k',
  audioChannels: 2,
  audioCodec: 'aac',
  audioSampleRate: 48_000,
  crf: 20,
  frameRate: 30,
  height: 1920,
  level: '4.1',
  pixelFormat: 'yuv420p',
  preset: 'veryfast',
  profile: 'high',
  videoCodec: 'libx264',
  width: 1080,
} as const;

export type SubtitleValidationErrorCode =
  'SUBTITLE_INVALID' | 'SUBTITLE_OUT_OF_RANGE' | 'SUBTITLE_UNSAFE';

export class SubtitleValidationError extends Error {
  readonly code: SubtitleValidationErrorCode;

  constructor(code: SubtitleValidationErrorCode, message: string) {
    super(message);
    this.name = 'SubtitleValidationError';
    this.code = code;
  }
}

function parseAssTimestampMs(value: string) {
  const match = /^(\d+):(\d{2}):(\d{2})\.(\d{2})$/.exec(value.trim());
  if (match === null) {
    throw new SubtitleValidationError('SUBTITLE_INVALID', 'ASS timestamp is invalid.');
  }
  return (
    Number(match[1]) * 3_600_000 +
    Number(match[2]) * 60_000 +
    Number(match[3]) * 1_000 +
    Number(match[4]) * 10
  );
}

function splitAssFields(value: string, fieldCount: number) {
  const fields: string[] = [];
  let remaining = value;
  for (let index = 1; index < fieldCount; index += 1) {
    const separator = remaining.indexOf(',');
    if (separator < 0) break;
    fields.push(remaining.slice(0, separator).trim());
    remaining = remaining.slice(separator + 1);
  }
  fields.push(remaining.trim());
  return fields;
}

export async function validateAssSubtitleFile(input: {
  readonly durationMs: number;
  readonly filePath: string;
  readonly safeArea: {
    readonly maxCharsPerLine: number;
    readonly maxLines: number;
    readonly minimumBottomMarginPx: number;
  };
}) {
  const content = await readFile(input.filePath, 'utf8');
  let section = '';
  let playWidth = 0;
  let playHeight = 0;
  let styleFields: string[] = [];
  let eventFields: string[] = [];
  const styles = new Map<string, { alignment: number; marginV: number }>();
  const cues: Array<{
    endMs: number;
    lineCount: number;
    startMs: number;
    style: string;
  }> = [];

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('[') && line.endsWith(']')) {
      section = line.toLowerCase();
      continue;
    }
    if (section === '[script info]') {
      if (line.startsWith('PlayResX:')) playWidth = Number(line.slice('PlayResX:'.length));
      if (line.startsWith('PlayResY:')) playHeight = Number(line.slice('PlayResY:'.length));
    } else if (section === '[v4+ styles]') {
      if (line.startsWith('Format:')) {
        styleFields = line
          .slice('Format:'.length)
          .split(',')
          .map((field) => field.trim());
      } else if (line.startsWith('Style:') && styleFields.length > 0) {
        const values = splitAssFields(line.slice('Style:'.length), styleFields.length);
        const style = Object.fromEntries(
          styleFields.map((field, index) => [field, values[index] ?? '']),
        );
        styles.set(style.Name ?? '', {
          alignment: Number(style.Alignment),
          marginV: Number(style.MarginV),
        });
      }
    } else if (section === '[events]') {
      if (line.startsWith('Format:')) {
        eventFields = line
          .slice('Format:'.length)
          .split(',')
          .map((field) => field.trim());
      } else if (line.startsWith('Dialogue:') && eventFields.length > 0) {
        const values = splitAssFields(line.slice('Dialogue:'.length), eventFields.length);
        const dialogue = Object.fromEntries(
          eventFields.map((field, index) => [field, values[index] ?? '']),
        );
        const startMs = parseAssTimestampMs(dialogue.Start ?? '');
        const endMs = parseAssTimestampMs(dialogue.End ?? '');
        if (startMs < 0 || endMs <= startMs || endMs > input.durationMs) {
          throw new SubtitleValidationError(
            'SUBTITLE_OUT_OF_RANGE',
            'ASS cue is outside the video duration.',
          );
        }
        const styleName = dialogue.Style ?? '';
        const style = styles.get(styleName);
        if (style === undefined) {
          throw new SubtitleValidationError('SUBTITLE_INVALID', 'ASS cue style is missing.');
        }
        const dialogueMarginV = Number(dialogue.MarginV);
        const marginV = dialogueMarginV > 0 ? dialogueMarginV : style.marginV;
        if (
          ![1, 2, 3].includes(style.alignment) ||
          marginV < input.safeArea.minimumBottomMarginPx
        ) {
          throw new SubtitleValidationError(
            'SUBTITLE_UNSAFE',
            'ASS cue is outside the configured subtitle safe area.',
          );
        }
        const textLines = (dialogue.Text ?? '').replace(/\{[^}]*\}/g, '').split(/\\N/i);
        if (
          textLines.length > input.safeArea.maxLines ||
          textLines.some((textLine) => [...textLine].length > input.safeArea.maxCharsPerLine)
        ) {
          throw new SubtitleValidationError(
            'SUBTITLE_UNSAFE',
            'ASS cue text exceeds the configured line limits.',
          );
        }
        cues.push({ endMs, lineCount: textLines.length, startMs, style: styleName });
      }
    }
  }

  if (playWidth !== 1080 || playHeight !== 1920 || cues.length === 0) {
    throw new SubtitleValidationError(
      'SUBTITLE_INVALID',
      'ASS must target 1080x1920 and contain at least one cue.',
    );
  }
  return {
    cueCount: cues.length,
    cues,
    playResolution: { height: playHeight, width: playWidth },
  };
}

function escapeFfmpegFilterPath(filePath: string) {
  return filePath
    .replaceAll('\\', '\\\\')
    .replaceAll(':', '\\:')
    .replaceAll("'", "\\'")
    .replaceAll(',', '\\,')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]');
}

export function buildFinalRenderCommand(input: {
  readonly assPath?: string;
  readonly durationMs: number;
  readonly outputPath: string;
  readonly sourceHasAudio: boolean;
  readonly sourcePath: string;
  readonly subtitleFilterName?: 'ass' | 'subtitles';
  readonly voicePath: string;
}) {
  if (!Number.isSafeInteger(input.durationMs) || input.durationMs <= 0) {
    throw new RangeError('durationMs must be a positive integer.');
  }
  const durationSeconds = (input.durationMs / 1000).toFixed(3);
  const videoFilter =
    input.assPath === undefined
      ? '[0:v]null[video]'
      : `[0:v]${input.subtitleFilterName ?? 'ass'}='${escapeFfmpegFilterPath(input.assPath)}'[video]`;
  const normalizedVoice =
    `[1:a]aresample=48000,volume=1,` + `apad,atrim=0:${durationSeconds}[voice]`;
  const audioFilter = input.sourceHasAudio
    ? `[0:a]aresample=48000,highpass=f=80,lowpass=f=12000,volume=0.25[original];` +
      `${normalizedVoice};` +
      `[original][voice]amix=inputs=2:duration=longest:dropout_transition=0,` +
      `loudnorm=I=-16:TP=-1.5:LRA=11,atrim=0:${durationSeconds}[audio]`
    : `${normalizedVoice};` +
      `[voice]loudnorm=I=-16:TP=-1.5:LRA=11,atrim=0:${durationSeconds}[audio]`;
  const filterComplex = `${videoFilter};${audioFilter}`;
  return {
    args: [
      '-hide_banner',
      '-loglevel',
      'error',
      '-nostdin',
      '-n',
      '-i',
      input.sourcePath,
      '-i',
      input.voicePath,
      '-filter_complex',
      filterComplex,
      '-map',
      '[video]',
      '-map',
      '[audio]',
      '-c:v',
      FINAL_RENDER_PRESET.videoCodec,
      '-profile:v',
      FINAL_RENDER_PRESET.profile,
      '-level:v',
      FINAL_RENDER_PRESET.level,
      '-preset',
      FINAL_RENDER_PRESET.preset,
      '-crf',
      String(FINAL_RENDER_PRESET.crf),
      '-r',
      String(FINAL_RENDER_PRESET.frameRate),
      '-pix_fmt',
      FINAL_RENDER_PRESET.pixelFormat,
      '-c:a',
      FINAL_RENDER_PRESET.audioCodec,
      '-b:a',
      FINAL_RENDER_PRESET.audioBitrate,
      '-ar',
      String(FINAL_RENDER_PRESET.audioSampleRate),
      '-ac',
      String(FINAL_RENDER_PRESET.audioChannels),
      '-t',
      durationSeconds,
      '-movflags',
      '+faststart',
      '--',
      input.outputPath,
    ],
    filterComplex,
    preset: FINAL_RENDER_PRESET,
  } as const;
}

export interface FfmpegCapabilities {
  readonly assFilter: boolean;
  readonly blackDetectFilter: boolean;
  readonly silenceDetectFilter: boolean;
  readonly subtitlesFilter: boolean;
}

export async function detectFfmpegCapabilities(input: {
  readonly ffmpegCommand?: string;
  readonly signal?: AbortSignal;
  readonly workspace: TaskWorkspace;
}): Promise<FfmpegCapabilities> {
  const result = await input.workspace.runProcess(
    input.ffmpegCommand ?? 'ffmpeg',
    ['-hide_banner', '-filters'],
    { maxStdoutBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 10_000 },
  );
  const hasVideoFilter = (name: string) =>
    new RegExp(`\\s${name}\\s+V->V(?:\\s|$)`).test(result.stdout);
  const hasAudioFilter = (name: string) =>
    new RegExp(`\\s${name}\\s+A->A(?:\\s|$)`).test(result.stdout);
  return {
    assFilter: hasVideoFilter('ass'),
    blackDetectFilter: hasVideoFilter('blackdetect'),
    silenceDetectFilter: hasAudioFilter('silencedetect'),
    subtitlesFilter: hasVideoFilter('subtitles'),
  };
}

export type VideoRenderErrorCode =
  'ASS_FILTER_UNAVAILABLE' | 'FINAL_ENCODING_INVALID' | 'INVALID_VERTICAL_SOURCE';

export class VideoRenderError extends Error {
  readonly code: VideoRenderErrorCode;

  constructor(code: VideoRenderErrorCode, message: string) {
    super(message);
    this.name = 'VideoRenderError';
    this.code = code;
  }
}

export async function inspectMp4FastStart(filePath: string) {
  const handle = await open(filePath, 'r');
  try {
    const fileSize = (await handle.stat()).size;
    let offset = 0;
    let mediaDataOffset = -1;
    let movieOffset = -1;
    while (offset + 8 <= fileSize) {
      const header = Buffer.alloc(16);
      const { bytesRead } = await handle.read(header, 0, header.byteLength, offset);
      if (bytesRead < 8) break;
      let atomSize = header.readUInt32BE(0);
      const atomType = header.subarray(4, 8).toString('ascii');
      let headerSize = 8;
      if (atomSize === 1 && bytesRead >= 16) {
        const largeSize = header.readBigUInt64BE(8);
        if (largeSize > BigInt(Number.MAX_SAFE_INTEGER)) return false;
        atomSize = Number(largeSize);
        headerSize = 16;
      } else if (atomSize === 0) {
        atomSize = fileSize - offset;
      }
      if (atomSize < headerSize || offset + atomSize > fileSize) return false;
      if (atomType === 'moov') movieOffset = offset;
      if (atomType === 'mdat') mediaDataOffset = offset;
      offset += atomSize;
    }
    return movieOffset >= 0 && mediaDataOffset >= 0 && movieOffset < mediaDataOffset;
  } finally {
    await handle.close();
  }
}

export interface FinalVideoArtifact {
  readonly checksum: string;
  readonly fastStart: true;
  readonly filePath: string;
  readonly inputHash: string;
  readonly kind: 'FINAL_CANDIDATE';
  readonly metadata: ValidatedMediaMetadata;
  readonly preset: typeof FINAL_RENDER_PRESET;
  readonly sourceChecksum: string;
  readonly subtitle: Awaited<ReturnType<typeof validateAssSubtitleFile>> | null;
  readonly toolVersions: {
    readonly ffmpeg: string;
    readonly ffprobe: string;
  };
  readonly voiceChecksum: string;
}

export async function renderFinalVideo(input: {
  readonly assPath?: string;
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly signal?: AbortSignal;
  readonly source: ValidatedMediaMetadata;
  readonly sourcePath: string;
  readonly voicePath: string;
  readonly workspace: TaskWorkspace;
}): Promise<FinalVideoArtifact> {
  if (input.source.video.width !== 1080 || input.source.video.height !== 1920) {
    throw new VideoRenderError(
      'INVALID_VERTICAL_SOURCE',
      'Final rendering requires a 1080x1920 source.',
    );
  }
  let subtitle: Awaited<ReturnType<typeof validateAssSubtitleFile>> | null = null;
  let subtitleFilterName: 'ass' | 'subtitles' | undefined;
  if (input.assPath !== undefined) {
    subtitle = await validateAssSubtitleFile({
      durationMs: input.source.durationMs,
      filePath: input.assPath,
      safeArea: {
        maxCharsPerLine: 24,
        maxLines: 2,
        minimumBottomMarginPx: 180,
      },
    });
    const capabilities = await detectFfmpegCapabilities({
      ...(input.ffmpegCommand === undefined ? {} : { ffmpegCommand: input.ffmpegCommand }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      workspace: input.workspace,
    });
    subtitleFilterName = capabilities.assFilter
      ? 'ass'
      : capabilities.subtitlesFilter
        ? 'subtitles'
        : undefined;
    if (subtitleFilterName === undefined) {
      throw new VideoRenderError(
        'ASS_FILTER_UNAVAILABLE',
        'FFmpeg was built without an ASS subtitle filter.',
      );
    }
  }

  const voiceChecksum = await sha256File(input.voicePath);
  const subtitleChecksum = input.assPath === undefined ? null : await sha256File(input.assPath);
  const inputHash = buildMediaOperationHash({
    operation: 'render-final-video',
    preset: FINAL_RENDER_PRESET,
    sourceChecksum: input.source.checksum,
    subtitleChecksum,
    version: 1,
    voiceChecksum,
  });
  const outputPath = input.workspace.allocateFilePath('.mp4');
  const command = buildFinalRenderCommand({
    ...(input.assPath === undefined ? {} : { assPath: input.assPath }),
    durationMs: input.source.durationMs,
    outputPath,
    sourceHasAudio: input.source.audio !== null,
    sourcePath: input.sourcePath,
    ...(subtitleFilterName === undefined ? {} : { subtitleFilterName }),
    voicePath: input.voicePath,
  });
  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  const [versionResult] = await Promise.all([
    input.workspace.runProcess(ffmpegCommand, ['-version'], {
      maxStdoutBytes: 64 * 1024,
      signal: input.signal,
      timeoutMs: 5_000,
    }),
    input.workspace.runProcess(ffmpegCommand, command.args, {
      signal: input.signal,
      timeoutMs: 90_000,
    }),
  ]);
  const metadata = await probeAndValidateMedia({
    allowedRoot: input.workspace.directory,
    ffprobeCommand: input.ffprobeCommand,
    filePath: outputPath,
    limits: {
      maxBytes: 1024 * 1024 * 1024,
      maxDurationMs: input.source.durationMs + 200,
      maxHeight: 1920,
      maxWidth: 1080,
    },
    mimeType: 'video/mp4',
    originalFileName: 'final.mp4',
    signal: input.signal,
  });
  const validEncoding =
    metadata.video.width === FINAL_RENDER_PRESET.width &&
    metadata.video.height === FINAL_RENDER_PRESET.height &&
    metadata.video.codec === 'h264' &&
    metadata.video.pixelFormat === FINAL_RENDER_PRESET.pixelFormat &&
    metadata.audio?.codec === FINAL_RENDER_PRESET.audioCodec;
  const fastStart = await inspectMp4FastStart(outputPath);
  if (!validEncoding || !fastStart) {
    throw new VideoRenderError(
      'FINAL_ENCODING_INVALID',
      'Final candidate does not match the fixed encoding preset.',
    );
  }

  return {
    checksum: metadata.checksum,
    fastStart: true,
    filePath: outputPath,
    inputHash,
    kind: 'FINAL_CANDIDATE',
    metadata,
    preset: FINAL_RENDER_PRESET,
    sourceChecksum: input.source.checksum,
    subtitle,
    toolVersions: {
      ffmpeg: parseFfmpegVersion(versionResult.stdout),
      ffprobe: metadata.tool.version,
    },
    voiceChecksum,
  };
}

export type VideoQualityFindingCode =
  | 'AUDIO_CODEC_INVALID'
  | 'AUDIO_MISSING'
  | 'DECODE_FAILED'
  | 'DIMENSIONS_INVALID'
  | 'DURATION_INVALID'
  | 'EXCESSIVE_BLACK_FRAMES'
  | 'EXCESSIVE_SILENCE'
  | 'FASTSTART_MISSING'
  | 'PIXEL_FORMAT_INVALID'
  | 'QUALITY_FILTER_FAILED'
  | 'SUBTITLE_INVALID'
  | 'VIDEO_CODEC_INVALID';

export interface VideoQualityFinding {
  readonly code: VideoQualityFindingCode;
  readonly message: string;
}

function parseDetectedIntervals(output: string, prefix: 'black' | 'silence', durationMs: number) {
  const pattern = new RegExp(`${prefix}_(start|end):\\s*([0-9]+(?:\\.[0-9]+)?)`, 'g');
  const intervals: Array<{ endMs: number; startMs: number }> = [];
  let openStartMs: number | null = null;
  for (const match of output.matchAll(pattern)) {
    const timestampMs = Math.round(Number(match[2]) * 1000);
    if (match[1] === 'start') {
      openStartMs = Math.max(0, timestampMs);
      continue;
    }
    if (openStartMs === null) continue;
    const endMs = Math.min(durationMs, timestampMs);
    if (endMs > openStartMs) intervals.push({ endMs, startMs: openStartMs });
    openStartMs = null;
  }
  if (openStartMs !== null && durationMs > openStartMs) {
    intervals.push({ endMs: durationMs, startMs: openStartMs });
  }
  return intervals;
}

function intervalRatio(
  intervals: ReadonlyArray<{ readonly endMs: number; readonly startMs: number }>,
  durationMs: number,
) {
  const totalMs = intervals.reduce(
    (total, interval) => total + interval.endMs - interval.startMs,
    0,
  );
  return durationMs <= 0 ? 1 : Math.min(1, totalMs / durationMs);
}

export async function qualityCheckVideo(input: {
  readonly allowedRoot: string;
  readonly assPath?: string;
  readonly expectedDurationMs: number;
  readonly ffmpegCommand?: string;
  readonly ffprobeCommand?: string;
  readonly filePath: string;
  readonly maxBlackRatio?: number;
  readonly maxDurationDeltaMs?: number;
  readonly maxSilenceRatio?: number;
  readonly signal?: AbortSignal;
  readonly workspace: TaskWorkspace;
}) {
  const findings: VideoQualityFinding[] = [];
  let metadata: ValidatedMediaMetadata | null = null;
  try {
    metadata = await probeAndValidateMedia({
      allowedRoot: input.allowedRoot,
      ffprobeCommand: input.ffprobeCommand,
      filePath: input.filePath,
      limits: {
        maxBytes: 1024 * 1024 * 1024,
        maxDurationMs: Math.max(input.expectedDurationMs + 60_000, 60_000),
        maxHeight: 4320,
        maxWidth: 7680,
      },
      mimeType: 'video/mp4',
      originalFileName: basename(input.filePath),
      signal: input.signal,
    });
  } catch {
    findings.push({ code: 'DECODE_FAILED', message: 'Video cannot be decoded.' });
  }

  if (metadata === null) {
    return {
      downloadEligible: false,
      findings,
      metadata,
      metrics: { blackRatio: null, durationDeltaMs: null, silenceRatio: null },
      passed: false,
      toolVersions: null,
    } as const;
  }

  if (metadata.video.width !== 1080 || metadata.video.height !== 1920) {
    findings.push({
      code: 'DIMENSIONS_INVALID',
      message: 'Video dimensions must be 1080x1920.',
    });
  }
  if (metadata.video.codec !== 'h264') {
    findings.push({ code: 'VIDEO_CODEC_INVALID', message: 'Video codec must be H.264.' });
  }
  if (metadata.video.pixelFormat !== 'yuv420p') {
    findings.push({
      code: 'PIXEL_FORMAT_INVALID',
      message: 'Video pixel format must be yuv420p.',
    });
  }
  if (metadata.audio === null) {
    findings.push({ code: 'AUDIO_MISSING', message: 'Video must contain an audio stream.' });
  } else if (metadata.audio.codec !== 'aac') {
    findings.push({ code: 'AUDIO_CODEC_INVALID', message: 'Audio codec must be AAC.' });
  }
  const durationDeltaMs = Math.abs(metadata.durationMs - input.expectedDurationMs);
  if (durationDeltaMs > (input.maxDurationDeltaMs ?? 150)) {
    findings.push({
      code: 'DURATION_INVALID',
      message: 'Video duration differs from the expected timeline.',
    });
  }
  if (!(await inspectMp4FastStart(input.filePath))) {
    findings.push({ code: 'FASTSTART_MISSING', message: 'MP4 faststart is missing.' });
  }

  const ffmpegCommand = input.ffmpegCommand ?? 'ffmpeg';
  let blackRatio = 0;
  let silenceRatio = metadata.audio === null ? null : 0;
  let ffmpegVersion = '';
  try {
    const operations = [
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
          input.filePath,
          '-vf',
          'blackdetect=d=0.100:pix_th=0.10',
          '-an',
          '-f',
          'null',
          '-',
        ],
        { maxStderrBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 60_000 },
      ),
    ];
    if (metadata.audio !== null) {
      operations.push(
        input.workspace.runProcess(
          ffmpegCommand,
          [
            '-hide_banner',
            '-nostdin',
            '-i',
            input.filePath,
            '-map',
            '0:a:0',
            '-af',
            'silencedetect=noise=-45dB:d=0.100',
            '-f',
            'null',
            '-',
          ],
          { maxStderrBytes: 2 * 1024 * 1024, signal: input.signal, timeoutMs: 60_000 },
        ),
      );
    }
    const [versionResult, blackResult, silenceResult] = await Promise.all(operations);
    if (versionResult === undefined || blackResult === undefined) {
      throw new Error('Quality process result is missing.');
    }
    ffmpegVersion = parseFfmpegVersion(versionResult.stdout);
    blackRatio = intervalRatio(
      parseDetectedIntervals(blackResult.stderr, 'black', metadata.durationMs),
      metadata.durationMs,
    );
    if (silenceResult !== undefined) {
      silenceRatio = intervalRatio(
        parseDetectedIntervals(silenceResult.stderr, 'silence', metadata.durationMs),
        metadata.durationMs,
      );
    }
  } catch {
    findings.push({
      code: 'QUALITY_FILTER_FAILED',
      message: 'FFmpeg quality filters could not complete.',
    });
  }
  if (blackRatio > (input.maxBlackRatio ?? 0.1)) {
    findings.push({
      code: 'EXCESSIVE_BLACK_FRAMES',
      message: 'Black-frame duration exceeds the configured threshold.',
    });
  }
  if (silenceRatio !== null && silenceRatio > (input.maxSilenceRatio ?? 0.9)) {
    findings.push({
      code: 'EXCESSIVE_SILENCE',
      message: 'Silent-audio duration exceeds the configured threshold.',
    });
  }
  if (input.assPath !== undefined) {
    try {
      await validateAssSubtitleFile({
        durationMs: metadata.durationMs,
        filePath: input.assPath,
        safeArea: {
          maxCharsPerLine: 24,
          maxLines: 2,
          minimumBottomMarginPx: 180,
        },
      });
    } catch {
      findings.push({
        code: 'SUBTITLE_INVALID',
        message: 'Subtitle timing or safe-area placement is invalid.',
      });
    }
  }
  const passed = findings.length === 0;
  return {
    downloadEligible: passed,
    findings,
    metadata,
    metrics: { blackRatio, durationDeltaMs, silenceRatio },
    passed,
    toolVersions: { ffmpeg: ffmpegVersion, ffprobe: metadata.tool.version },
  } as const;
}
