import { Module } from '@nestjs/common';

import { DatabaseModule, DatabaseService } from '../database';
import { PrismaProjectRepository } from './prisma-project.repository';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { PROJECT_REPOSITORY } from './project.types';

@Module({
  imports: [DatabaseModule],
  controllers: [ProjectsController],
  providers: [
    ProjectsService,
    {
      provide: PROJECT_REPOSITORY,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => new PrismaProjectRepository(database.repository),
    },
  ],
})
export class ProjectsModule {}
