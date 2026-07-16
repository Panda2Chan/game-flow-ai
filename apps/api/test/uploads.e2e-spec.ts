import { createHash } from 'node:crypto';

import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { InMemoryStorageFake, StorageObjectNotFoundError } from '@gameflow/storage';
import request from 'supertest';

import {
  UPLOAD_CLOCK,
  UPLOAD_ID_GENERATOR,
  UPLOAD_POLICY,
  UPLOAD_REPOSITORY,
  UPLOAD_STORAGE,
  UploadsController,
  UploadsService,
  type AssetView,
  type CreateUploadSessionRecord,
  type ReferenceRights,
  type UploadRepositoryPort,
  type UploadSessionView,
} from '../src/uploads';

class InMemoryUploadRepository implements UploadRepositoryPort {
  private readonly projects = new Set(['project-1', 'project-2']);
  private readonly sessions = new Map<string, UploadSessionView>();
  private assetSequence = 0;

  async projectExists(projectId: string): Promise<boolean> {
    return this.projects.has(projectId);
  }

  async findSession(uploadId: string): Promise<UploadSessionView | null> {
    return this.sessions.get(uploadId) ?? null;
  }

  async findProjectUploadByRole(
    projectId: string,
    role: UploadSessionView['role'],
  ): Promise<UploadSessionView | null> {
    return (
      [...this.sessions.values()].find(
        (session) =>
          session.projectId === projectId &&
          session.role === role &&
          !['CANCELLED', 'EXPIRED', 'FAILED'].includes(session.status),
      ) ?? null
    );
  }

  async createSession(input: CreateUploadSessionRecord): Promise<UploadSessionView> {
    const session: UploadSessionView = {
      ...input,
      status: 'PENDING',
      rights: null,
      asset: null,
      completionFingerprint: null,
    };
    this.sessions.set(session.id, session);
    return session;
  }

  async markUploading(uploadId: string): Promise<UploadSessionView> {
    return this.update(uploadId, { status: 'UPLOADING' });
  }

  async markExpired(uploadId: string): Promise<UploadSessionView> {
    return this.update(uploadId, { status: 'EXPIRED' });
  }

  async markFailed(uploadId: string): Promise<UploadSessionView> {
    return this.update(uploadId, { status: 'FAILED' });
  }

  async cancelSession(uploadId: string): Promise<UploadSessionView> {
    return this.update(uploadId, { status: 'CANCELLED' });
  }

  async completeSession(input: {
    uploadId: string;
    completionFingerprint: string;
    checksumSha256: string;
    sizeBytes: number;
  }): Promise<UploadSessionView> {
    const asset: AssetView = {
      id: `asset-${++this.assetSequence}`,
      objectKey: this.require(input.uploadId).objectKey,
      sizeBytes: input.sizeBytes,
      checksumSha256: input.checksumSha256,
      status: 'QUARANTINED',
    };
    return this.update(input.uploadId, {
      status: 'COMPLETED',
      completionFingerprint: input.completionFingerprint,
      asset,
    });
  }

  async confirmReferenceRights(
    uploadId: string,
    rights: ReferenceRights,
  ): Promise<UploadSessionView> {
    return this.update(uploadId, { rights });
  }

  async withdrawReference(projectId: string, withdrawnAt: Date): Promise<UploadSessionView | null> {
    const reference = [...this.sessions.values()].find(
      (session) =>
        session.projectId === projectId &&
        session.role === 'REFERENCE_VIDEO' &&
        session.status === 'COMPLETED',
    );
    if (reference === undefined) return null;
    return this.update(reference.id, {
      rights: reference.rights === null ? null : { ...reference.rights, withdrawnAt },
    });
  }

  async getReference(projectId: string): Promise<UploadSessionView | null> {
    return (
      [...this.sessions.values()].find(
        (session) =>
          session.projectId === projectId &&
          session.role === 'REFERENCE_VIDEO' &&
          session.status === 'COMPLETED',
      ) ?? null
    );
  }

  private require(uploadId: string): UploadSessionView {
    const session = this.sessions.get(uploadId);
    if (session === undefined) throw new Error(`missing test upload ${uploadId}`);
    return session;
  }

  private update(uploadId: string, change: Partial<UploadSessionView>): UploadSessionView {
    const session = { ...this.require(uploadId), ...change };
    this.sessions.set(uploadId, session);
    return session;
  }
}

class TestStorageFake extends InMemoryStorageFake {
  simulateMissingHead = false;

  override async headObject(input: { bucket: string; key: string }) {
    if (this.simulateMissingHead) {
      this.simulateMissingHead = false;
      await this.deleteObject(input);
      throw new StorageObjectNotFoundError(input.bucket, input.key);
    }
    return super.headObject(input);
  }
}

