import { PrismaClient } from '@prisma/client';

import { PrismaGameFlowRepository, type GameFlowRepository } from './repository';
import { resetDatabaseForTests } from './reset';

export type CreateGameFlowDatabaseOptions = {
  databaseUrl?: string;
};

export type GameFlowDatabase = {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  repository: GameFlowRepository;
  resetForTests(): Promise<void>;
};

export function createGameFlowDatabase(
  options: CreateGameFlowDatabaseOptions = {},
): GameFlowDatabase {
  const client = options.databaseUrl
    ? new PrismaClient({ datasources: { db: { url: options.databaseUrl } } })
    : new PrismaClient();
  const databaseUrl =
    options.databaseUrl ?? process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;

  return {
    connect: () => client.$connect(),
    disconnect: () => client.$disconnect(),
    repository: new PrismaGameFlowRepository(client),
    async resetForTests() {
      if (!databaseUrl) {
        throw new Error('DATABASE_URL or TEST_DATABASE_URL is required to reset tests');
      }
      await resetDatabaseForTests(client, databaseUrl);
    },
  };
}
