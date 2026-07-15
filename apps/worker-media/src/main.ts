import type { JsonLoggerPort } from '@gameflow/observability';

import { createMediaWorkerHealthProbe } from './health';
import { createMediaWorkerApplication } from './media-worker-application';
import { createWorkerProcessLogger } from './runtime-observability';
import { createWorkerRuntime } from './worker-runtime';

async function bootstrap(logger: JsonLoggerPort): Promise<void> {
  const health = createMediaWorkerHealthProbe();
  const application = createMediaWorkerApplication();
  const runtime = createWorkerRuntime({
    service: 'worker-media',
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
      service: 'worker-media',
      errorName: error instanceof Error ? error.name : 'UnknownError',
    });
  } finally {
    process.exitCode = 1;
  }
});
