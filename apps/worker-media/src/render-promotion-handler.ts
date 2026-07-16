import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { StageJobEnvelope } from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';
import { probeAndValidateMedia, sha256File, withTaskWorkspace } from '@gameflow/media';
import type { StoragePort } from '@gameflow/storage';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { renderPromotionCover, renderPromotionTextLayer } from './promotion-graphics';
import type { MediaStageHandler } from './stage-job-processor';

interface ArtifactDescriptor {
  readonly bucket: string;
  readonly checksumSha256: string;
  readonly contentType: string;
  readonly objectKey: string;
}

interface SubtitleSegment {
  readonly endMs: number;
  readonly startMs: number;
  readonly text: string;
}

interface PromotionComposition {
  readonly coverGenerated: boolean;
  readonly ctaVisible: boolean;
  readonly hookVisible: boolean;
  readonly subtitleBurnedIn: boolean;
  readonly voiceMixed: boolean;
}

interface PromotionQuality {
  readonly findings: readonly string[];
  readonly passed: boolean;
}

interface RenderedPromotion {
  readonly bytes: Uint8Array;
  readonly checksumSha256: string;
  readonly composition: PromotionComposition;
  readonly coverBytes: Uint8Array;
  readonly coverChecksumSha256: string;
  readonly durationMs: number;
  readonly height: number;
  readonly quality: PromotionQuality;
  readonly width: number;
}

interface RenderInput {
  readonly audioPresent: boolean;
  readonly callToAction: string;
  readonly durationMs: number;
  readonly narration: string;
  readonly openingHook: string;
  readonly signal: AbortSignal;
  readonly source: ArtifactDescriptor & { readonly originalName: string };
  readonly subtitleAss: ArtifactDescriptor;
  readonly subtitleSegments: readonly SubtitleSegment[];
  readonly subtitleSrt: ArtifactDescriptor;
  readonly title: string;
  readonly voice: ArtifactDescriptor & {
    readonly channels: number;
    readonly durationMs: number;
    readonly format: string;
    readonly sampleRateHz: number;
  };
}

export interface RenderPromotionHandlerOptions {
  readonly maxWorkspaceBytes: number;
  readonly render?: (input: RenderInput) => Promise<RenderedPromotion>;
  readonly rootDirectory: string;
  readonly storage: Pick<StoragePort, 'readObject' | 'writeObject'>;
}

interface OverlayLayer {
  readonly endSeconds: number;
  readonly inputIndex: number;
  readonly startSeconds: number;
}

const object = (value: JsonValue | undefined, label: string): Record<string, JsonValue> => {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, JsonValue>;
};

const text = (value: JsonValue | undefined, label: string): string => {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} is required`);
  }
  return value.trim();
};

const positiveInteger = (value: JsonValue | undefined, label: string): number => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${label} must be a positive integer`);
  }
  return value;
};

const artifact = (value: JsonValue | undefined, label: string): ArtifactDescriptor => {
  const data = object(value, label);
  return {
    bucket: text(data.bucket, `${label} bucket`),
    checksumSha256: text(data.checksumSha256, `${label} checksum`),
    contentType: text(data.contentType, `${label} content type`),
    objectKey: text(data.objectKey, `${label} object key`),
  };
};

const subtitleSegments = (value: JsonValue | undefined): SubtitleSegment[] => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    throw new Error('Subtitle segments must contain between 1 and 100 cues');
  }
  return value.map((candidate, index) => {
    const data = object(candidate, `Subtitle segment ${index + 1}`);
    const startMs = data.startMs;
    const endMs = data.endMs;
    if (
      typeof startMs !== 'number' ||
      !Number.isSafeInteger(startMs) ||
      startMs < 0 ||
      typeof endMs !== 'number' ||
      !Number.isSafeInteger(endMs) ||
      endMs <= startMs
    ) {
      throw new Error(`Subtitle segment ${index + 1} has an invalid timeline`);
    }
    return { endMs, startMs, text: text(data.text, `Subtitle segment ${index + 1} text`) };
  });
};

const seconds = (value: number): string => value.toFixed(3).replace(/\.0+$/u, '');

