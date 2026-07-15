import { randomUUID } from 'node:crypto';

import {
  createJsonLogger,
  createObservabilityContext,
  deriveObservabilityContext,
  type JsonLoggerPort,
  type JsonLogSinkPort,
  type ObservabilityContext,
} from '@gameflow/observability';

export interface WorkerJobTracePayload {
  requestId: string;
  projectId: string;
  runId: string;
  stageRunId: string;
  jobId: string;
}

export interface WorkerLoggerOptions {
  service: 'worker-media';
  context: ObservabilityContext;
  sink: JsonLogSinkPort;
  now?: () => Date;
}

export const deriveWorkerJobContext = (payload: WorkerJobTracePayload): ObservabilityContext => {
  const request = createObservabilityContext({ requestId: payload.requestId });
  const project = deriveObservabilityContext(request, { projectId: payload.projectId });
  const run = deriveObservabilityContext(project, { runId: payload.runId });
  return deriveObservabilityContext(run, {
    stageRunId: payload.stageRunId,
    jobId: payload.jobId,
  });
};

export const createWorkerLogger = (options: WorkerLoggerOptions): JsonLoggerPort =>
  createJsonLogger({
    sink: options.sink,
    context: options.context,
    ...(options.now === undefined ? {} : { now: options.now }),
  });

export const createWorkerProcessLogger = (): JsonLoggerPort =>
  createWorkerLogger({
    service: 'worker-media',
    context: createObservabilityContext({ requestId: `worker-media-${randomUUID()}` }),
    sink: {
      write(serializedEntry) {
        process.stdout.write(`${serializedEntry}\n`);
      },
    },
  });
