import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MultipartUploadNotFoundError, StorageObjectNotFoundError } from '@gameflow/storage';
import type { MultipartPart, SignedStorageRequest } from '@gameflow/storage';

import {
  UPLOAD_CLOCK,
  UPLOAD_ID_GENERATOR,
  UPLOAD_POLICY,
  UPLOAD_REPOSITORY,
  UPLOAD_STORAGE,
  type ReferenceRights,
  type UploadClock,
  type UploadIdGenerator,
  type UploadPolicy,
  type UploadRepositoryPort,
  type UploadRole,
  type UploadSessionView,
  type UploadStoragePort,
} from './uploads.ports';
import {
  parseCompleteUploadRequest,
  parseConfirmRightsRequest,
  parseCreateUploadRequest,
} from './upload-validation';

const SAFE_IDENTIFIER = /^[a-zA-Z0-9_-]{1,128}$/u;

const conflict = (code: string, message: string): ConflictException =>
  new ConflictException({ code, message });

const notFound = (code: string, message: string): NotFoundException =>
  new NotFoundException({ code, message });

const isMultipartInputError = (error: unknown): boolean => {
  if (error instanceof MultipartUploadNotFoundError) return true;
  if (!(error instanceof Error)) return false;
  return (
    ['EntityTooSmall', 'InvalidPart', 'InvalidPartOrder', 'NoSuchUpload'].includes(error.name) ||
    error.message.startsWith('Multipart part ')
  );
};

const isCompletedByAnotherRequest = (error: unknown): boolean =>
  error instanceof MultipartUploadNotFoundError ||
  (error instanceof Error && error.name === 'NoSuchUpload');

export interface UploadSessionResponse {
  readonly id: string;
  readonly projectId: string;
  readonly role: UploadRole;
  readonly status: UploadSessionView['status'];
  readonly originalName: string;
  readonly contentType: string;
  readonly expectedBytes: number;
  readonly objectKey: string;
  readonly expiresAt: string;
  readonly multipartPartSizeBytes: number;
}

@Injectable()
export class UploadsService {
  constructor(
    @Inject(UPLOAD_REPOSITORY) private readonly repository: UploadRepositoryPort,
    @Inject(UPLOAD_STORAGE) private readonly storage: UploadStoragePort,
    @Inject(UPLOAD_POLICY) private readonly policy: UploadPolicy,
    @Inject(UPLOAD_CLOCK) private readonly clock: UploadClock,
    @Inject(UPLOAD_ID_GENERATOR) private readonly idGenerator: UploadIdGenerator,
  ) {}

  async createSession(projectId: string, body: unknown): Promise<UploadSessionResponse> {
    const input = parseCreateUploadRequest(body);
    this.assertSafeIdentifier(projectId, 'projectId');
    if (!(await this.repository.projectExists(projectId))) {
      throw notFound('PROJECT_NOT_FOUND', '目标项目不存在。');
    }
    const maxBytes =
      input.role === 'SOURCE_VIDEO' ? this.policy.sourceMaxBytes : this.policy.referenceMaxBytes;
    if (input.sizeBytes > maxBytes) {
      throw new PayloadTooLargeException({
        code: 'UPLOAD_SIZE_EXCEEDED',
        message: '文件声明大小超过该角色允许的上限。',
        limitBytes: maxBytes,
      });
    }
    const existing = await this.repository.findProjectUploadByRole(projectId, input.role);
    if (
      existing !== null &&
      existing.status !== 'WITHDRAWN' &&
      (existing.role === 'SOURCE_VIDEO' ||
        existing.rights === null ||
        existing.rights.withdrawnAt === null)
    ) {
      throw conflict('UPLOAD_ROLE_CONFLICT', '同一项目已存在该角色的活动或已完成上传。');
    }

    const uploadId = this.idGenerator.next();
    this.assertSafeIdentifier(uploadId, 'uploadId');
    const extension = input.contentType === 'video/mp4' ? 'mp4' : 'mov';
    const objectKey = `quarantine/${projectId}/${input.role.toLowerCase()}/${uploadId}.${extension}`;
    const multipart = await this.storage.createMultipartUpload({
      bucket: this.policy.bucket,
      key: objectKey,
      contentType: input.contentType,
      metadata: { 'project-id': projectId, role: input.role.toLowerCase() },
    });
    const expiresAt = new Date(this.clock.now().getTime() + this.policy.sessionTtlSeconds * 1_000);

    try {
      const session = await this.repository.createSession({
        id: uploadId,
        projectId,
        role: input.role,
        originalName: input.filename,
        contentType: input.contentType,
        expectedBytes: input.sizeBytes,
        bucket: this.policy.bucket,
        objectKey,
        multipartId: multipart.uploadId,
        expiresAt,
      });
      return this.toSessionResponse(session);
    } catch (error) {
      await this.storage.abortMultipartUpload({
        bucket: this.policy.bucket,
        key: objectKey,
        uploadId: multipart.uploadId,
      });
      throw error;
    }
  }