export function buildPromotionCompositionFilter(input: {
  readonly audioPresent: boolean;
  readonly durationSeconds: number;
  readonly layers: readonly OverlayLayer[];
}): string {
  const filters = [
    '[0:v:0]scale=1080:1920:force_original_aspect_ratio=decrease:in_range=auto:out_range=tv,' +
      'pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1[base]',
  ];
  let currentVideo = 'base';
  input.layers.forEach((layer, index) => {
    const duration = Math.max(0.1, layer.endSeconds - layer.startSeconds);
    const fadeDuration = Math.min(0.22, duration / 3);
    const overlayLabel = `overlay${index}`;
    const outputLabel = `composed${index}`;
    filters.push(
      `[${layer.inputIndex}:v:0]format=rgba,` +
        `fade=t=in:st=${seconds(layer.startSeconds)}:d=${seconds(fadeDuration)}:alpha=1,` +
        `fade=t=out:st=${seconds(layer.endSeconds - fadeDuration)}:d=${seconds(fadeDuration)}:alpha=1` +
        `[${overlayLabel}]`,
    );
    filters.push(
      `[${currentVideo}][${overlayLabel}]overlay=0:0:` +
        `enable='between(t,${seconds(layer.startSeconds)},${seconds(layer.endSeconds)})':` +
        `eof_action=pass[${outputLabel}]`,
    );
    currentVideo = outputLabel;
  });
  filters.push(`[${currentVideo}]format=yuv420p,setparams=range=limited[vout]`);
  const duration = seconds(input.durationSeconds);
  filters.push(
    `[1:a:0]aresample=48000,volume=1,apad=pad_dur=${duration},atrim=0:${duration}[voice]`,
  );
  if (input.audioPresent) {
    filters.push(`[0:a:0]aresample=48000,volume=0.16,atrim=0:${duration}[sourceaudio]`);
    filters.push(
      '[sourceaudio][voice]amix=inputs=2:duration=longest:dropout_transition=0,' +
        'loudnorm=I=-16:TP=-1.5:LRA=11[aout]',
    );
  } else {
    filters.push('[voice]loudnorm=I=-16:TP=-1.5:LRA=11[aout]');
  }
  return filters.join(';');
}

const isPromotionComplete = (rendered: RenderedPromotion): boolean =>
  rendered.quality.passed && Object.values(rendered.composition).every(Boolean);

export function createRenderPromotionHandler(
  options: RenderPromotionHandlerOptions,
): MediaStageHandler {
  const render = options.render ?? ((input: RenderInput) => renderPromotionVideo(input, options));

  return async (envelope: StageJobEnvelope, context: WorkerStageContext): Promise<JsonValue> => {
    const payload = object(envelope.payload, 'Render stage payload');
    const sourceData = object(payload.source, 'Render source');
    const probe = object(payload.probe, 'Render probe');
    const content = object(payload.content, 'Render content');
    const artifacts = object(payload.artifacts, 'Render artifacts');
    const voiceData = object(artifacts.voice, 'Voice artifact');
    const subtitleData = object(artifacts.subtitles, 'Subtitle artifacts');
    const durationMs = Math.max(
      positiveInteger(content.targetDurationMs, 'Target duration'),
      positiveInteger(voiceData.durationMs, 'Voice duration'),
    );
    const rendered = await render({
      audioPresent: probe.audioPresent === true,
      callToAction: text(content.callToAction, 'Call to action'),
      durationMs,
      narration: text(content.narration, 'Narration'),
      openingHook: text(content.openingHook, 'Opening hook'),
      signal: context.signal,
      source: {
        ...artifact(sourceData, 'Source artifact'),
        originalName: text(sourceData.originalName, 'Source original name'),
      },
      subtitleAss: artifact(subtitleData.ass, 'ASS subtitle artifact'),
      subtitleSegments: subtitleSegments(content.subtitleSegments),
      subtitleSrt: artifact(subtitleData.srt, 'SRT subtitle artifact'),
      title: text(content.title, 'Promotion title'),
      voice: {
        ...artifact(voiceData, 'Voice artifact'),
        channels: positiveInteger(voiceData.channels, 'Voice channels'),
        durationMs: positiveInteger(voiceData.durationMs, 'Voice duration'),
        format: text(voiceData.format, 'Voice format'),
        sampleRateHz: positiveInteger(voiceData.sampleRateHz, 'Voice sample rate'),
      },
    });
    if (!isPromotionComplete(rendered)) {
      throw new Error(
        `Promotion video completeness check failed: ${rendered.quality.findings.join(', ')}`,
      );
    }
    const bucket = text(sourceData.bucket, 'Source bucket');
    const outputObjectKey = `exports/${envelope.pipelineRunId}/final.mp4`;
    const coverObjectKey = `exports/${envelope.pipelineRunId}/cover.png`;
    await options.storage.writeObject({
      body: rendered.bytes,
      bucket,
      contentType: 'video/mp4',
      key: outputObjectKey,
      metadata: { 'pipeline-run-id': envelope.pipelineRunId, kind: 'promotion-video' },
    });
    await options.storage.writeObject({
      body: rendered.coverBytes,
      bucket,
      contentType: 'image/png',
      key: coverObjectKey,
      metadata: { 'pipeline-run-id': envelope.pipelineRunId, kind: 'promotion-cover' },
    });
    return {
      composition: {
        coverGenerated: rendered.composition.coverGenerated,
        ctaVisible: rendered.composition.ctaVisible,
        hookVisible: rendered.composition.hookVisible,
        subtitleBurnedIn: rendered.composition.subtitleBurnedIn,
        voiceMixed: rendered.composition.voiceMixed,
      },
      cover: {
        bucket,
        checksumSha256: rendered.coverChecksumSha256,
        contentType: 'image/png',
        height: 1_920,
        objectKey: coverObjectKey,
        width: 1_080,
      },
      downloadEligible: true,
      output: {
        bucket,
        checksumSha256: rendered.checksumSha256,
        contentType: 'video/mp4',
        durationMs: rendered.durationMs,
        height: rendered.height,
        objectKey: outputObjectKey,
        subtitleBurnedIn: rendered.composition.subtitleBurnedIn,
        width: rendered.width,
      },
      quality: {
        findings: [...rendered.quality.findings],
        passed: rendered.quality.passed,
      },
      subtitles: subtitleData,
    };
  };
}

