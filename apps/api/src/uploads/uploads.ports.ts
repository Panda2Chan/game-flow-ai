import type { StoragePort } from '@gameflow/storage';

export type UploadRole = 'SOURCE_VIDEO' | 'REFERENCE_VIDEO';
export type UploadStatus =
  'PENDING' | 'UPLOADING' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED' | 'FAILED' | 'WITHDRAWN';
export type ReferenceRightsBasis = 'OWNED' | 'LICENSED' | 'PUBLIC_DOMAIN' | 'OTHER_AUTHORIZED';

export interface AssetView {
  readonly id: string;
  readonly objectKey: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly status: 'QUARANTINED';
}

export interface ReferenceRights {
  readonly basis: ReferenceRightsBasis;
  readonly termsVersion: string;
  readonly acknowledgedAt: Date;
  readonly withdrawnAt: Date | null;
}

export interface UploadSessionView {
  readonly id: string;
  readonly projectId: string;
  readonly role: UploadRole;
  readonly status: UploadStatus;
  readonly originalName: string;
  readonly contentType: string;
  readonly expectedBytes: number;
  readonly bucket: string;
  readonly objectKey: string;
  readonly multipartId: string;
  readonly expiresAt: Date;
  readonly rights: ReferenceRights | null;
  readonly asset: AssetView | null;
  readonly completionFingerprint: string | null;
}

export type CreateUploadSessionRecord = Omit<
  UploadSessionView,
  'status' | 'rights' | 'asset' | 'completionFingerprint'
>;

export interface UploadRepositoryPort {
  projectExists(projectId: string): Promise<boolean>;
  findSession(uploadId: string): Promise<UploadSessionView | null>;
  findProjectUploadByRole(projectId: string, role: UploadRole): Promise<UploadSessionView | null>;
  createSession(input: CreateUploadSessionRecord): Promise<UploadSessionView>;
  markUploading(uploadId: string): Promise<UploadSessionView>;
  markExpired(uploadId: string): Promise<UploadSessionView>;
  markFailed(uploadId: string): Promise<UploadSessionView>;
  cancelSession(uploadId: string): Promise<UploadSessionView>;
  completeSession(input: {
    uploadId: string;
    completionFingerprint: string;
    checksumSha256: string;
    sizeBytes: number;
  }): Promise<UploadSessionView>;
  confirmReferenceRights(uploadId: string, rights: ReferenceRights): Promise<UploadSessionView>;
  withdrawReference(projectId: string, withdrawnAt: Date): Promise<UploadSessionView | null>;
  getReference(projectId: string): Promise<UploadSessionView | null>;
}

export interface UploadPolicy {
  readonly bucket: string;
  readonly sessionTtlSeconds: number;
  readonly signedUrlTtlSeconds: number;
  readonly multipartPartSizeBytes: number;
  readonly sourceMaxBytes: number;
  readonly referenceMaxBytes: number;
}

export interface UploadClock {
  now(): Date;
}

export interface UploadIdGenerator {
  next(): string;
}

export const UPLOAD_REPOSITORY = Symbol('UPLOAD_REPOSITORY');
export const UPLOAD_STORAGE = Symbol('UPLOAD_STORAGE');
export const UPLOAD_POLICY = Symbol('UPLOAD_POLICY');
export const UPLOAD_CLOCK = Symbol('UPLOAD_CLOCK');
export const UPLOAD_ID_GENERATOR = Symbol('UPLOAD_ID_GENERATOR');

export type UploadStoragePort = StoragePort;
