import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { createGameFlowDatabase } from '@gameflow/db';

@Injectable()
export class DatabaseService implements OnApplicationShutdown {
  private readonly database = createGameFlowDatabase();

  get repository() {
    return this.database.repository;
  }

  async onApplicationShutdown() {
    await this.database.disconnect();
  }
}
