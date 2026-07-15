import OpenAI, { toFile } from 'openai';
import { zodTextFormat } from 'openai/helpers/zod';
import type { z } from 'zod';

export interface OpenAiUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

export interface OpenAiStructuredImage {
  readonly mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  readonly bytes: Uint8Array;
  readonly detail: 'low' | 'high' | 'auto';
}

export interface OpenAiStructuredRequest {
  readonly model: string;
  readonly schemaName: string;
  readonly schema: z.ZodType;
  readonly systemPrompt: string;
  readonly userText: string;
  readonly images: readonly OpenAiStructuredImage[];
}

export interface OpenAiStructuredResult {
  readonly parsed: unknown | null;
  readonly refusal?: string;
  readonly usage: OpenAiUsage;
}

export interface OpenAiTranscriptionRequest {
  readonly model: string;
  readonly bytes: Uint8Array;
  readonly filename: string;
  readonly contentType: string;
  readonly durationMs: number;
  readonly language: 'zh' | 'en' | 'auto';
}

export interface OpenAiTranscriptionResult {
  readonly language: string;
  readonly segments: readonly {
    readonly startSeconds: number;
    readonly endSeconds: number;
    readonly text: string;
  }[];
  readonly usageSeconds?: number;
}

export interface OpenAiSpeechRequest {
  readonly model: string;
  readonly voice: string;
  readonly input: string;
  readonly instructions: string;
  readonly speed: number;
  readonly responseFormat: 'wav' | 'mp3';
}

export interface OpenAiImageRequest {
  readonly model: string;
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  readonly outputFormat: 'png';
}

export interface OpenAiImageResult {
  readonly bytes: Uint8Array;
  readonly contentType: 'image/png';
  readonly usage: OpenAiUsage;
}

export interface OpenAiClientPort {
  parseStructured(request: OpenAiStructuredRequest): Promise<OpenAiStructuredResult>;
  transcribe(request: OpenAiTranscriptionRequest): Promise<OpenAiTranscriptionResult>;
  synthesizeSpeech(request: OpenAiSpeechRequest): Promise<{ readonly bytes: Uint8Array }>;
  generateImage(request: OpenAiImageRequest): Promise<OpenAiImageResult>;
}

export interface CreateOpenAiSdkClientOptions {
  readonly apiKey: string;
  readonly baseURL?: string;
  readonly timeoutMs: number;
  readonly maxRetries: number;
}

const firstRefusal = (
  response: Awaited<ReturnType<OpenAI['responses']['parse']>>,
): string | undefined => {
  for (const item of response.output) {
    if (item.type !== 'message') continue;
    for (const content of item.content) {
      if (content.type === 'refusal') return content.refusal;
    }
  }
  return undefined;
};

const roundImageEdge = (value: number): number =>
  Math.min(3_840, Math.max(320, Math.round(value / 16) * 16));

const imageSize = (request: OpenAiImageRequest): string => {
  if (request.model.startsWith('gpt-image-2')) {
    return `${roundImageEdge(request.width)}x${roundImageEdge(request.height)}`;
  }
  if (request.width === request.height) return '1024x1024';
  return request.width > request.height ? '1536x1024' : '1024x1536';
};

export class OpenAiSdkClient implements OpenAiClientPort {
  constructor(private readonly client: OpenAI) {}

  async parseStructured(request: OpenAiStructuredRequest): Promise<OpenAiStructuredResult> {
    const userContent = [
      { type: 'input_text' as const, text: request.userText },
      ...request.images.map((image) => ({
        type: 'input_image' as const,
        detail: image.detail,
        image_url: `data:${image.mimeType};base64,${Buffer.from(image.bytes).toString('base64')}`,
      })),
    ];
    const response = await this.client.responses.parse({
      model: request.model,
      store: false,
      input: [
        { role: 'system', content: request.systemPrompt },
        { role: 'user', content: userContent },
      ],
      text: { format: zodTextFormat(request.schema, request.schemaName) },
    });
    const refusal = firstRefusal(response);
    return {
      parsed: response.output_parsed,
      ...(refusal === undefined ? {} : { refusal }),
      usage: {
        ...(response.usage === undefined ? {} : { inputTokens: response.usage.input_tokens }),
        ...(response.usage === undefined ? {} : { outputTokens: response.usage.output_tokens }),
      },
    };
  }

  async transcribe(request: OpenAiTranscriptionRequest): Promise<OpenAiTranscriptionResult> {
    const file = await toFile(request.bytes, request.filename, { type: request.contentType });
    const response = await this.client.audio.transcriptions.create({
      file,
      model: request.model,
      response_format: 'verbose_json',
      timestamp_granularities: ['segment'],
      ...(request.language === 'auto' ? {} : { language: request.language }),
    });
    const segments =
      response.segments?.map((segment) => ({
        startSeconds: segment.start,
        endSeconds: segment.end,
        text: segment.text,
      })) ??
      (response.text.trim().length === 0
        ? []
        : [
            {
              startSeconds: 0,
              endSeconds: request.durationMs / 1_000,
              text: response.text,
            },
          ]);
    return {
      language: response.language,
      segments,
      ...(response.usage?.seconds === undefined ? {} : { usageSeconds: response.usage.seconds }),
    };
  }

  async synthesizeSpeech(request: OpenAiSpeechRequest): Promise<{ readonly bytes: Uint8Array }> {
    const response = await this.client.audio.speech.create({
      model: request.model,
      voice: request.voice,
      input: request.input,
      instructions: request.instructions,
      speed: request.speed,
      response_format: request.responseFormat,
    });
    return { bytes: new Uint8Array(await response.arrayBuffer()) };
  }

  async generateImage(request: OpenAiImageRequest): Promise<OpenAiImageResult> {
    const response = await this.client.images.generate({
      model: request.model,
      prompt: request.prompt,
      n: 1,
      background: 'opaque',
      output_format: request.outputFormat,
      quality: 'medium',
      size: imageSize(request),
    });
    const encoded = response.data?.[0]?.b64_json;
    if (encoded === undefined || encoded.length === 0) {
      throw new Error('OpenAI image response did not contain base64 image data');
    }
    return {
      bytes: new Uint8Array(Buffer.from(encoded, 'base64')),
      contentType: 'image/png',
      usage: {
        ...(response.usage === undefined ? {} : { inputTokens: response.usage.input_tokens }),
        ...(response.usage === undefined ? {} : { outputTokens: response.usage.output_tokens }),
      },
    };
  }
}

export const createOpenAiSdkClient = (options: CreateOpenAiSdkClientOptions): OpenAiClientPort =>
  new OpenAiSdkClient(
    new OpenAI({
      apiKey: options.apiKey,
      ...(options.baseURL === undefined ? {} : { baseURL: options.baseURL }),
      timeout: options.timeoutMs,
      maxRetries: options.maxRetries,
    }),
  );
