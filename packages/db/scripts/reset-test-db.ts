import { PrismaClient } from '@prisma/client';

import { resetDatabaseForTests } from '../src/reset';

async function main(): Promise<void> {
  const databaseUrl = process.env.TEST_DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('TEST_DATABASE_URL is required');
  }

  const client = new PrismaClient({ datasources: { db: { url: databaseUrl } } });
  try {
    await client.$connect();
    await resetDatabaseForTests(client, databaseUrl);
  } finally {
    await client.$disconnect();
  }
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'unknown test database reset error';
  process.stderr.write(`${JSON.stringify({ event: 'database.test_reset_failed', message })}\n`);
  process.exitCode = 1;
});