async function downloadObject(input: {
  readonly destination: string;
  readonly location: ArtifactDescriptor;
  readonly signal: AbortSignal;
  readonly storage: Pick<StoragePort, 'readObject'>;
}): Promise<void> {
  await pipeline(
    await input.storage.readObject({
      bucket: input.location.bucket,
      key: input.location.objectKey,
    }),
    createWriteStream(input.destination),
    { signal: input.signal },
  );
}

async function renderPromotionVideo(
  input: RenderInput,
  options: RenderPromotionHandlerOptions,
): Promise<RenderedPromotion> {
  return withTaskWorkspace(
    { maxBytes: options.maxWorkspaceBytes, rootDirectory: options.rootDirectory },
    async (workspace) => {
      const sourcePath = workspace.allocateFilePath(
        extname(input.source.originalName).toLowerCase(),
      );
      const voiceExtension = input.voice.contentType === 'audio/wav' ? '.wav' : '.mp3';
      const voicePath = workspace.allocateFilePath(voiceExtension);
      const assPath = workspace.allocateFilePath('.ass');
      const srtPath = workspace.allocateFilePath('.srt');
      await Promise.all([
        downloadObject({
          destination: sourcePath,
          location: input.source,
          signal: input.signal,
          storage: options.storage,
        }),
        downloadObject({
          destination: voicePath,
          location: input.voice,
          signal: input.signal,
          storage: options.storage,
        }),
        downloadObject({
          destination: assPath,
          location: input.subtitleAss,
          signal: input.signal,
          storage: options.storage,
        }),
        downloadObject({
          destination: srtPath,
          location: input.subtitleSrt,
          signal: input.signal,
          storage: options.storage,
        }),
      ]);

      const durationSeconds = input.durationMs / 1_000;
      const hookEndSeconds = Math.min(3, durationSeconds);
      const ctaStartSeconds = Math.max(0, durationSeconds - 3);
      const layerInputs = [
        {
          endSeconds: hookEndSeconds,
          kind: 'HOOK' as const,
          startSeconds: 0,
          text: input.openingHook,
        },
        ...input.subtitleSegments
          .filter(
            (segment) => segment.text !== input.callToAction && segment.startMs < input.durationMs,
          )
          .map((segment) => ({
            endSeconds: Math.min(segment.endMs, input.durationMs) / 1_000,
            kind: 'SUBTITLE' as const,
            startSeconds: segment.startMs / 1_000,
            text: segment.text,
          })),
        {
          endSeconds: durationSeconds,
          kind: 'CTA' as const,
          startSeconds: ctaStartSeconds,
          text: input.callToAction,
        },
      ].filter((layer) => layer.endSeconds > layer.startSeconds);
      const layerPaths = await Promise.all(
        layerInputs.map(async (layer) => {
          const bytes = await renderPromotionTextLayer({ kind: layer.kind, text: layer.text });
          return workspace.writeFile(bytes, '.png');
        }),
      );
      const outputPath = workspace.allocateFilePath('.mp4');
      const filter = buildPromotionCompositionFilter({
        audioPresent: input.audioPresent,
        durationSeconds,
        layers: layerInputs.map((layer, index) => ({
          endSeconds: layer.endSeconds,
          inputIndex: index + 2,
          startSeconds: layer.startSeconds,
        })),
      });
      const args = [
        '-hide_banner',
        '-loglevel',
        'error',
        '-nostdin',
        '-y',
        '-stream_loop',
        '-1',
        '-i',
        sourcePath,
        '-i',
        voicePath,
      ];
      layerPaths.forEach((layerPath) => {
        args.push('-loop', '1', '-framerate', '30', '-i', layerPath);
      });
      args.push(
        '-filter_complex',
        filter,
        '-map',
        '[vout]',
        '-map',
        '[aout]',
        '-c:v',
        'libx264',
        '-preset',
        'medium',
        '-crf',
        '20',
        '-r',
        '30',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-t',
        seconds(durationSeconds),
        '-movflags',
        '+faststart',
        '--',
        outputPath,
      );
      await workspace.runProcess('ffmpeg', args, { signal: input.signal, timeoutMs: 180_000 });
      const metadata = await probeAndValidateMedia({
        allowedRoot: workspace.directory,
        filePath: outputPath,
        limits: {
          maxBytes: options.maxWorkspaceBytes,
          maxDurationMs: input.durationMs + 1_000,
          maxHeight: 1_920,
          maxWidth: 1_080,
        },
        mimeType: 'video/mp4',
        originalFileName: 'final.mp4',
        signal: input.signal,
      });
      const framePath = workspace.allocateFilePath('.png');
      await workspace.runProcess(
        'ffmpeg',
        [
          '-hide_banner',
          '-loglevel',
          'error',
          '-nostdin',
          '-y',
          '-ss',
          '0.500',
          '-i',
          sourcePath,
          '-vf',
          'scale=1080:1920:force_original_aspect_ratio=decrease:in_range=auto:out_range=tv,' +
            'pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,format=rgb24',
          '-frames:v',
          '1',
          '--',
          framePath,
        ],
        { signal: input.signal, timeoutMs: 30_000 },
      );
      const coverBytes = await renderPromotionCover({
        callToAction: input.callToAction,
        frame: new Uint8Array(await readFile(framePath)),
        title: input.title,
      });
      const composition: PromotionComposition = {
        coverGenerated: coverBytes.byteLength > 0,
        ctaVisible: layerInputs.some((layer) => layer.kind === 'CTA'),
        hookVisible: layerInputs.some((layer) => layer.kind === 'HOOK'),
        subtitleBurnedIn: layerInputs.some((layer) => layer.kind === 'SUBTITLE'),
        voiceMixed: metadata.audio !== null,
      };
      const findings: string[] = [];
      if (metadata.video.width !== 1_080 || metadata.video.height !== 1_920) {
        findings.push('INVALID_CANVAS');
      }
      if (metadata.video.codec !== 'h264') findings.push('INVALID_VIDEO_CODEC');
      if (metadata.video.pixelFormat !== 'yuv420p') findings.push('INVALID_PIXEL_FORMAT');
      if (metadata.audio?.codec !== 'aac') findings.push('INVALID_AUDIO_CODEC');
      if (!composition.voiceMixed) findings.push('VOICE_MISSING');
      if (!composition.subtitleBurnedIn) findings.push('SUBTITLE_MISSING');
      if (!composition.hookVisible) findings.push('HOOK_MISSING');
      if (!composition.ctaVisible) findings.push('CTA_MISSING');
      if (!composition.coverGenerated) findings.push('COVER_MISSING');
      const bytes = new Uint8Array(await readFile(outputPath));
      return {
        bytes,
        checksumSha256: await sha256File(outputPath),
        composition,
        coverBytes,
        coverChecksumSha256: createHash('sha256').update(coverBytes).digest('hex'),
        durationMs: metadata.durationMs,
        height: metadata.video.height,
        quality: { findings, passed: findings.length === 0 },
        width: metadata.video.width,
      };
    },
  );
}
