import type { JsonLoggerPort } from '@gameflow/observability';

import { createMediaWorkerHealthProbe } from './health';
import { createWorkerProcessLogger } from './runtime-observability';
import { createWorkerRuntime } from './worker-runtime';

async function bootstrap(logger: JsonLoggerPort): Promise<void> {
  const health = createMediaWorkerHealthProbe();
  const runtime = createWorkerRuntime({
    service: 'worker-media',
    logger,
    onStart: async () => {
      const readiness = await health.getReadiness();
      await logger.info('worker.readiness.checked', readiness);
    },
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
