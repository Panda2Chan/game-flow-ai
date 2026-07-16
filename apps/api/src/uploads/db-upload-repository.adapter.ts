import { ConflictException, InternalServerErrorException } from '@nestjs/common';
import {
  RepositoryConflictError,
  type GameFlowRepository,
  type UploadControlSessionRecord,
} from '@gameflow/db';

import type {
  AssetView,
  CreateUploadSessionRecord,
  ReferenceRights,
  UploadRepositoryPort,
  UploadRole,
  UploadSessionView,
} from './uploads.ports';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function toSafeNumber(value: bigint, field: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new InternalServerErrorException({
      code: 'UPLOAD_INTEGER_OUT_OF_RANGE',
      message: `${field} 无法安全转换为 JavaScript number。`,
    });
  }
  return Number(value);
}

function toAssetView(record: UploadControlSessionRecord['asset']): AssetView | null {
  if (!record) return null;
  if (record.status !== 'QUARANTINED') {
    throw new InternalServerErrorException({
      code: 'UPLOAD_ASSET_STATE_INVALID',
      message: '上传控制面读取到非隔离区 Asset。',
    });
  }
  return {
    checksumSha256: record.checksumSha256,
    id: record.id,
    objectKey: record.objectKey,
    sizeBytes: toSafeNumber(record.sizeBytes, 'asset.sizeBytes'),
    status: record.status,
  };
}

function toSessionView(record: UploadControlSessionRecord): UploadSessionView {
  if (!record.multipartId) {
    throw new InternalServerErrorException({
      code: 'UPLOAD_MULTIPART_ID_MISSING',
      message: '上传会话缺少 multipartId。',
    });
  }
  return {
    asset: toAssetView(record.asset),
    bucket: record.bucket,
    completionFingerprint: record.completionFingerprint,
    contentType: record.contentType,
    expectedBytes: toSafeNumber(record.expectedBytes, 'upload.expectedBytes'),
    expiresAt: record.expiresAt,
    id: record.id,
    multipartId: record.multipartId,
    objectKey: record.objectKey,
    originalName: record.originalName,
    projectId: record.projectId,
    rights: record.rights
      ? {
          acknowledgedAt: record.rights.acknowledgedAt,
          basis: record.rights.basis,
          termsVersion: record.rights.termsVersion,
          withdrawnAt: record.rights.withdrawnAt,
        }
      : null,
    role: record.role,
    status: record.status,
  };
}

function roleConflict(error: unknown): never {
  if (error instanceof RepositoryConflictError) {
    throw new ConflictException({
      code: 'UPLOAD_ROLE_CONFLICT',
      message: '同一项目已存在该角色的活动或已完成上传。',
    });
  }
  throw error;
}

export class DbUploadRepositoryAdapter implements UploadRepositoryPort {
  constructor(
    private readonly repository: GameFlowRepository,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async projectExists(projectId: string): Promise<boolean> {
    if (!UUID_PATTERN.test(projectId)) return false;
    return (await this.repository.getProject(projectId)) !== null;
  }

  async findSession(uploadId: string): Promise<UploadSessionView | null> {
    if (!UUID_PATTERN.test(uploadId)) return null;
    const session = await this.repository.getUploadSession(uploadId);
    return session ? toSessionView(session) : null;
  }

  async findProjectUploadByRole(
    projectId: string,
    role: UploadRole,
  ): Promise<UploadSessionView | null> {
    if (!UUID_PATTERN.test(projectId)) return null;
    const session = await this.repository.getProjectUploadByRole(projectId, role);
    return session ? toSessionView(session) : null;
  }

  async createSession(input: CreateUploadSessionRecord): Promise<UploadSessionView> {
    try {
      return toSessionView(
        await this.repository.createUploadControlSession({
          ...input,
          expectedBytes: BigInt(input.expectedBytes),
        }),
      );
    } catch (error) {
      return roleConflict(error);
    }
  }

  markUploading(uploadId: string): Promise<UploadSessionView> {
    return this.setStatus(uploadId, 'UPLOADING');
  }

  markExpired(uploadId: string): Promise<UploadSessionView> {
    return this.setStatus(uploadId, 'EXPIRED');
  }

  markFailed(uploadId: string): Promise<UploadSessionView> {
    return this.setStatus(uploadId, 'FAILED');
  }

  cancelSession(uploadId: string): Promise<UploadSessionView> {
    return this.setStatus(uploadId, 'CANCELLED');
  }

  async completeSession(input: {
    uploadId: string;
    completionFingerprint: string;
    checksumSha256: string;
    sizeBytes: number;
  }): Promise<UploadSessionView> {
    try {
      return toSessionView(
        await this.repository.completeUploadControlSession({
          checksumSha256: input.checksumSha256,
          completionFingerprint: input.completionFingerprint,
          sizeBytes: BigInt(input.sizeBytes),
          uploadId: input.uploadId,
        }),
      );
    } catch (error) {
      if (error instanceof RepositoryConflictError) {
        throw new ConflictException({
          code: 'UPLOAD_COMPLETION_CONFLICT',
          message: '上传完成确认与已有状态冲突。',
        });
      }
      throw error;
    }
  }

  async confirmReferenceRights(
    uploadId: string,
    rights: ReferenceRights,
  ): Promise<UploadSessionView> {
    try {
      return toSessionView(
        await this.repository.confirmUploadReferenceRights(uploadId, {
          acknowledgedAt: rights.acknowledgedAt,
          basis: rights.basis,
          termsVersion: rights.termsVersion,
        }),
      );
    } catch (error) {
      return roleConflict(error);
    }
  }

  async withdrawReference(projectId: string, withdrawnAt: Date): Promise<UploadSessionView | null> {
    if (!UUID_PATTERN.test(projectId)) return null;
    const session = await this.repository.withdrawProjectReference(projectId, withdrawnAt);
    return session ? toSessionView(session) : null;
  }

  async getReference(projectId: string): Promise<UploadSessionView | null> {
    if (!UUID_PATTERN.test(projectId)) return null;
    const session = await this.repository.getProjectReferenceUpload(projectId);
    return session ? toSessionView(session) : null;
  }

  private async setStatus(
    uploadId: string,
    status: 'CANCELLED' | 'EXPIRED' | 'FAILED' | 'UPLOADING',
  ): Promise<UploadSessionView> {
    return toSessionView(
      await this.repository.setUploadSessionStatus(uploadId, status, this.now()),
    );
  }
}
