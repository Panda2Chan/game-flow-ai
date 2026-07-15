import { randomUUID } from 'node:crypto';

import { Module } from '@nestjs/common';
import { parseEnv, type AppEnv } from '@gameflow/config';
import { S3StorageAdapter } from '@gameflow/storage';

import { DatabaseModule, DatabaseService } from '../database';
import { DbUploadRepositoryAdapter } from './db-upload-repository.adapter';
import { UploadsController } from './uploads.controller';
import {
  UPLOAD_CLOCK,
  UPLOAD_ID_GENERATOR,
  UPLOAD_POLICY,
  UPLOAD_REPOSITORY,
  UPLOAD_STORAGE,
} from './uploads.ports';
import { UploadsService } from './uploads.service';

const UPLOAD_ENV = Symbol('UPLOAD_ENV');

@Module({
  imports: [DatabaseModule],
  controllers: [UploadsController],
  providers: [
    UploadsService,
    {
      provide: UPLOAD_ENV,
      useFactory: (): AppEnv => parseEnv(process.env),
    },
    {
      provide: UPLOAD_REPOSITORY,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new DbUploadRepositoryAdapter(database.repository),
    },
    {
      provide: UPLOAD_STORAGE,
      inject: [UPLOAD_ENV],
      useFactory: (env: AppEnv) =>
        new S3StorageAdapter({
          credentials: {
            accessKeyId: env.S3_ACCESS_KEY,
            secretAccessKey: env.S3_SECRET_KEY,
          },
          endpoint: env.S3_ENDPOINT,
          ...(env.S3_PUBLIC_ENDPOINT === undefined
            ? {}
            : { publicEndpoint: env.S3_PUBLIC_ENDPOINT }),
          forcePathStyle: env.S3_FORCE_PATH_STYLE,
          region: env.S3_REGION,
        }),
    },
    {
      provide: UPLOAD_POLICY,
      inject: [UPLOAD_ENV],
      useFactory: (env: AppEnv) => ({
        bucket: env.S3_BUCKET,
        multipartPartSizeBytes: env.MULTIPART_PART_SIZE_BYTES,
        referenceMaxBytes: env.REFERENCE_MAX_BYTES,
        sessionTtlSeconds: env.TEMP_RETENTION_HOURS * 3_600,
        signedUrlTtlSeconds: env.SIGNED_URL_TTL_SECONDS,
        sourceMaxBytes: env.SOURCE_MAX_BYTES,
      }),
    },
    {
      provide: UPLOAD_CLOCK,
      useValue: { now: () => new Date() },
    },
    {
      provide: UPLOAD_ID_GENERATOR,
      useValue: { next: () => randomUUID() },
    },
  ],
  exports: [UploadsService],
})
export class UploadsModule {}
