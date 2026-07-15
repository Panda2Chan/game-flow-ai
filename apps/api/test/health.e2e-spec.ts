import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { AppModule } from '../src/app.module';

describe('API health endpoints', () => {
  let app: INestApplication;
  const requiredEnv = {
    DATABASE_URL: 'postgresql://gameflow:gameflow-local@localhost:5432/gameflow_upload_test',
    REDIS_URL: 'redis://127.0.0.1:6379',
    S3_ACCESS_KEY: 'gameflow',
    S3_BUCKET: 'gameflow-private',
    S3_ENDPOINT: 'http://127.0.0.1:9000',
    S3_SECRET_KEY: 'gameflow-local-secret',
  };

  beforeAll(async () => {
    Object.assign(process.env, requiredEnv);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('分别暴露 liveness 与 readiness', async () => {
    await request(app.getHttpServer()).get('/health/live').expect(200).expect({
      service: 'api',
      live: true,
    });
    await request(app.getHttpServer())
      .get('/health/ready')
      .expect(200)
      .expect({
        service: 'api',
        ready: true,
        checks: {
          environment: true,
          postgresql: true,
          redis: true,
          s3: true,
        },
      });
  });
});
