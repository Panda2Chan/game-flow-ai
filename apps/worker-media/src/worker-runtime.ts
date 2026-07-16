import type { JsonLoggerPort } from '@gameflow/observability';

import { createWorkerProcessLogger } from './runtime-observability';

export type SignalSource = {
  off(event: NodeJS.Signals, listener: () => void): unknown;
  on(event: NodeJS.Signals, listener: () => void): unknown;
};

export type WorkerStatus =
  | { state: 'created' | 'ready' | 'starting' }
  | { reason: string; state: 'failed' | 'stopped' | 'stopping' };

export type WorkerRuntimeOptions = {
  logger?: JsonLoggerPort;
  onStart?: () => Promise<void> | void;
  onStop?: (reason: string) => Promise<void> | void;
  service: 'worker-media';
};

export type WorkerRuntime = {
  bindSignals(source: SignalSource): () => void;
  getStatus(): WorkerStatus;
  shutdown(reason: string): Promise<void>;
  start(): Promise<void>;
  waitUntilStopped(): Promise<void>;
};

const handledSignals: readonly NodeJS.Signals[] = ['SIGINT', 'SIGTERM'];

const errorName = (error: unknown): string =>
  error instanceof Error && error.name.trim().length > 0 ? error.name : 'UnknownError';

export function createWorkerRuntime(options: WorkerRuntimeOptions): WorkerRuntime {
  const logger = options.logger ?? createWorkerProcessLogger();
  let state: WorkerStatus = { state: 'created' };
  let shutdownPromise: Promise<void> | undefined;
  let signalCleanup: (() => void) | undefined;
  let keepAliveHandle: ReturnType<typeof setInterval> | undefined;
  let resolveStopped: () => void = () => undefined;
  const stopped = new Promise<void>((resolve) => {
    resolveStopped = resolve;
  });

  const shutdown = async (reason: string): Promise<void> => {
    if (state.state === 'stopped') return;
    if (shutdownPromise) return shutdownPromise;

    state = { reason, state: 'stopping' };
    shutdownPromise = (async () => {
      try {
        await options.onStop?.(reason);
        state = { reason, state: 'stopped' };
        await logger.info('worker.stopped', { service: options.service, reason });
      } catch (error) {
        state = { reason, state: 'failed' };
        await logger.error('worker.stop_failed', {
          service: options.service,
          reason,
          errorName: errorName(error),
        });
        throw error;
      } finally {
        signalCleanup?.();
        resolveStopped();
      }
    })();
    return shutdownPromise;
  };

  return {
    bindSignals(source) {
      signalCleanup?.();
      const listeners = handledSignals.map((signal) => {
        const listener = (): void => {
          void shutdown(signal).catch(() => undefined);
        };
        source.on(signal, listener);
        return { listener, signal };
      });
      signalCleanup = () => {
        for (const { listener, signal } of listeners) source.off(signal, listener);
        signalCleanup = undefined;
      };
      return signalCleanup;
    },
    getStatus: () => state,
    shutdown,
    async start() {
      if (state.state !== 'created') return;
      state = { state: 'starting' };
      try {
        await options.onStart?.();
        state = { state: 'ready' };
        await logger.info('worker.ready', { service: options.service });
      } catch (error) {
        state = { reason: 'startup-failed', state: 'failed' };
        await logger.error('worker.start_failed', {
          service: options.service,
          errorName: errorName(error),
        });
        resolveStopped();
        throw error;
      }
    },
    waitUntilStopped() {
      keepAliveHandle ??= setInterval(() => undefined, 60_000);
      return stopped.finally(() => {
        if (keepAliveHandle !== undefined) {
          clearInterval(keepAliveHandle);
          keepAliveHandle = undefined;
        }
      });
    },
  };
}
