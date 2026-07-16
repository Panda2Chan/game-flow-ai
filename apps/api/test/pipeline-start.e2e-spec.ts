import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AssetRecord, ProjectRecord, UploadControlSessionRecord } from '@gameflow/db';
import request from 'supertest';

import { PipelineController } from '../src/pipeline/pipeline.controller';
import {
  PROJECT_PIPELINE_REPOSITORY,
  ProjectPipelineService,
  type ProjectPipelineRepositoryPort,
} from '../src/pipeline/project-pipeline.service';
import { PipelineService } from '../src/pipeline/pipeline.service';
import { PipelineQueryService } from '../src/pipeline/pipeline-query.service';

const project: ProjectRecord = {
  config: {
    maxVariants: 1,
    targetDurationsSeconds: [30],
    scriptStyle: 'ENERGETIC',
    promotionBrief: {
      schemaVersion: '1',
      gameName: '合成大作战',
      gameCategory: 'H5_MINI_GAME',
      conversionObjective: 'OPEN_H5_GAME',
      targetAudience: '喜欢轻量合成玩法的休闲玩家',
      targetPlatforms: ['DOUYIN', 'WECHAT_CHANNELS'],
    },
  },
  createdAt: new Date('2026-07-15T00:00:00.000Z'),
  id: 'project-1',
  idempotencyKey: 'project-1-key',
  name: '集锦',
  updatedAt: new Date('2026-07-15T00:00:00.000Z'),
};

const asset = (id: string): AssetRecord => ({
  checksumSha256: id === 'source-asset' ? 'a'.repeat(64) : 'b'.repeat(64),
  contentType: 'video/mp4',
  id,
  kind: 'VIDEO',
  objectKey: `quarantine/project-1/${id}.mp4`,
  sizeBytes: 100n,
  status: 'QUARANTINED',
  uploadSessionId: `${id}-upload`,
});

const upload = (
  role: 'SOURCE_VIDEO' | 'REFERENCE_VIDEO',
  options: { rights?: boolean } = {},
): UploadControlSessionRecord => ({
  asset: asset(role === 'SOURCE_VIDEO' ? 'source-asset' : 'reference-asset'),
  bucket: 'private',
  completionFingerprint: 'c'.repeat(64),
  contentType: 'video/mp4',
  expectedBytes: 100n,
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  id: `${role.toLowerCase()}-upload`,
  multipartId: 'multipart-1',
  objectKey: `quarantine/project-1/${role.toLowerCase()}.mp4`,
  originalName: `${role.toLowerCase()}.mp4`,
  projectId: 'project-1',
  rights:
    role === 'REFERENCE_VIDEO' && options.rights
      ? {
          acknowledgedAt: new Date('2026-07-15T00:00:00.000Z'),
          basis: 'OWNED',
          termsVersion: 'v1',
          withdrawnAt: null,
        }
      : null,
  role,
  status: 'COMPLETED',
});

class InMemoryProjectPipelineRepository implements ProjectPipelineRepositoryPort {
  source: UploadControlSessionRecord | null = upload('SOURCE_VIDEO');
  reference: UploadControlSessionRecord | null = null;

  async getProject(projectId: string) {
    return projectId === project.id ? project : null;
  }

  async getProjectUploadByRole(_projectId: string, role: 'SOURCE_VIDEO' | 'REFERENCE_VIDEO') {
    return role === 'SOURCE_VIDEO' ? this.source : this.reference;
  }
}

describe('Pipeline start HTTP workflow', () => {
  let app: INestApplication;
  let repository: InMemoryProjectPipelineRepository;
  let start: jest.Mock;

  beforeEach(async () => {
    repository = new InMemoryProjectPipelineRepository();
    start = jest.fn(async () => ({
      initialStage: { stage: { id: 'stage-1' }, dispatch: { id: 'dispatch-1' } },
      run: { id: 'run-1' },
    }));
    const module = await Test.createTestingModule({
      controllers: [PipelineController],
      providers: [
        ProjectPipelineService,
        { provide: PROJECT_PIPELINE_REPOSITORY, useValue: repository },
        { provide: PipelineService, useValue: { start } },
        { provide: PipelineQueryService, useValue: { get: jest.fn() } },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => app?.close());

  it('要求幂等键和已完成的源 Asset', async () => {
    await request(app.getHttpServer()).post('/v1/projects/project-1/runs').expect(400);
    repository.source = null;
    await request(app.getHttpServer())
      .post('/v1/projects/project-1/runs')
      .set('Idempotency-Key', 'run-1')
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('SOURCE_ASSET_NOT_READY'));
    expect(start).not.toHaveBeenCalled();
  });

  it('借鉴素材权利未确认时在规划和 AI 调用前拒绝', async () => {
    repository.reference = upload('REFERENCE_VIDEO');

    await request(app.getHttpServer())
      .post('/v1/projects/project-1/runs')
      .set('Idempotency-Key', 'run-1')
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('REFERENCE_RIGHTS_NOT_ACTIVE'));
    expect(start).not.toHaveBeenCalled();
  });

  it('用数据库中的源资产和已确认参考权利冻结配置并启动 v1', async () => {
    repository.reference = upload('REFERENCE_VIDEO', { rights: true });

    await request(app.getHttpServer())
      .post('/v1/projects/project-1/runs')
      .set('Idempotency-Key', ' run-1 ')
      .expect(201)
      .expect(({ body }) => expect(body.run.id).toBe('run-1'));

    expect(start).toHaveBeenCalledWith({
      configSnapshot: {
        project: project.config,
        referenceGuidance: {
          assetId: 'reference-asset',
          rightsBasis: 'OWNED',
          rightsTermsVersion: 'v1',
        },
      },
      idempotencyKey: 'run-1',
      pipelineVersion: 'v1',
      projectId: 'project-1',
      sourceAsset: {
        bucket: 'private',
        checksum: 'a'.repeat(64),
        contentType: 'video/mp4',
        id: 'source-asset',
        objectKey: 'quarantine/project-1/source-asset.mp4',
        originalName: 'source_video.mp4',
      },
    });
  });
});
