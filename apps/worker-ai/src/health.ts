export interface AiWorkerEnvironment {
  AI_PROVIDER?: string | undefined;
  OPENAI_API_KEY?: string | undefined;
  OPENAI_RESPONSES_MODEL?: string | undefined;
  OPENAI_TRANSCRIPTION_MODEL?: string | undefined;
  OPENAI_TTS_MODEL?: string | undefined;
  OPENAI_IMAGE_MODEL?: string | undefined;
}

export interface AiWorkerHealthProbe {
  getLiveness(): { service: 'worker-ai'; live: true };
  getReadiness(): Promise<{
    service: 'worker-ai';
    ready: boolean;
    checks: { provider: boolean; models: boolean; credentials: boolean };
  }>;
}

const isPresent = (value: string | undefined): boolean => Boolean(value?.trim());

export const createAiWorkerHealthProbe = (
  environment: AiWorkerEnvironment = process.env,
): AiWorkerHealthProbe => ({
  getLiveness: () => ({ service: 'worker-ai', live: true }),
  async getReadiness() {
    const provider = environment.AI_PROVIDER;
    const providerReady = provider === 'fake' || provider === 'openai';
    const usesOpenAi = provider === 'openai';
    const modelsReady =
      !usesOpenAi ||
      [
        environment.OPENAI_RESPONSES_MODEL,
        environment.OPENAI_TRANSCRIPTION_MODEL,
        environment.OPENAI_TTS_MODEL,
        environment.OPENAI_IMAGE_MODEL,
      ].every(isPresent);
    const credentialsReady = !usesOpenAi || isPresent(environment.OPENAI_API_KEY);
    const checks = {
      provider: providerReady,
      models: modelsReady,
      credentials: credentialsReady,
    };
    return {
      service: 'worker-ai',
      ready: Object.values(checks).every(Boolean),
      checks,
    };
  },
});
