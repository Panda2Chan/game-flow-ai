import { Module } from '@nestjs/common';
import { parseEnv } from '@gameflow/config';
import { S3StorageAdapter } from '@gameflow/storage';

import { DatabaseModule, DatabaseService } from '../database';
import { PipelineController } from './pipeline.controller';
import { PipelineCoordinator } from './pipeline-coordinator';
import { PipelineCoordinatorRuntimeService } from './pipeline-coordinator-runtime.service';
import { PROJECT_PIPELINE_REPOSITORY, ProjectPipelineService } from './project-pipeline.service';
import { PipelineService } from './pipeline.service';
import { PipelineQueryService } from './pipeline-query.service';

@Module({
  imports: [DatabaseModule],
  controllers: [PipelineController],
  providers: [
    {
      provide: PipelineService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new PipelineService(database.repository),
    },
    {
      provide: PROJECT_PIPELINE_REPOSITORY,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => database.repository,
    },
    ProjectPipelineService,
    {
      provide: PipelineQueryService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => {
        const env = parseEnv(process.env);
        return new PipelineQueryService(
          database.repository,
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
          env.SIGNED_URL_TTL_SECONDS,
        );
      },
    },
    {
      provide: PipelineCoordinatorRuntimeService,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) =>
        new PipelineCoordinatorRuntimeService(new PipelineCoordinator(database.repository)),
    },
  ],
  exports: [ProjectPipelineService],
})
export class PipelineModule {}
