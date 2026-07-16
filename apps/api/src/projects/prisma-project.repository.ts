import { createProjectInputSchema } from '@gameflow/contracts';
import type { GameFlowRepository, ProjectRecord } from '@gameflow/db';

import type { ProjectRepository, ProjectView } from './project.types';

const projectConfigSchema = createProjectInputSchema.omit({ name: true });

function toProjectView(record: ProjectRecord): ProjectView {
  return {
    id: record.id,
    idempotencyKey: record.idempotencyKey,
    name: record.name,
    config: projectConfigSchema.parse(record.config),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

export class PrismaProjectRepository implements ProjectRepository {
  constructor(private readonly repository: GameFlowRepository) {}

  async createProject(input: Parameters<ProjectRepository['createProject']>[0]) {
    return toProjectView(await this.repository.createProject(input));
  }

  async getProject(projectId: string) {
    const project = await this.repository.getProject(projectId);
    return project ? toProjectView(project) : null;
  }

  async listProjects() {
    const page = await this.repository.listProjects({ limit: 100 });
    return page.items.map(toProjectView);
  }
}