describe('Uploads HTTP control plane', () => {
  let app: INestApplication;
  let storage: TestStorageFake;
  let now: Date;
  let idSequence: number;

  beforeEach(async () => {
    now = new Date('2026-07-15T08:00:00.000Z');
    idSequence = 0;
    storage = new TestStorageFake({ now: () => now });
    const module = await Test.createTestingModule({
      controllers: [UploadsController],
      providers: [
        UploadsService,
        { provide: UPLOAD_REPOSITORY, useValue: new InMemoryUploadRepository() },
        { provide: UPLOAD_STORAGE, useValue: storage },
        {
          provide: UPLOAD_POLICY,
          useValue: {
            bucket: 'gameflow-private',
            sessionTtlSeconds: 900,
            signedUrlTtlSeconds: 60,
            multipartPartSizeBytes: 5,
            sourceMaxBytes: 100,
            referenceMaxBytes: 50,
          },
        },
        { provide: UPLOAD_CLOCK, useValue: { now: () => now } },
        {
          provide: UPLOAD_ID_GENERATOR,
          useValue: { next: () => `upload-${++idSequence}` },
        },
      ],
    }).compile();
    app = module.createNestApplication();
    await app.init();
  });

  afterEach(async () => app.close());

  const createUpload = (
    role: 'SOURCE_VIDEO' | 'REFERENCE_VIDEO' = 'SOURCE_VIDEO',
    overrides: Record<string, unknown> = {},
  ) =>
    request(app.getHttpServer())
      .post('/v1/projects/project-1/uploads')
      .send({
        role,
        filename: role === 'SOURCE_VIDEO' ? '../../用户源视频.mp4' : '借鉴视频.mov',
        contentType: role === 'SOURCE_VIDEO' ? 'video/mp4' : 'video/quicktime',
        sizeBytes: role === 'SOURCE_VIDEO' ? 8 : 6,
        ...overrides,
      });

  const directUploadAndComplete = async (
    role: 'SOURCE_VIDEO' | 'REFERENCE_VIDEO' = 'SOURCE_VIDEO',
  ) => {
    const created = await createUpload(role).expect(201);
    const bytes = new TextEncoder().encode(role === 'SOURCE_VIDEO' ? '12345678' : '123456');
    const parts: { partNumber: number; etag: string }[] = [];
    for (let offset = 0, partNumber = 1; offset < bytes.length; offset += 5, partNumber += 1) {
      const signed = await request(app.getHttpServer())
        .post(`/v1/uploads/${created.body.id}/parts/${partNumber}`)
        .send({})
        .expect(201);
      const uploaded = await storage.uploadSignedPart(
        signed.body.url,
        bytes.slice(offset, offset + 5),
      );
      parts.push({ partNumber, etag: uploaded.etag });
    }
    const checksumSha256 = createHash('sha256').update(bytes).digest('hex');
    const completed = await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/complete`)
      .send({ parts, checksumSha256 })
      .expect(201);
    return { created: created.body, completed: completed.body, parts, checksumSha256, bytes };
  };

  it('源视频通过服务端对象键完成直传控制流，API 不接收媒体字节', async () => {
    const result = await directUploadAndComplete();

    expect(result.created.objectKey).toBe('quarantine/project-1/source_video/upload-1.mp4');
    expect(result.created.objectKey).not.toContain('用户源视频');
    expect(result.completed).toEqual(
      expect.objectContaining({
        uploadId: 'upload-1',
        status: 'COMPLETED',
        asset: expect.objectContaining({ sizeBytes: 8, status: 'QUARANTINED' }),
      }),
    );
    expect(
      await storage.headObject({ bucket: 'gameflow-private', key: result.created.objectKey }),
    ).toEqual(expect.objectContaining({ sizeBytes: 8 }));
  });

  it('拒绝越界大小、非法 MIME 和第三方 URL', async () => {
    await createUpload('SOURCE_VIDEO', { sizeBytes: 101 })
      .expect(413)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_SIZE_EXCEEDED'));
    await createUpload('REFERENCE_VIDEO', { sizeBytes: 51 })
      .expect(413)
      .expect(({ body }) => expect(body.limitBytes).toBe(50));
    await createUpload('SOURCE_VIDEO', { contentType: 'application/octet-stream' })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('INVALID_UPLOAD_INPUT'));
    await createUpload('SOURCE_VIDEO', { url: 'https://example.com/video.mp4' })
      .expect(400)
      .expect(({ body }) => expect(body.code).toBe('INVALID_UPLOAD_INPUT'));
  });

  it('同一项目同角色存在活动会话时返回冲突', async () => {
    await createUpload().expect(201);
    await createUpload()
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_ROLE_CONFLICT'));
  });

  it('会话过期后拒绝继续签名', async () => {
    const created = await createUpload().expect(201);
    now = new Date('2026-07-15T08:16:00.000Z');

    await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/parts/1`)
      .send({})
      .expect(410)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_SESSION_EXPIRED'));
  });

  it('完成时必须通过对象 HEAD 存在性和声明大小校验', async () => {
    const created = await createUpload().expect(201);
    const signed = await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/parts/1`)
      .send({})
      .expect(201);
    const bytes = new TextEncoder().encode('12345678');
    const part = await storage.uploadSignedPart(signed.body.url, bytes);
    storage.simulateMissingHead = true;

    await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/complete`)
      .send({
        parts: [{ partNumber: 1, etag: part.etag }],
        checksumSha256: createHash('sha256').update(bytes).digest('hex'),
      })
      .expect(422)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_OBJECT_MISSING'));
  });

  it('对象实际大小与声明不一致时删除对象并标记失败', async () => {
    const created = await createUpload().expect(201);
    const signed = await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/parts/1`)
      .send({})
      .expect(201);
    const shortBytes = new TextEncoder().encode('1234567');
    const part = await storage.uploadSignedPart(signed.body.url, shortBytes);

    await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/complete`)
      .send({
        parts: [{ partNumber: 1, etag: part.etag }],
        checksumSha256: createHash('sha256').update(shortBytes).digest('hex'),
      })
      .expect(422)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_OBJECT_MISMATCH'));
    await expect(
      storage.headObject({ bucket: 'gameflow-private', key: created.body.objectKey }),
    ).rejects.toMatchObject({ name: 'StorageObjectNotFoundError' });
  });

  it('相同完成请求幂等返回同一 Asset，冲突 checksum 被拒绝', async () => {
    const result = await directUploadAndComplete();
    const repeated = await request(app.getHttpServer())
      .post(`/v1/uploads/${result.created.id}/complete`)
      .send({ parts: result.parts, checksumSha256: result.checksumSha256 })
      .expect(201);

    expect(repeated.body.asset.id).toBe(result.completed.asset.id);
    await request(app.getHttpServer())
      .post(`/v1/uploads/${result.created.id}/complete`)
      .send({ parts: result.parts, checksumSha256: 'f'.repeat(64) })
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_COMPLETION_CONFLICT'));
  });

  it('取消操作幂等，取消后不能再签名或启动媒体阶段', async () => {
    const created = await createUpload().expect(201);
    await request(app.getHttpServer()).delete(`/v1/uploads/${created.body.id}`).expect(204);
    await request(app.getHttpServer()).delete(`/v1/uploads/${created.body.id}`).expect(204);
    await request(app.getHttpServer())
      .post(`/v1/uploads/${created.body.id}/parts/1`)
      .send({})
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('UPLOAD_NOT_ACTIVE'));
  });

  it('参考视频未确认权限时不能取得分析授权，确认后可以且重复确认幂等', async () => {
    const result = await directUploadAndComplete('REFERENCE_VIDEO');
    await request(app.getHttpServer())
      .post('/v1/projects/project-1/reference/analysis-authorization')
      .send({})
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('REFERENCE_RIGHTS_NOT_CONFIRMED'));

    const rights = { basis: 'OWNED', termsVersion: 'v1', acknowledged: true };
    const first = await request(app.getHttpServer())
      .post(`/v1/uploads/${result.created.id}/rights`)
      .send(rights)
      .expect(201);
    const repeated = await request(app.getHttpServer())
      .post(`/v1/uploads/${result.created.id}/rights`)
      .send(rights)
      .expect(201);

    expect(repeated.body.acknowledgedAt).toBe(first.body.acknowledgedAt);
    await request(app.getHttpServer())
      .post('/v1/projects/project-1/reference/analysis-authorization')
      .send({})
      .expect(201)
      .expect(({ body }) => expect(body.referenceAssetId).toBe(result.completed.asset.id));
  });

  it('撤回参考权限后删除原始对象并拒绝新的分析授权', async () => {
    const result = await directUploadAndComplete('REFERENCE_VIDEO');
    await request(app.getHttpServer())
      .post(`/v1/uploads/${result.created.id}/rights`)
      .send({ basis: 'LICENSED', termsVersion: 'v1', acknowledged: true })
      .expect(201);
    await request(app.getHttpServer()).delete('/v1/projects/project-1/reference').expect(204);

    await expect(
      storage.headObject({ bucket: 'gameflow-private', key: result.created.objectKey }),
    ).rejects.toMatchObject({ name: 'StorageObjectNotFoundError' });
    await request(app.getHttpServer())
      .post('/v1/projects/project-1/reference/analysis-authorization')
      .send({})
      .expect(409)
      .expect(({ body }) => expect(body.code).toBe('REFERENCE_RIGHTS_WITHDRAWN'));
  });
});
