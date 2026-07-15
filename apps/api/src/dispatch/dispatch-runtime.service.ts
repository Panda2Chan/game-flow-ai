import { Injectable, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';

export interface DispatchLoop {
  close(): Promise<void>;
  dispatchOnce(): Promise<unknown>;
}

export interface DispatchRuntimeOptions {
  intervalMs: number;
}

@Injectable()
export class DispatchRuntimeService implements OnModuleInit, OnApplicationShutdown {
  private activeTick: Promise<void> | undefined;
  private closePromise: Promise<void> | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly dispatcher: DispatchLoop,
    private readonly options: DispatchRuntimeOptions,
  ) {
    if (!Number.isInteger(options.intervalMs) || options.intervalMs < 10) {
      throw new Error('Dispatch interval must be an integer of at least 10ms');
    }
  }

  onModuleInit(): void {
    if (this.timer !== undefined) return;
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.options.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.closePromise !== undefined) return this.closePromise;
    this.closePromise = (async () => {
      if (this.timer !== undefined) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
      await this.activeTick?.catch(() => undefined);
      await this.dispatcher.close();
    })();
    return this.closePromise;
  }

  private tick(): Promise<void> {
    if (this.activeTick !== undefined) return this.activeTick;
    const operation = this.dispatcher.dispatchOnce().then(() => undefined);
    this.activeTick = operation.finally(() => {
      this.activeTick = undefined;
    });
    void this.activeTick.catch(() => undefined);
    return this.activeTick;
  }
}
