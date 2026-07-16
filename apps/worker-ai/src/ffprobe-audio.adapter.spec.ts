import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { FfprobeAudioAdapter } from './ffprobe-audio.adapter';

describe('FfprobeAudioAdapter', () => {
  let rootDirectory: string;

  beforeEach(async () => {
    rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-voice-probe-test-'));
  });

  afterEach(async () => rm(rootDirectory, { force: true, recursive: true }));

  it('probes real TTS-compatible WAV bytes and cleans the isolated workspace', async () => {
    const bytes = await readFile(
      resolve(__dirname, '../../../packages/media/test/fixtures/voice.wav'),
    );
    const adapter = new FfprobeAudioAdapter({
      maxBytes: 1024 * 1024,
      rootDirectory,
    });

    await expect(adapter.probeAudio({ bytes, contentType: 'audio/wav' })).resolves.toMatchObject({
      channels: 1,
      checksumSha256: expect.stringMatching(/^[a-f0-9]{64}$/u),
      durationMs: expect.any(Number),
      format: 'pcm_s16le',
      sampleRateHz: expect.any(Number),
    });
    expect(await readdir(rootDirectory)).toEqual([]);
  });

  it('rejects invalid audio while still cleaning temporary bytes', async () => {
    const adapter = new FfprobeAudioAdapter({
      maxBytes: 1024,
      rootDirectory,
      timeoutMs: 2_000,
    });

    await expect(
      adapter.probeAudio({
        bytes: new TextEncoder().encode('not audio; $(touch should-not-run)'),
        contentType: 'audio/wav',
      }),
    ).rejects.toThrow();
    expect(await readdir(rootDirectory)).toEqual([]);
  });
});
