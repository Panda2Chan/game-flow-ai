import { DispatchRuntimeService } from './dispatch-runtime.service';

describe('DispatchRuntimeService', () => {
  it('dispatches immediately, does not overlap ticks, and closes once', async () => {
    jest.useFakeTimers();
    let releaseFirst: (() => void) | undefined;
    const firstRun = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const dispatcher = {
      close: jest.fn(async () => undefined),
      dispatchOnce: jest
        .fn()
        .mockImplementationOnce(async () => firstRun)
        .mockResolvedValue({ claimed: 0, dispatched: 0, failed: 0 }),
    };
    const runtime = new DispatchRuntimeService(dispatcher, { intervalMs: 100 });

    runtime.onModuleInit();
    await Promise.resolve();
    expect(dispatcher.dispatchOnce).toHaveBeenCalledTimes(1);

    await jest.advanceTimersByTimeAsync(300);
    expect(dispatcher.dispatchOnce).toHaveBeenCalledTimes(1);

    releaseFirst?.();
    await firstRun;
    await jest.advanceTimersByTimeAsync(100);
    expect(dispatcher.dispatchOnce).toHaveBeenCalledTimes(2);

    await runtime.onApplicationShutdown();
    await runtime.onApplicationShutdown();
    expect(dispatcher.close).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });
});
