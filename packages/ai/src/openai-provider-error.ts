import { ZodError } from 'zod';

export type OpenAiProviderErrorCategory =
  'RATE_LIMIT' | 'TIMEOUT' | 'TRANSIENT' | 'REFUSAL' | 'EMPTY_OUTPUT' | 'SCHEMA' | 'INPUT';

export class OpenAiProviderError extends Error {
  constructor(
    message: string,
    readonly category: OpenAiProviderErrorCategory,
    readonly retryable: boolean,
    readonly status?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'OpenAiProviderError';
  }
}

export const classifyOpenAiError = (error: unknown): OpenAiProviderError => {
  if (error instanceof OpenAiProviderError) return error;
  if (error instanceof ZodError) {
    return new OpenAiProviderError(
      'OpenAI output failed schema validation',
      'SCHEMA',
      true,
      undefined,
      { cause: error },
    );
  }
  const details = error as {
    readonly status?: number;
    readonly name?: string;
    readonly code?: string;
  };
  if (details.status === 429) {
    return new OpenAiProviderError('OpenAI rate limit exceeded', 'RATE_LIMIT', true, 429, {
      cause: error,
    });
  }
  if (
    details.name === 'APIConnectionTimeoutError' ||
    details.name === 'AbortError' ||
    details.code === 'ETIMEDOUT'
  ) {
    return new OpenAiProviderError('OpenAI request timed out', 'TIMEOUT', true, details.status, {
      cause: error,
    });
  }
  if (
    details.status === 408 ||
    details.status === 409 ||
    (details.status !== undefined && details.status >= 500)
  ) {
    return new OpenAiProviderError(
      'OpenAI request failed temporarily',
      'TRANSIENT',
      true,
      details.status,
      { cause: error },
    );
  }
  return new OpenAiProviderError('OpenAI request failed', 'INPUT', false, details.status, {
    cause: error,
  });
};
