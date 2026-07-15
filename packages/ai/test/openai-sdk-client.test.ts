import type OpenAI from 'openai';
import { z } from 'zod';

import { createOpenAiSdkClient, OpenAiSdkClient } from '../src';

describe('OpenAiSdkClient official SDK mapping', () => {
  it('sends SDK requests through an explicitly configured base URL', async () => {
    const fetchMock = jest.fn(
      async () =>
        new Response(
          JSON.stringify({
            language: 'zh',
            text: '测试',
            duration: 1,
            segments: [{ start: 0, end: 1, text: '测试' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as typeof fetch;

    try {
      const client = createOpenAiSdkClient({
        apiKey: 'test-key',
        baseURL: 'https://ccswitch.example.test/v1',
        timeoutMs: 1_000,
        maxRetries: 0,
      });

      await client.transcribe({
        model: 'transcription-model-injected',
        bytes: new Uint8Array([1, 2]),
        filename: 'chunk.wav',
        contentType: 'audio/wav',
        durationMs: 1_000,
        language: 'zh',
      });

      expect(fetchMock).toHaveBeenCalledWith(
        'https://ccswitch.example.test/v1/audio/transcriptions',
        expect.any(Object),
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('uses responses.parse with zodTextFormat and private data URLs', async () => {
    const parse = jest.fn(async () => ({
      output_parsed: { value: 'ok' },
      output: [],
      usage: { input_tokens: 10, output_tokens: 4 },
    }));
    const client = new OpenAiSdkClient({ responses: { parse } } as unknown as OpenAI);

    const result = await client.parseStructured({
      model: 'responses-model-injected',
      schemaName: 'recorded_schema',
      schema: z.object({ value: z.string() }).strict(),
      systemPrompt: 'system boundary',
      userText: 'user input',
      images: [
        {
          mimeType: 'image/jpeg',
          bytes: new Uint8Array([1, 2, 3]),
          detail: 'low',
        },
      ],
    });

    expect(parse).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'responses-model-injected',
        store: false,
        text: {
          format: expect.objectContaining({
            type: 'json_schema',
            name: 'recorded_schema',
            strict: true,
          }),
        },
      }),
    );
    const body = parse.mock.calls[0]?.[0] as {
      input: Array<{ content: string | Array<{ image_url?: string }> }>;
    };
    expect(body.input[1]?.content[1]?.image_url).toBe('data:image/jpeg;base64,AQID');
    expect(result).toEqual({
      parsed: { value: 'ok' },
      usage: { inputTokens: 10, outputTokens: 4 },
    });
  });

  it('maps transcription, speech and image methods without changing injected models', async () => {
    const transcriptionCreate = jest.fn(async () => ({
      language: 'zh',
      text: '测试',
      duration: 1,
      segments: [
        {
          id: 0,
          start: 0,
          end: 1,
          text: '测试',
          avg_logprob: -0.1,
          compression_ratio: 1,
          no_speech_prob: 0,
          seek: 0,
          temperature: 0,
          tokens: [],
        },
      ],
      usage: { type: 'duration', seconds: 1 },
    }));
    const speechCreate = jest.fn(async () => ({
      arrayBuffer: async () => new Uint8Array([7, 8]).buffer,
    }));
    const imageGenerate = jest.fn(async () => ({
      data: [{ b64_json: Buffer.from([9, 10]).toString('base64') }],
      usage: { input_tokens: 11, output_tokens: 22 },
    }));
    const client = new OpenAiSdkClient({
      audio: {
        transcriptions: { create: transcriptionCreate },
        speech: { create: speechCreate },
      },
      images: { generate: imageGenerate },
    } as unknown as OpenAI);

    const transcription = await client.transcribe({
      model: 'transcription-model-injected',
      bytes: new Uint8Array([1, 2]),
      filename: 'chunk.wav',
      contentType: 'audio/wav',
      durationMs: 1_000,
      language: 'zh',
    });
    const speech = await client.synthesizeSpeech({
      model: 'tts-model-injected',
      voice: 'coral',
      input: '测试',
      instructions: 'calm delivery',
      speed: 1,
      responseFormat: 'wav',
    });
    const image = await client.generateImage({
      model: 'gpt-image-2',
      prompt: 'no text',
      width: 1_080,
      height: 1_920,
      outputFormat: 'png',
    });

    expect(transcriptionCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'transcription-model-injected',
        response_format: 'verbose_json',
        timestamp_granularities: ['segment'],
      }),
    );
    expect(transcription.segments).toEqual([{ startSeconds: 0, endSeconds: 1, text: '测试' }]);
    expect(speechCreate).toHaveBeenCalledWith(
      expect.objectContaining({ model: 'tts-model-injected', response_format: 'wav' }),
    );
    expect(speech.bytes).toEqual(new Uint8Array([7, 8]));
    expect(imageGenerate).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-image-2',
        output_format: 'png',
        size: '1088x1920',
      }),
    );
    expect(image).toEqual({
      bytes: new Uint8Array([9, 10]),
      contentType: 'image/png',
      usage: { inputTokens: 11, outputTokens: 22 },
    });
  });
});