  async signPart(uploadId: string, partNumberValue: string): Promise<SignedStorageRequest> {
    const session = await this.requireSession(uploadId);
    await this.assertActive(session);
    const partNumber = Number(partNumberValue);
    const maxParts = Math.ceil(session.expectedBytes / this.policy.multipartPartSizeBytes);
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > maxParts) {
      throw new BadRequestException({
        code: 'INVALID_PART_NUMBER',
        message: '分片编号超出当前上传声明范围。',
        maxParts,
      });
    }
    const signed = await this.storage.signUploadPart({
      bucket: session.bucket,
      key: session.objectKey,
      uploadId: session.multipartId,
      partNumber,
      expiresInSeconds: this.policy.signedUrlTtlSeconds,
    });
    await this.repository.markUploading(uploadId);
    return signed;
  }

  async complete(uploadId: string, body: unknown) {
    const input = parseCompleteUploadRequest(body);
    const session = await this.requireSession(uploadId);
    const fingerprint = this.completionFingerprint(input.parts, input.checksumSha256);
    if (session.status === 'COMPLETED') {
      if (session.completionFingerprint !== fingerprint || session.asset === null) {
        throw conflict('UPLOAD_COMPLETION_CONFLICT', '已完成上传收到不一致的重复确认。');
      }
      return this.completedResponse(session);
    }
    await this.assertActive(session);
    const maxParts = Math.ceil(session.expectedBytes / this.policy.multipartPartSizeBytes);
    if (
      input.parts.length > maxParts ||
      input.parts.some(({ partNumber }) => partNumber > maxParts)
    ) {
      throw new BadRequestException({
        code: 'INVALID_PART_NUMBER',
        message: '完成请求包含超出声明大小的分片。',
      });
    }

    try {
      await this.storage.completeMultipartUpload({
        bucket: session.bucket,
        key: session.objectKey,
        uploadId: session.multipartId,
        parts: input.parts,
      });
    } catch (error) {
      if (!isCompletedByAnotherRequest(error) && isMultipartInputError(error)) {
        throw new UnprocessableEntityException({
          code: 'UPLOAD_PARTS_INCOMPLETE',
          message: '对象存储无法完成分片合并，请重试缺失分片。',
        });
      }
      if (!isCompletedByAnotherRequest(error)) throw error;
    }

    let object;
    try {
      object = await this.storage.headObject({ bucket: session.bucket, key: session.objectKey });
    } catch (error) {
      if (error instanceof StorageObjectNotFoundError) {
        await this.repository.markFailed(uploadId);
        throw new UnprocessableEntityException({
          code: 'UPLOAD_OBJECT_MISSING',
          message: '完成确认后未找到对象，请重新上传。',
        });
      }
      throw error;
    }
    if (object.sizeBytes !== session.expectedBytes || object.contentType !== session.contentType) {
      await this.storage.deleteObject({ bucket: session.bucket, key: session.objectKey });
      await this.repository.markFailed(uploadId);
      throw new UnprocessableEntityException({
        code: 'UPLOAD_OBJECT_MISMATCH',
        message: '对象实际大小或类型与上传会话声明不一致，请重新上传。',
      });
    }

    const completed = await this.repository.completeSession({
      uploadId,
      completionFingerprint: fingerprint,
      checksumSha256: input.checksumSha256,
      sizeBytes: object.sizeBytes,
    });
    return this.completedResponse(completed);
  }

  async cancel(uploadId: string): Promise<void> {
    const session = await this.requireSession(uploadId);
    if (session.status === 'CANCELLED' || session.status === 'EXPIRED') return;
    if (session.status === 'COMPLETED') {
      throw conflict('UPLOAD_ALREADY_COMPLETED', '已完成上传不能取消。');
    }
    await this.storage.abortMultipartUpload({
      bucket: session.bucket,
      key: session.objectKey,
      uploadId: session.multipartId,
    });
    await this.repository.cancelSession(uploadId);
  }

  async confirmReferenceRights(uploadId: string, body: unknown) {
    const input = parseConfirmRightsRequest(body);
    const session = await this.requireSession(uploadId);
    if (session.role !== 'REFERENCE_VIDEO') {
      throw new BadRequestException({
        code: 'RIGHTS_ONLY_FOR_REFERENCE',
        message: '只有参考视频需要素材分析权限确认。',
      });
    }
    if (session.status !== 'COMPLETED' || session.asset === null) {
      throw conflict('REFERENCE_NOT_READY', '参考视频完成上传后才能确认分析权限。');
    }
    if (session.rights?.withdrawnAt !== null && session.rights !== null) {
      throw conflict('REFERENCE_RIGHTS_WITHDRAWN', '该参考素材的分析权限已撤回。');
    }
    if (session.rights !== null) {
      if (
        session.rights.basis !== input.basis ||
        session.rights.termsVersion !== input.termsVersion
      ) {
        throw conflict('REFERENCE_RIGHTS_CONFLICT', '重复确认与已有权限声明不一致。');
      }
      return this.rightsResponse(session.rights);
    }
    const rights: ReferenceRights = {
      basis: input.basis,
      termsVersion: input.termsVersion,
      acknowledgedAt: this.clock.now(),
      withdrawnAt: null,
    };
    await this.repository.confirmReferenceRights(uploadId, rights);
    return this.rightsResponse(rights);
  }

  async authorizeReferenceAnalysis(projectId: string) {
    const reference = await this.repository.getReference(projectId);
    if (reference === null || reference.asset === null) {
      throw conflict('REFERENCE_NOT_READY', '项目没有已完成的参考视频。');
    }
    if (reference.rights === null) {
      throw conflict('REFERENCE_RIGHTS_NOT_CONFIRMED', '分析参考视频前必须确认素材依据。');
    }
    if (reference.rights.withdrawnAt !== null) {
      throw conflict('REFERENCE_RIGHTS_WITHDRAWN', '参考素材权限已撤回，不能启动新的分析或运行。');
    }
    return {
      referenceAssetId: reference.asset.id,
      basis: reference.rights.basis,
      termsVersion: reference.rights.termsVersion,
      acknowledgedAt: reference.rights.acknowledgedAt.toISOString(),
    };
  }

  async withdrawReference(projectId: string): Promise<void> {
    const reference = await this.repository.withdrawReference(projectId, this.clock.now());
    if (reference === null) {
      throw notFound('REFERENCE_NOT_FOUND', '项目没有可撤回的参考视频。');
    }
    await this.storage.deleteObject({ bucket: reference.bucket, key: reference.objectKey });
  }

  private async requireSession(uploadId: string): Promise<UploadSessionView> {
    const session = await this.repository.findSession(uploadId);
    if (session === null) throw notFound('UPLOAD_NOT_FOUND', '上传会话不存在。');
    return session;
  }

  private async assertActive(session: UploadSessionView): Promise<void> {
    if (session.expiresAt.getTime() <= this.clock.now().getTime()) {
      await this.storage.abortMultipartUpload({
        bucket: session.bucket,
        key: session.objectKey,
        uploadId: session.multipartId,
      });
      await this.repository.markExpired(session.id);
      throw new GoneException({
        code: 'UPLOAD_SESSION_EXPIRED',
        message: '上传会话已过期，请创建新会话。',
      });
    }
    if (!['PENDING', 'UPLOADING'].includes(session.status)) {
      throw conflict('UPLOAD_NOT_ACTIVE', '上传会话当前状态不允许继续上传。');
    }
  }

  private completionFingerprint(parts: readonly MultipartPart[], checksumSha256: string): string {
    const canonicalParts = [...parts]
      .sort((left, right) => left.partNumber - right.partNumber)
      .map((part) => `${part.partNumber}:${part.etag}`)
      .join('|');
    return createHash('sha256').update(`${checksumSha256}\u0000${canonicalParts}`).digest('hex');
  }

  private completedResponse(session: UploadSessionView) {
    if (session.asset === null) throw new Error('Completed upload does not have an Asset');
    return {
      uploadId: session.id,
      projectId: session.projectId,
      role: session.role,
      status: session.status,
      asset: session.asset,
    };
  }

  private rightsResponse(rights: ReferenceRights) {
    return {
      basis: rights.basis,
      termsVersion: rights.termsVersion,
      acknowledgedAt: rights.acknowledgedAt.toISOString(),
      withdrawnAt: rights.withdrawnAt?.toISOString() ?? null,
      notice: '该确认仅记录用户声明，不代表系统对素材权属作出法律判断。',
    };
  }

  private toSessionResponse(session: UploadSessionView): UploadSessionResponse {
    return {
      id: session.id,
      projectId: session.projectId,
      role: session.role,
      status: session.status,
      originalName: session.originalName,
      contentType: session.contentType,
      expectedBytes: session.expectedBytes,
      objectKey: session.objectKey,
      expiresAt: session.expiresAt.toISOString(),
      multipartPartSizeBytes: this.policy.multipartPartSizeBytes,
    };
  }

  private assertSafeIdentifier(value: string, label: string): void {
    if (!SAFE_IDENTIFIER.test(value)) {
      throw new BadRequestException({
        code: 'INVALID_IDENTIFIER',
        message: `${label} 格式无效。`,
      });
    }
  }
}
