import { createWriteStream } from 'node:fs';
import { extname } from 'node:path';
import { pipeline } from 'node:stream/promises';

import { probeMediaStagePayloadSchema, type StageJobEnvelope } from '@gameflow/contracts';
import {
  probeAndValidateMedia,
  withTaskWorkspace,
  type ProbeMediaInput,
  type ValidatedMediaMetadata,
} from '@gameflow/media';
import type { StoragePort } from '@gameflow/storage';
import type { WorkerStageContext } from '@gameflow/worker-runtime';

import type { MediaStageHandler } from './stage-job-processor';

type ProbeFunction = (input: ProbeMediaInput) => Promise<ValidatedMediaMetadata>;

export interface ProbeStageHandlerOptions {
  readonly limits: {
    readonly maxBytes: number;
    readonly maxDurationMs: number;
    readonly maxHeight?: number;
    readonly maxWidth?: number;
  };
  readonly probe?: ProbeFunction;
  readonly rootDirectory: string;
  readonly storage: Pick<StoragePort, 'readObject'>;
}

class SourceChecksumMismatchError extends Error {
  readonly code = 'SOURCE_CHECKSUM_MISMATCH';

  constructor() {
    super('Downloaded source checksum does not match the completed upload');
    this.name = 'SourceChecksumMismatchError';
  }
}

export function createProbeStageHandler(options: ProbeStageHandlerOptions): MediaStageHandler {
  const probe = options.probe ?? probeAndValidateMedia;

  return async (envelope: StageJobEnvelope, context: WorkerStageContext) => {
    const payload = probeMediaStagePayloadSchema.parse(envelope.payload);
    return withTaskWorkspace(
      { maxBytes: options.limits.maxBytes, rootDirectory: options.rootDirectory },
      async (workspace) => {
        const extension = extname(payload.source.originalName).toLowerCase();
        const sourcePath = workspace.allocateFilePath(extension);
        const source = await options.storage.readObject({
          bucket: payload.source.bucket,
          key: payload.source.objectKey,
        });
        await pipeline(source, createWriteStream(sourcePath), { signal: context.signal });
        const metadata = await probe({
          allowedRoot: workspace.directory,
          filePath: sourcePath,
          limits: {
            maxBytes: options.limits.maxBytes,
            maxDurationMs: options.limits.maxDurationMs,
            maxHeight: options.limits.maxHeight ?? 4_096,
            maxWidth: options.limits.maxWidth ?? 4_096,
          },
          mimeType: payload.source.contentType,
          originalFileName: payload.source.originalName,
          signal: context.signal,
        });
        if (metadata.checksum !== payload.source.checksumSha256) {
          throw new SourceChecksumMismatchError();
        }

        return {
          assetId: payload.assetId,
          audioCodec: metadata.audio?.codec ?? null,
          audioPresent: metadata.audio !== null,
          checksumSha256: metadata.checksum,
          contentType: payload.source.contentType,
          durationMs: metadata.durationMs,
          formatName: metadata.formatName,
          frameRate: metadata.video.averageFrameRate,
          height: metadata.video.height,
          pixelFormat: metadata.video.pixelFormat,
          sizeBytes: metadata.sizeBytes,
          source: payload.source,
          toolName: metadata.tool.name,
          toolVersion: metadata.tool.version,
          variableFrameRate: metadata.video.variableFrameRate,
          videoCodec: metadata.video.codec,
          width: metadata.video.width,
        };
      },
    );
  };
}
