import { Controller, Headers, Inject, Param, Post } from '@nestjs/common';

import { ProjectPipelineService } from './project-pipeline.service';

@Controller('v1/projects/:projectId/runs')
export class PipelineController {
  constructor(
    @Inject(ProjectPipelineService)
    private readonly projectPipeline: ProjectPipelineService,
  ) {}

  @Post()
  start(
    @Param('projectId') projectId: string,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    return this.projectPipeline.start(projectId, idempotencyKey);
  }
}
