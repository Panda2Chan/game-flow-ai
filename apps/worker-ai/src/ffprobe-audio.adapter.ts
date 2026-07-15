import { createHash } from 'node:crypto';

import { withTaskWorkspace } from '@gameflow/media';

import type { MediaProbePort, MediaProbeResult } from './content-stage-executor';

export interface FfprobeAudioAdapterOptions {
  ffprobeCommand?: string;
  maxBytes: number;
  rootDirectory: string;
  timeoutMs?: number;
}

interface AudioProbeDocument {
  format?: { duration?: string; format_name?: string };
  streams?: Array<{
    channels?: number;
    codec_name?: string;
    codec_type?: string;
    sample_rate?: string;
  }>;
}

export class FfprobeAudioAdapter implements MediaProbePort {
  constructor(private readonly options: FfprobeAudioAdapterOptions) {}

  async probeAudio(input: {
    bytes: Uint8Array;
    contentType: 'audio/wav' | 'audio/mpeg';
  }): Promise<MediaProbeResult> {
    if (input.bytes.byteLength === 0 || input.bytes.byteLength > this.options.maxBytes) {
      throw new RangeError('Voice audio bytes are empty or exceed the configured limit');
    }

    return withTaskWorkspace(
      {
        maxBytes: this.options.maxBytes,
        rootDirectory: this.options.rootDirectory,
      },
      async (workspace) => {
        const filePath = await workspace.writeFile(
          input.bytes,
          input.contentType === 'audio/wav' ? '.wav' : '.mp3',
        );
        const probe = await workspace.runProcess(
          this.options.ffprobeCommand ?? 'ffprobe',
          [
            '-v',
            'error',
            '-show_entries',
            'format=duration,format_name:stream=codec_type,codec_name,sample_rate,channels',
            '-of',
            'json',
            '--',
            filePath,
          ],
          {
            maxStdoutBytes: 256 * 1024,
            timeoutMs: this.options.timeoutMs ?? 10_000,
          },
        );
        const document = JSON.parse(probe.stdout) as AudioProbeDocument;
        const stream = document.streams?.find((candidate) => candidate.codec_type === 'audio');
        const durationMs = Math.round(Number(document.format?.duration) * 1_000);
        const sampleRateHz = Number(stream?.sample_rate);
        const channels = Number(stream?.channels);
        if (
          stream?.codec_name === undefined ||
          !Number.isSafeInteger(durationMs) ||
          durationMs <= 0 ||
          !Number.isSafeInteger(sampleRateHz) ||
          sampleRateHz <= 0 ||
          !Number.isSafeInteger(channels) ||
          channels <= 0
        ) {
          throw new Error('FFprobe returned invalid voice audio metadata');
        }
        return {
          channels,
          checksumSha256: createHash('sha256').update(input.bytes).digest('hex'),
          durationMs,
          format: stream.codec_name,
          sampleRateHz,
        };
      },
    );
  }
}
