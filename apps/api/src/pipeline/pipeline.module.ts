import { Module } from '@nestjs/common';

import { DatabaseModule, DatabaseService } from '../database';
import { PipelineController } from './pipeline.controller';
import { PROJECT_PIPELINE_REPOSITORY, ProjectPipelineService } from './project-pipeline.service';
import { PipelineService } from './pipeline.service';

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
  ],
  exports: [ProjectPipelineService],
})
export class PipelineModule {}
