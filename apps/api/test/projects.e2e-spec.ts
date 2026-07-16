import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';

import { PROJECT_REPOSITORY, ProjectsController, ProjectsService } from '../src/projects';
import type { ProjectRepository, ProjectView } from '../src/projects';

class InMemoryProjectRepository implements ProjectRepository {
  private readonly projects = new Map<string, ProjectView>();
  private readonly idempotency = new Map<string, string>();

  async createProject(input: {
    config: ProjectView['config'];
    idempotencyKey: string;
    name: string;
  }): Promise<ProjectView> {
    const existingId = this.idempotency.get(input.idempotencyKey);
    if (existingId) return this.projects.get(existingId)!;

    const now = new Date('2026-07-15T08:00:00.000Z');
    const project: ProjectView = {
      id: `project-${this.projects.size + 1}`,
      idempotencyKey: input.idempotencyKey,
      name: input.name,
      config: input.config,
      createdAt: now,
      updatedAt: now,
    };
    this.projects.set(project.id, project);
    this.idempotency.set(input.idempotencyKey, project.id);
    return project;
  }

  async getProject(projectId: string): Promise<ProjectView | null> {
    return this.projects.get(projectId) ?? null;
  }

  async listProjects(): Promise<ProjectView[]> {
    return [...this.projects.values()];
  }
}

describe('Projects HTTP API', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [ProjectsController],
      providers: [
        ProjectsService,
        { provide: PROJECT_REPOSITORY, useValue: new InMemoryProjectRepository() },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterAll(async () => app.close());

  it('creates and idempotently returns a configured project', async () => {
    const body = {
      name: '夏季赛高光',
      targetDurationsSeconds: [15, 30],
      scriptStyle: 'ENERGETIC',
      maxVariants: 4,
      promotionBrief: {
        schemaVersion: '1',
        gameName: '合成大作战',
        gameCategory: 'H5_MINI_GAME',
        conversionObjective: 'OPEN_H5_GAME',
        targetAudience: '喜欢轻量合成玩法的休闲玩家',
        targetPlatforms: ['DOUYIN', 'WECHAT_CHANNELS'],
      },
    };

    const first = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Idempotency-Key', 'project-request-1')
      .send(body)
      .expect(201);
    const repeated = await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Idempotency-Key', 'project-request-1')
      .send(body)
      .expect(201);

    expect(repeated.body.id).toBe(first.body.id);
    expect(first.body).toMatchObject({
      name: '夏季赛高光',
      config: { promotionBrief: body.promotionBrief },
    });
  });

  it('在持久化前拒绝未定义的推广承诺', async () => {
    await request(app.getHttpServer())
      .post('/v1/projects')
      .set('Idempotency-Key', 'project-with-claim')
      .send({
        name: '违规承诺',
        targetDurationsSeconds: [30],
        scriptStyle: 'ENERGETIC',
        maxVariants: 1,
        promotionBrief: {
          schemaVersion: '1',
          gameName: '合成大作战',
          gameCategory: 'H5_MINI_GAME',
          conversionObjective: 'OPEN_H5_GAME',
          targetAudience: '休闲玩家',
          targetPlatforms: ['DOUYIN'],
          guaranteedReward: '登录必得 100 元',
        },
      })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('PROJECT_CONFIG_INVALID'));
  });

  it('rejects missing idempotency keys and invalid project limits', async () => {
    await request(app.getHttpServer())
      .post('/v1/projects')
      .send({
        name: '非法项目',
        targetDurationsSeconds: [10],
        scriptStyle: 'ENERGETIC',
        maxVariants: 9,
      })
      .expect(400);
  });

  it('lists and reads projects through stable public responses', async () => {
    const list = await request(app.getHttpServer()).get('/v1/projects').expect(200);
    expect(list.body.items).toHaveLength(1);

    await request(app.getHttpServer())
      .get(`/v1/projects/${list.body.items[0].id}`)
      .expect(200)
      .expect(({ body }) => expect(body.name).toBe('夏季赛高光'));
  });

  it('returns 404 for an unknown project', async () => {
    await request(app.getHttpServer()).get('/v1/projects/missing').expect(404);
  });
});
