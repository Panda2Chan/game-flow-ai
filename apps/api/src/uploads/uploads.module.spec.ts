import { Test } from '@nestjs/testing';

import { UPLOAD_REPOSITORY, UPLOAD_STORAGE } from './uploads.ports';
import { UploadsModule } from './uploads.module';

describe('UploadsModule', () => {
  const requiredEnv = {
    DATABASE_URL: 'postgresql://gameflow:gameflow-local@localhost:5432/gameflow_upload_test',
    REDIS_URL: 'redis://127.0.0.1:6379',
    S3_ACCESS_KEY: 'gameflow',
    S3_BUCKET: 'gameflow-private',
    S3_ENDPOINT: 'http://127.0.0.1:9000',
    S3_SECRET_KEY: 'gameflow-local-secret',
  };
  const previous = new Map<string, string | undefined>();

  beforeAll(() => {
    for (const [key, value] of Object.entries(requiredEnv)) {
      previous.set(key, process.env[key]);
      process.env[key] = value;
    }
  });

  afterAll(() => {
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('provides production repository and storage adapters', async () => {
    const module = await Test.createTestingModule({ imports: [UploadsModule] }).compile();

    expect(module.get(UPLOAD_REPOSITORY)).toBeDefined();
    expect(module.get(UPLOAD_STORAGE)).toBeDefined();

    await module.close();
  });
});
