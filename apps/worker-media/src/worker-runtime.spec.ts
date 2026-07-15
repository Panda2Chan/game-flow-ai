import { EventEmitter } from 'node:events';

import { createObservabilityContext } from '@gameflow/observability';

import { createWorkerLogger } from './runtime-observability';
import { createWorkerRuntime } from './worker-runtime';

describe('Media worker runtime', () => {
  const createMemoryLogger = (lines: string[]) =>
    createWorkerLogger({
      service: 'worker-media',
      context: createObservabilityContext({ requestId: 'runtime-test' }),
      sink: {
        write(line) {
          lines.push(line);
        },
      },
    });

  it('reports ready and stops cleanly through its public lifecycle', async () => {
    const lines: string[] = [];
    const runtime = createWorkerRuntime({
      logger: createMemoryLogger(lines),
      service: 'worker-media',
    });

    await runtime.start();
    expect(runtime.getStatus()).toEqual({ state: 'ready' });
    expect(lines.some((line) => JSON.parse(line).event === 'worker.ready')).toBe(true);

    await runtime.shutdown('test-complete');
    expect(runtime.getStatus()).toEqual({ reason: 'test-complete', state: 'stopped' });
  });

  it('turns a termination signal into a graceful stop', async () => {
    const signals = new EventEmitter();
    const runtime = createWorkerRuntime({
      logger: createMemoryLogger([]),
      service: 'worker-media',
    });
    runtime.bindSignals(signals);
    await runtime.start();

    signals.emit('SIGTERM');
    await runtime.waitUntilStopped();

    expect(runtime.getStatus()).toEqual({ reason: 'SIGTERM', state: 'stopped' });
  });

  it('keeps the process alive while waiting and releases the handle after shutdown', async () => {
    jest.useFakeTimers();
    try {
      const runtime = createWorkerRuntime({
        logger: createMemoryLogger([]),
        service: 'worker-media',
      });
      await runtime.start();

      const stopped = runtime.waitUntilStopped();
      expect(jest.getTimerCount()).toBe(1);

      await runtime.shutdown('test-complete');
      await stopped;
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});
