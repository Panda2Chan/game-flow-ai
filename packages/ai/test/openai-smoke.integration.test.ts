import { createOpenAiSdkClient, OpenAiProvider, type ScriptGenerationInput } from '../src';

const enabled =
  process.env.OPENAI_SMOKE_ENABLED === 'true' &&
  Boolean(process.env.OPENAI_API_KEY) &&
  Boolean(process.env.OPENAI_RESPONSES_MODEL) &&
  Boolean(process.env.OPENAI_TRANSCRIPTION_MODEL) &&
  Boolean(process.env.OPENAI_TTS_MODEL);

const run = enabled ? it : it.skip;

describe('OpenAI real provider smoke', () => {
  run(
    'uses an explicitly enabled credential and model budget',
    async () => {
      const provider = new OpenAiProvider({
        client: createOpenAiSdkClient({
          apiKey: process.env.OPENAI_API_KEY!,
          ...(process.env.OPENAI_BASE_URL === undefined || process.env.OPENAI_BASE_URL === ''
            ? {}
            : { baseURL: process.env.OPENAI_BASE_URL }),
          timeoutMs: 60_000,
          maxRetries: 0,
        }),
        models: {
          responses: process.env.OPENAI_RESPONSES_MODEL!,
          transcription: process.env.OPENAI_TRANSCRIPTION_MODEL!,
          tts: process.env.OPENAI_TTS_MODEL!,
        },
        promptVersions: {
          highlight: 'smoke-v1',
          referenceStyle: 'smoke-v1',
          script: 'smoke-v1',
          subtitle: 'smoke-v1',
          title: 'smoke-v1',
        },
        referenceStyleSchemaVersion: '1.0.0',
        voiceCatalog: {
          GF_NEUTRAL_01: 'coral',
          GF_ENERGETIC_01: 'verse',
          GF_CALM_01: 'sage',
        },
        speechResponseFormat: 'mp3',
      });
      const input: ScriptGenerationInput = {
        context: {
          sourceEvidence: [
            {
              id: 'smoke-evidence-1',
              kind: 'MEDIA_FACT',
              startMs: 0,
              endMs: 1_000,
              summary: '玩家避开一次攻击并完成反击',
            },
          ],
          referenceGuidance: null,
          userIntent: '用简洁中文说明关键判断',
        },
        targetDurationSeconds: 15,
        style: 'CONCISE',
      };

      const result = await provider.generateScript(input);
      expect(result.data.narration.length).toBeGreaterThan(0);
      expect(result.metadata.provider).toBe('openai');
    },
    60_000,
  );
});
