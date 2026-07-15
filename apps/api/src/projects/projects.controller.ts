import { Body, Controller, Get, Headers, Inject, Param, Post } from '@nestjs/common';

import { ProjectsService } from './projects.service';

@Controller('v1/projects')
export class ProjectsController {
  constructor(@Inject(ProjectsService) private readonly projectsService: ProjectsService) {}

  @Post()
  create(@Headers('idempotency-key') idempotencyKey: string | undefined, @Body() body: unknown) {
    return this.projectsService.create(idempotencyKey, body);
  }

  @Get()
  async list() {
    return { items: await this.projectsService.list() };
  }

  @Get(':projectId')
  get(@Param('projectId') projectId: string) {
    return this.projectsService.get(projectId);
  }
}
