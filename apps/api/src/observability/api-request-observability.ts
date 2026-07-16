import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import {
  createJsonLogger,
  createObservabilityContext,
  type JsonLogSinkPort,
  type ObservabilityContext,
} from '@gameflow/observability';

export interface ApiRequestLike {
  headers: Readonly<Record<string, string | string[] | undefined>>;
  method: string;
  originalUrl: string;
}

export interface ApiResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): void;
  on(event: 'finish', listener: () => void): unknown;
}

export type ApiRequestMiddleware = (
  request: ApiRequestLike,
  response: ApiResponseLike,
  next: () => void,
) => void;

export interface ApiRequestObservabilityOptions {
  contextStore: ApiRequestContextStore;
  sink: JsonLogSinkPort;
  requestIdFactory?: () => string;
  now?: () => Date;
}

export class ApiRequestContextStore {
  private readonly storage = new AsyncLocalStorage<ObservabilityContext>();

  get(): ObservabilityContext | undefined {
    return this.storage.getStore();
  }

  run(context: ObservabilityContext, callback: () => void): void {
    this.storage.run(context, callback);
  }
}

export const apiRequestContextStore = new ApiRequestContextStore();

const headerValue = (value: string | string[] | undefined): string | undefined =>
  Array.isArray(value) ? value[0] : value;

const resolveRequestContext = (
  candidate: string | undefined,
  requestIdFactory: () => string,
): ObservabilityContext => {
  if (candidate !== undefined) {
    try {
      return createObservabilityContext({ requestId: candidate });
    } catch {
      // Invalid client identifiers are replaced, never echoed.
    }
  }
  return createObservabilityContext({ requestId: requestIdFactory() });
};

export const createApiRequestMiddleware = (
  options: ApiRequestObservabilityOptions,
): ApiRequestMiddleware => {
  const requestIdFactory = options.requestIdFactory ?? randomUUID;

  return (request, response, next) => {
    const context = resolveRequestContext(
      headerValue(request.headers['x-request-id']),
      requestIdFactory,
    );
    response.setHeader('x-request-id', context.requestId);
    const logger = createJsonLogger({
      sink: options.sink,
      context,
      ...(options.now === undefined ? {} : { now: options.now }),
    });
    const startedAt = (options.now?.() ?? new Date()).getTime();
    const queryIndex = request.originalUrl.indexOf('?');
    const safePath =
      queryIndex === -1
        ? request.originalUrl
        : `${request.originalUrl.slice(0, queryIndex)}?[REDACTED_QUERY]`;

    void logger.info('http.request.started', {
      method: request.method,
      path: safePath,
    });
    response.on('finish', () => {
      const durationMs = Math.max(0, (options.now?.() ?? new Date()).getTime() - startedAt);
      const event = response.statusCode >= 500 ? 'http.request.failed' : 'http.request.completed';
      void logger.info(event, {
        method: request.method,
        path: safePath,
        statusCode: response.statusCode,
        durationMs,
      });
    });
    options.contextStore.run(context, next);
  };
};

export const stdoutJsonLogSink: JsonLogSinkPort = {
  write(serializedEntry) {
    process.stdout.write(`${serializedEntry}\n`);
  },
};
