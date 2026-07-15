import { Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';

import { ProjectPipelineService } from './project-pipeline.service';
import { PipelineQueryService } from './pipeline-query.service';

@Controller('v1/projects/:projectId/runs')
export class PipelineController {
  constructor(
    @Inject(ProjectPipelineService)
    private readonly projectPipeline: ProjectPipelineService,
    @Inject(PipelineQueryService)
    private readonly pipelineQuery: PipelineQueryService,
  ) {}

  @Post()
  start(
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.projectPipeline.start(projectId, idempotencyKey);
  }

  @Get(':runId')
  get(@Param('projectId') projectId: string, @Param('runId') runId: string) {
    return this.pipelineQuery.get(projectId, runId);
  }
}
