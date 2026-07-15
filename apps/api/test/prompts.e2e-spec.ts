import { createHash } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { JsonValue, PromptTemplateRecord, PromptVersionRecord } from '@gameflow/db';
import request from 'supertest';

import {
  PROMPT_REPOSITORY,
  PromptsController,
  PromptsService,
  type PromptRepositoryPort,
} from '../src/prompts';

class InMemoryPromptRepository implements PromptRepositoryPort {
  readonly templates = new Map<string, PromptTemplateRecord>();
  readonly versions: Array<PromptVersionRecord & { key: string }> = [];

  async upsertPromptTemplate(input: {
    description: string;
    key: string;
    variableSchema: JsonValue;
  }): Promise<PromptTemplateRecord> {
    const existing = this.templates.get(input.key);
    const template = {
      activeVersionId: existing?.activeVersionId ?? null,
      description: input.description,
      id: existing?.id ?? `template-${this.templates.size + 1}`,
      key: input.key,
      variableSchema: input.variableSchema,
    };
    this.templates.set(input.key, template);
    return template;
  }

  async createPromptVersion(key: string, content: string): Promise<PromptVersionRecord> {
    const template = this.templates.get(key);
    if (!template) throw new Error(`missing template ${key}`);
    const version: PromptVersionRecord & { key: string } = {
      activatedAt: null,
      checksumSha256: createHash('sha256').update(content).digest('hex'),
      content,
      createdAt: new Date('2026-07-15T00:00:00.000Z'),
      deactivatedAt: null,
      id: `version-${this.versions.length + 1}`,
      key,
      promptTemplateId: template.id,
      version: this.versions.filter((entry) => entry.key === key).length + 1,
    };
    this.versions.push(version);
    return version;
  }

  async activatePromptVersion(promptVersionId: string): Promise<PromptVersionRecord> {
    const target = this.versions.find((version) => version.id === promptVersionId);
    if (!target) throw new Error(`missing version ${promptVersionId}`);
    const now = new Date('2026-07-15T01:00:00.000Z');
    for (const version of this.versions) {
      if (
        version.key === target.key &&
        version.id !== target.id &&
        version.deactivatedAt === null
      ) {
        version.deactivatedAt = now;
      }
    }
    target.activatedAt ??= now;
    target.deactivatedAt = null;
    const template = this.templates.get(target.key)!;
    this.templates.set(target.key, { ...template, activeVersionId: target.id });
    return target;
  }

  async getActivePromptVersion(key: string): Promise<PromptVersionRecord | null> {
    const activeId = this.templates.get(key)?.activeVersionId;
    return this.versions.find((version) => version.id === activeId) ?? null;
  }
}

describe('Prompt template HTTP workflow', () => {
  let app: INestApplication;
  let repository: InMemoryPromptRepository;

  beforeEach(async () => {
    repository = new InMemoryPromptRepository();
    const module = await Test.createTestingModule({
      controllers: [PromptsController],
      providers: [PromptsService, { provide: PROMPT_REPOSITORY, useValue: repository }],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => app.close());

  it('幂等创建并激活包含借鉴风格与原创改写的系统种子', async () => {
    const first = await request(app.getHttpServer()).post('/v1/prompt-templates/seed').expect(201);
    const repeated = await request(app.getHttpServer())
      .post('/v1/prompt-templates/seed')
      .expect(201);

    expect(first.body).toHaveLength(6);
    expect(repeated.body.map((entry: { active: { id: string } }) => entry.active.id)).toEqual(
      first.body.map((entry: { active: { id: string } }) => entry.active.id),
    );
    expect(repository.versions).toHaveLength(6);
    expect(repository.templates.has('reference-style-extraction')).toBe(true);
    expect(repository.templates.has('originality-rewrite')).toBe(true);
  });

  it('创建版本时返回字段级的缺失和未知变量错误', async () => {
    await request(app.getHttpServer()).post('/v1/prompt-templates/seed').expect(201);

    const response = await request(app.getHttpServer())
      .post('/v1/prompt-templates/highlight-analysis/versions')
      .send({ content: '{{durationMs}} {{unexpected}}' })
      .expect(400);

    expect(response.body.code).toBe('PROMPT_VARIABLES_INVALID');
    expect(response.body.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'content.sourceTranscript' }),
        expect.objectContaining({ path: 'content.unexpected' }),
      ]),
    );
  });

  it('新版本激活后可回滚到旧版本，历史内容保持不变', async () => {
    const seeded = await request(app.getHttpServer()).post('/v1/prompt-templates/seed').expect(201);
    const oldVersion = seeded.body.find(
      (entry: { template: { key: string } }) => entry.template.key === 'platform-titles',
    ).active;
    const created = await request(app.getHttpServer())
      .post('/v1/prompt-templates/platform-titles/versions')
      .send({
        content: '新版 {{script}} {{highlightSummary}} {{platformRules}}',
      })
      .expect(201);

    await request(app.getHttpServer())
      .post(`/v1/prompt-templates/versions/${created.body.id}/activate`)
      .expect(201);
    await request(app.getHttpServer())
      .get('/v1/prompt-templates/platform-titles/active')
      .expect(200)
      .expect(({ body }) =>
        expect(body.content).toBe('新版 {{script}} {{highlightSummary}} {{platformRules}}'),
      );

    await request(app.getHttpServer())
      .post(`/v1/prompt-templates/versions/${oldVersion.id}/activate`)
      .expect(201);
    await request(app.getHttpServer())
      .get('/v1/prompt-templates/platform-titles/active')
      .expect(200)
      .expect(({ body }) => expect(body.id).toBe(oldVersion.id));
    expect(repository.versions.find((version) => version.id === created.body.id)?.content).toBe(
      '新版 {{script}} {{highlightSummary}} {{platformRules}}',
    );
  });

  it('测试接口严格校验变量并只渲染活动版本，不调用 Provider', async () => {
    await request(app.getHttpServer()).post('/v1/prompt-templates/seed').expect(201);

    const response = await request(app.getHttpServer())
      .post('/v1/prompt-templates/originality-rewrite/test')
      .send({
        variables: {
          blockedSegments: '原句',
          draft: '草稿',
          sourceEvidence: '源证据',
        },
      })
      .expect(201);

    expect(response.body.providerCalled).toBe(false);
    expect(response.body.rendered).toContain('草稿');
    expect(response.body.rendered).not.toContain('{{');
  });
});
