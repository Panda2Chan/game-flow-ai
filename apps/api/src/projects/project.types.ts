export type ProjectConfig = {
  targetDurationsSeconds: (15 | 30 | 45 | 60)[];
  scriptStyle: 'ENERGETIC' | 'TACTICAL' | 'HUMOROUS' | 'STORYTELLING' | 'CONCISE';
  maxVariants: number;
};

export type ProjectView = {
  id: string;
  idempotencyKey: string;
  name: string;
  config: ProjectConfig;
  createdAt: Date;
  updatedAt: Date;
};

export interface ProjectRepository {
  createProject(input: {
    config: ProjectConfig;
    idempotencyKey: string;
    name: string;
  }): Promise<ProjectView>;
  getProject(projectId: string): Promise<ProjectView | null>;
  listProjects(): Promise<ProjectView[]>;
}

export const PROJECT_REPOSITORY = Symbol('PROJECT_REPOSITORY');
