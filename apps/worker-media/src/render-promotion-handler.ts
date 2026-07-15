import { createWriteStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import type { StageJobEnvelope } from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';
import { probeAndValidateMedia, sha256File, withTaskWorkspace } from '@gameflow/media';
import type { StoragePort } from '@gameflow/storage';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import type { MediaStageHandler } from './stage-job-processor';

interface RenderedPromotion {
  readonly bytes: Uint8Array;
  readonly checksumSha256: string;
  readonly durationMs: number;
  readonly height: number;
  readonly subtitleBurnedIn?: boolean;
  readonly width: number;
}

interface RenderInput {
  readonly audioPresent: boolean;
  readonly callToAction: string;
  readonly durationMs: number;
  readonly narration: string;
  readonly openingHook: string;
  readonly signal: AbortSignal;
  readonly source: {
    readonly bucket: string;
    readonly contentType: string;
    readonly objectKey: string;
    readonly originalName: string;
  };
}

export interface RenderPromotionHandlerOptions {
  readonly maxWorkspaceBytes: number;
  readonly render?: (input: RenderInput) => Promise<RenderedPromotion>;
  readonly rootDirectory: string;
  readonly storage: Pick<StoragePort, 'readObject' | 'writeObject'>;
}

const object = (value: JsonValue | undefined, label: string): Record<string, JsonValue> => {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, JsonValue>;
};

const text = (value: JsonValue | undefined, label: string): string => {
  if (typeof value !== 'string' || value.trim().length === 0)
    throw new Error(`${label} is required`);
  return value.trim();
};

const srtTime = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const millis = milliseconds % 1_000;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
};

const safeCue = (value: string): string =>
  [...value]
    .map((character) => ((character.codePointAt(0) ?? 0) > 31 ? character : ' '))
    .join('')
    .slice(0, 120);

const escapeFilterPath = (value: string): string =>
  value
    .replaceAll('\\', '\\\\')
    .replaceAll(':', '\\:')
    .replaceAll("'", "\\'")
    .replaceAll(',', '\\,')
    .replaceAll('[', '\\[')
    .replaceAll(']', '\\]');

export function buildPromotionVideoFilter(
  subtitlePath: string,
  subtitlesAvailable: boolean,
): string {
  const base =
    'scale=1080:1920:force_original_aspect_ratio=decrease,' +
    'pad=1080:1920:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1';
  if (!subtitlesAvailable) return base;
  return (
    `${base},subtitles='${escapeFilterPath(subtitlePath)}':` +
    "force_style='FontSize=22,PrimaryColour=&H00FFFFFF,Outline=2,MarginV=180,Alignment=2'"
  );
}

export function createRenderPromotionHandler(
  options: RenderPromotionHandlerOptions,
): MediaStageHandler {
  const render = options.render ?? ((input: RenderInput) => renderPromotionVideo(input, options));

  return async (envelope: StageJobEnvelope, context: WorkerStageContext): Promise<JsonValue> => {
    const payload = object(envelope.payload, 'Render stage payload');
    const source = object(payload.source, 'Render source');
    const probe = object(payload.probe, 'Render probe');
    const content = object(payload.content, 'Render content');
    const durationMs = probe.durationMs;
    if (typeof durationMs !== 'number' || !Number.isInteger(durationMs) || durationMs < 1) {
      throw new Error('Render duration is invalid');
    }
    const rendered = await render({
      audioPresent: probe.audioPresent === true,
      callToAction: text(content.callToAction, 'Call to action'),
      durationMs: Math.min(durationMs, 15_000),
      narration: text(content.narration, 'Narration'),
      openingHook: text(content.openingHook, 'Opening hook'),
      signal: context.signal,
      source: {
        bucket: text(source.bucket, 'Source bucket'),
        contentType: text(source.contentType, 'Source content type'),
        objectKey: text(source.objectKey, 'Source object key'),
        originalName: text(source.originalName, 'Source original name'),
      },
    });
    const objectKey = `exports/${envelope.pipelineRunId}/preview.mp4`;
    await options.storage.writeObject({
      body: rendered.bytes,
      bucket: text(source.bucket, 'Source bucket'),
      contentType: 'video/mp4',
      key: objectKey,
      metadata: { 'pipeline-run-id': envelope.pipelineRunId, kind: 'promotion-preview' },
    });
    return {
      downloadEligible: true,
      output: {
        bucket: text(source.bucket, 'Source bucket'),
        checksumSha256: rendered.checksumSha256,
        contentType: 'video/mp4',
        durationMs: rendered.durationMs,
        height: rendered.height,
        objectKey,
        subtitleBurnedIn: rendered.subtitleBurnedIn ?? false,
        width: rendered.width,
      },
    };
  };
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
      await pipeline(
        await options.storage.readObject({
          bucket: input.source.bucket,
          key: input.source.objectKey,
        }),
        createWriteStream(sourcePath),
        { signal: input.signal },
      );
      const cueEnd = input.durationMs;
      const firstEnd = Math.min(2_500, cueEnd);
      const secondEnd = Math.min(Math.max(firstEnd + 1, cueEnd - 2_500), cueEnd);
      const srt = [
        `1\n${srtTime(0)} --> ${srtTime(firstEnd)}\n${safeCue(input.openingHook)}`,
        `2\n${srtTime(firstEnd)} --> ${srtTime(secondEnd)}\n${safeCue(input.narration)}`,
        `3\n${srtTime(secondEnd)} --> ${srtTime(cueEnd)}\n${safeCue(input.callToAction)}`,
      ].join('\n\n');
      const subtitlePath = await workspace.writeFile(srt, '.srt');
      const outputPath = workspace.allocateFilePath('.mp4');
      const duration = (input.durationMs / 1_000).toFixed(3);
      const capabilities = await workspace.runProcess('ffmpeg', ['-hide_banner', '-filters'], {
        maxStdoutBytes: 2 * 1_024 * 1_024,
        signal: input.signal,
        timeoutMs: 10_000,
      });
      const subtitlesAvailable = /\ssubtitles\s+V->V(?:\s|$)/.test(capabilities.stdout);
      const videoFilter = buildPromotionVideoFilter(subtitlePath, subtitlesAvailable);
      const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', sourcePath];
      if (!input.audioPresent) {
        args.push('-f', 'lavfi', '-t', duration, '-i', 'anullsrc=r=48000:cl=stereo');
      }
      args.push(
        '-vf',
        videoFilter,
        '-map',
        '0:v:0',
        '-map',
        input.audioPresent ? '0:a:0?' : '1:a:0',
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
        duration,
        '-movflags',
        '+faststart',
        '--',
        outputPath,
      );
      await workspace.runProcess('ffmpeg', args, { signal: input.signal, timeoutMs: 120_000 });
      const metadata = await probeAndValidateMedia({
        allowedRoot: workspace.directory,
        filePath: outputPath,
        limits: {
          maxBytes: options.maxWorkspaceBytes,
          maxDurationMs: input.durationMs + 500,
          maxHeight: 1_920,
          maxWidth: 1_080,
        },
        mimeType: 'video/mp4',
        originalFileName: 'preview.mp4',
        signal: input.signal,
      });
      if (metadata.video.width !== 1_080 || metadata.video.height !== 1_920) {
        throw new Error('Rendered promotion video does not match 1080x1920');
      }
      return {
        bytes: new Uint8Array(await readFile(outputPath)),
        checksumSha256: await sha256File(outputPath),
        durationMs: metadata.durationMs,
        height: metadata.video.height,
        subtitleBurnedIn: subtitlesAvailable,
        width: metadata.video.width,
      };
    },
  );
}
