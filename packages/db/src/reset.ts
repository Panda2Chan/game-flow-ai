import type { PrismaClient } from '@prisma/client';

import { RepositoryValidationError } from './errors';

type DatabaseTable = { tablename: string };

function hasExplicitTestToken(value: string): boolean {
  return value
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .includes('test');
}

function assertTestDatabase(databaseUrl: string): void {
  const parsed = new URL(databaseUrl);
  const databaseName = parsed.pathname.replace(/^\//, '');
  const schemaName = parsed.searchParams.get('schema') ?? 'public';

  if (!hasExplicitTestToken(databaseName) && !hasExplicitTestToken(schemaName)) {
    throw new RepositoryValidationError(
      "Refusing to reset a database whose database or schema name does not contain 'test'",
    );
  }
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

export async function resetDatabaseForTests(
  client: PrismaClient,
  databaseUrl: string,
): Promise<void> {
  assertTestDatabase(databaseUrl);
  const tables = await client.$queryRaw<DatabaseTable[]>`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = current_schema()
      AND tablename <> '_prisma_migrations'
    ORDER BY tablename
  `;

  if (tables.length === 0) {
    return;
  }

  const identifiers = tables.map(({ tablename }) => quoteIdentifier(tablename)).join(', ');
  await client.$executeRawUnsafe(`TRUNCATE TABLE ${identifiers} RESTART IDENTITY CASCADE`);
}
