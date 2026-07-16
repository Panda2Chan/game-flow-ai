import { randomUUID } from 'node:crypto';

import { NestFactory } from '@nestjs/core';
import { createJsonLogger, createObservabilityContext } from '@gameflow/observability';

import { AppModule } from './app.module';
import {
  apiRequestContextStore,
  createApiRequestMiddleware,
  stdoutJsonLogSink,
} from './observability/api-request-observability';

const processLogger = createJsonLogger({
  sink: stdoutJsonLogSink,
  context: createObservabilityContext({ requestId: `api-startup-${randomUUID()}` }),
});

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { logger: false });
  app.enableShutdownHooks();
  app.use(
    createApiRequestMiddleware({
      contextStore: apiRequestContextStore,
      sink: stdoutJsonLogSink,
    }),
  );

  const port = Number(process.env.API_PORT ?? 3001);
  await app.listen(port, '0.0.0.0');
  await processLogger.info('api.ready', { service: 'api', port });
}

void bootstrap().catch(async (error: unknown) => {
  try {
    await processLogger.error('api.fatal', {
      service: 'api',
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
  } finally {
    process.exitCode = 1;
  }
});
