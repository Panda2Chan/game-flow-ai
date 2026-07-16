import { BadRequestException } from '@nestjs/common';
import { createUploadInputSchema, rightsBasisSchema } from '@gameflow/contracts';
import type { MultipartPart } from '@gameflow/storage';

import type { ReferenceRightsBasis, UploadRole } from './uploads.ports';

interface CreateUploadRequest {
  readonly role: UploadRole;
  readonly filename: string;
  readonly contentType: 'video/mp4' | 'video/quicktime';
  readonly sizeBytes: number;
}

interface CompleteUploadRequest {
  readonly parts: readonly MultipartPart[];
  readonly checksumSha256: string;
}

interface ConfirmRightsRequest {
  readonly basis: ReferenceRightsBasis;
  readonly termsVersion: string;
  readonly acknowledged: true;
}

const invalidInput = (message: string): BadRequestException =>
  new BadRequestException({ code: 'INVALID_UPLOAD_INPUT', message });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasOnlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => {
  const allowed = new Set(keys);
  return Object.keys(value).every((key) => allowed.has(key));
};

export const parseCreateUploadRequest = (body: unknown): CreateUploadRequest => {
  const result = createUploadInputSchema.omit({ rights: true }).strict().safeParse(body);
  if (!result.success) {
    throw invalidInput(
      '上传请求必须只包含角色、文件名、受支持 MIME 和声明大小；不接受第三方 URL。',
    );
  }
  return result.data;
};

export const parseCompleteUploadRequest = (body: unknown): CompleteUploadRequest => {
  if (
    !isRecord(body) ||
    !hasOnlyKeys(body, ['parts', 'checksumSha256']) ||
    !Array.isArray(body.parts) ||
    body.parts.length === 0 ||
    typeof body.checksumSha256 !== 'string' ||
    !/^[a-f0-9]{64}$/u.test(body.checksumSha256)
  ) {
    throw invalidInput('完成请求必须包含分片 ETag 和小写 SHA-256。');
  }
  const parts = body.parts.map((part) => {
    if (
      !isRecord(part) ||
      !hasOnlyKeys(part, ['partNumber', 'etag']) ||
      !Number.isInteger(part.partNumber) ||
      (part.partNumber as number) < 1 ||
      (part.partNumber as number) > 10_000 ||
      typeof part.etag !== 'string' ||
      part.etag.trim().length === 0
    ) {
      throw invalidInput('每个分片必须包含有效 partNumber 和 ETag。');
    }
    return { partNumber: part.partNumber as number, etag: part.etag };
  });
  if (new Set(parts.map(({ partNumber }) => partNumber)).size !== parts.length) {
    throw invalidInput('分片编号不得重复。');
  }
  return { parts, checksumSha256: body.checksumSha256 };
};

export const parseConfirmRightsRequest = (body: unknown): ConfirmRightsRequest => {
  if (
    !isRecord(body) ||
    !hasOnlyKeys(body, ['basis', 'termsVersion', 'acknowledged']) ||
    !rightsBasisSchema.safeParse(body.basis).success ||
    typeof body.termsVersion !== 'string' ||
    body.termsVersion.trim().length < 1 ||
    body.termsVersion.trim().length > 32 ||
    body.acknowledged !== true
  ) {
    throw invalidInput('参考素材权限确认内容无效。');
  }
  return {
    basis: body.basis as ReferenceRightsBasis,
    termsVersion: body.termsVersion.trim(),
    acknowledged: true,
  };
};
