import type { JsonLoggerPort } from '@gameflow/observability';

import { createAiWorkerHealthProbe } from './health';
import { createAiWorkerApplication } from './ai-worker-application';
import { createWorkerProcessLogger } from './runtime-observability';
import { createWorkerRuntime } from './worker-runtime';

async function bootstrap(logger: JsonLoggerPort): Promise<void> {
  const health = createAiWorkerHealthProbe(process.env);
  const application = createAiWorkerApplication();
  const runtime = createWorkerRuntime({
    service: 'worker-ai',
    logger,
    onStart: async () => {
      await application.start();
      const readiness = await health.getReadiness();
      await logger.info('worker.readiness.checked', readiness);
    },
    onStop: () => application.close(),
  });
  runtime.bindSignals(process);
  await runtime.start();
  await runtime.waitUntilStopped();
}

const logger = createWorkerProcessLogger();
void bootstrap(logger).catch(async (error: unknown) => {
  try {
    await logger.error('worker.fatal', {
      service: 'worker-ai',
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
  } finally {
    process.exitCode = 1;
  }
});
