import { tmpdir } from 'node:os';
import { resolve } from 'node:path';

import { FfprobeAudioAdapter } from './ffprobe-audio.adapter';
import { MacOsSaySpeechProvider } from './macos-say-speech-provider';

const describeOnMac = process.platform === 'darwin' ? describe : describe.skip;

describeOnMac('MacOsSaySpeechProvider', () => {
  jest.setTimeout(60_000);

  it('produces intelligible Chinese speech as a decodable WAV', async () => {
    const rootDirectory = resolve(tmpdir(), 'gameflow-macos-speech-test');
    const provider = new MacOsSaySpeechProvider({
      maxBytes: 16 * 1_024 * 1_024,
      rootDirectory,
    });
    const speech = await provider.synthesizeSpeech({
      text: '最后一秒抓住时机，立即完成逆转。',
      voiceStyle: {
        emphasis: 'STRONG',
        emotion: 'EXCITED',
        energy: 0.9,
        pause: 'SHORT',
        speed: 1.1,
        voiceCatalogId: 'GF_ENERGETIC_01',
      },
    });
    const metadata = await new FfprobeAudioAdapter({
      maxBytes: 16 * 1_024 * 1_024,
      rootDirectory,
    }).probeAudio({
      bytes: speech.data.audioBytes,
      contentType: speech.data.contentType,
    });

    expect(speech.metadata.provider).toBe('macos-say');
    expect(metadata).toMatchObject({
      channels: 1,
      format: 'pcm_s16le',
      sampleRateHz: 24_000,
    });
    expect(metadata.durationMs).toBeGreaterThan(500);
  });
});
