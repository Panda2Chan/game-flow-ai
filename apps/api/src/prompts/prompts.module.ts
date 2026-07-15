import { Module } from '@nestjs/common';

import { DatabaseModule, DatabaseService } from '../database';
import { PromptsController } from './prompts.controller';
import { PROMPT_REPOSITORY, PromptsService } from './prompts.service';

@Module({
  imports: [DatabaseModule],
  controllers: [PromptsController],
  providers: [
    PromptsService,
    {
      provide: PROMPT_REPOSITORY,
      inject: [DatabaseService],
      useFactory: (database: DatabaseService) => database.repository,
    },
  ],
  exports: [PromptsService],
})
export class PromptsModule {}
