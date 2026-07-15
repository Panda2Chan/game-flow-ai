import { createAiWorkerHealthProbe } from './health';

describe('AI worker health probe', () => {
  it('OpenAI key 或模型缺失时 readiness=false，liveness 仍为 true', async () => {
    const probe = createAiWorkerHealthProbe({
      AI_PROVIDER: 'openai',
      OPENAI_API_KEY: undefined,
      OPENAI_RESPONSES_MODEL: 'gpt-test',
      OPENAI_TRANSCRIPTION_MODEL: '',
      OPENAI_TTS_MODEL: 'tts-test',
      OPENAI_IMAGE_MODEL: 'image-test',
    });

    expect(probe.getLiveness()).toEqual({ service: 'worker-ai', live: true });
    await expect(probe.getReadiness()).resolves.toEqual({
      service: 'worker-ai',
      ready: false,
      checks: { provider: true, models: false, credentials: false },
    });
  });

  it('Fake Provider 不需要 OpenAI Key', async () => {
    const probe = createAiWorkerHealthProbe({ AI_PROVIDER: 'fake' });

    await expect(probe.getReadiness()).resolves.toMatchObject({
      ready: true,
      checks: { provider: true, models: true, credentials: true },
    });
  });
});
