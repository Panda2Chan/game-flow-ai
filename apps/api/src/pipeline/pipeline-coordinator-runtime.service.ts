import { type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';

import type { PipelineCoordinator } from './pipeline-coordinator';

export class PipelineCoordinatorRuntimeService implements OnModuleInit, OnApplicationShutdown {
  private active: Promise<unknown> | undefined;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly coordinator: PipelineCoordinator,
    private readonly intervalMs = 500,
  ) {}

  onModuleInit(): void {
    void this.tick();
    this.timer = setInterval(() => void this.tick(), this.intervalMs);
    this.timer.unref();
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    await this.active?.catch(() => undefined);
  }

  private tick(): Promise<unknown> {
    if (this.active !== undefined) return this.active;
    this.active = this.coordinator.runOnce().finally(() => {
      this.active = undefined;
    });
    void this.active.catch(() => undefined);
    return this.active;
  }
}
