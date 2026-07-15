import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createProjectInputSchema } from '@gameflow/contracts';

import { PROJECT_REPOSITORY, type ProjectRepository, type ProjectView } from './project.types';

@Injectable()
export class ProjectsService {
  constructor(
    @Inject(PROJECT_REPOSITORY)
    private readonly repository: ProjectRepository,
  ) {}

  async create(idempotencyKey: string | undefined, body: unknown): Promise<ProjectView> {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required');
    }

    const result = createProjectInputSchema.safeParse(body);
    if (!result.success) {
      throw new BadRequestException({
        code: 'PROJECT_CONFIG_INVALID',
        issues: result.error.issues.map((issue) => ({
          path: issue.path.join('.'),
          message: issue.message,
        })),
      });
    }

    const { name, ...config } = result.data;
    return this.repository.createProject({
      name,
      config,
      idempotencyKey: idempotencyKey.trim(),
    });
  }

  async list(): Promise<ProjectView[]> {
    return this.repository.listProjects();
  }

  async get(projectId: string): Promise<ProjectView> {
    const project = await this.repository.getProject(projectId);
    if (!project) {
      throw new NotFoundException('Project not found');
    }
    return project;
  }
}
