import { createGameFlowDatabase, RepositoryValidationError, type GameFlowDatabase } from '../src';

describe('test database reset guard', () => {
  let database: GameFlowDatabase;

  afterEach(async () => {
    await database.disconnect();
  });

  it('rejects a database URL that is not explicitly named as a test database', async () => {
    database = createGameFlowDatabase({
      databaseUrl: 'postgresql://gameflow:local@localhost:5432/gameflow',
    });

    await expect(database.resetForTests()).rejects.toBeInstanceOf(RepositoryValidationError);
  });

  it('does not accept an incidental test substring as a safety marker', async () => {
    database = createGameFlowDatabase({
      databaseUrl: 'postgresql://gameflow:local@localhost:5432/latest',
    });

    await expect(database.resetForTests()).rejects.toBeInstanceOf(RepositoryValidationError);
  });
});
