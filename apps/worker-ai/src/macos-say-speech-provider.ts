import { readFile } from 'node:fs/promises';

import { speechInputSchema, speechOutputSchema, type SpeechProvider } from '@gameflow/ai';
import { withTaskWorkspace } from '@gameflow/media';

export interface MacOsSaySpeechProviderOptions {
  readonly maxBytes: number;
  readonly rootDirectory: string;
  readonly voice?: string;
}

export class MacOsSaySpeechProvider implements SpeechProvider {
  constructor(private readonly options: MacOsSaySpeechProviderOptions) {}

  async synthesizeSpeech(rawInput: Parameters<SpeechProvider['synthesizeSpeech']>[0]) {
    const input = speechInputSchema.parse(rawInput);
    const startedAt = Date.now();
    return withTaskWorkspace(
      { maxBytes: this.options.maxBytes, rootDirectory: this.options.rootDirectory },
      async (workspace) => {
        const aiffPath = workspace.allocateFilePath('.aiff');
        const wavPath = workspace.allocateFilePath('.wav');
        const wordsPerMinute = Math.round(190 * input.voiceStyle.speed);
        await workspace.runProcess(
          'say',
          [
            '-v',
            this.options.voice ?? 'Tingting',
            '-r',
            wordsPerMinute.toString(),
            '-o',
            aiffPath,
            '--',
            input.text,
          ],
          { timeoutMs: 60_000 },
        );
        await workspace.runProcess(
          'ffmpeg',
          [
            '-hide_banner',
            '-loglevel',
            'error',
            '-nostdin',
            '-y',
            '-i',
            aiffPath,
            '-vn',
            '-c:a',
            'pcm_s16le',
            '-ar',
            '24k',
            '-ac',
            '1',
            '--',
            wavPath,
          ],
          { timeoutMs: 60_000 },
        );
        const audioBytes = new Uint8Array(await readFile(wavPath));
        return speechOutputSchema.parse({
          data: {
            audioBytes,
            channels: 1,
            contentType: 'audio/wav',
            durationMs: null,
            format: 'pcm_s16le',
            sampleRateHz: 24_000,
          },
          metadata: {
            durationMs: Math.max(0, Date.now() - startedAt),
            model: this.options.voice ?? 'Tingting',
            provider: 'macos-say',
            usage: {},
          },
        });
      },
    );
  }
}
