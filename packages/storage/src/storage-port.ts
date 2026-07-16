import type { Readable } from 'node:stream';

export interface StorageLocation {
  readonly bucket: string;
  readonly key: string;
}

export interface SignedStorageRequest {
  readonly method: 'GET' | 'PUT';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly expiresAt: string;
}

export interface MultipartUpload {
  readonly bucket: string;
  readonly key: string;
  readonly uploadId: string;
}

export interface MultipartPart {
  readonly partNumber: number;
  readonly etag: string;
}

export interface StoredObjectMetadata extends StorageLocation {
  readonly sizeBytes: number;
  readonly etag: string;
  readonly contentType?: string;
  readonly lastModified?: string;
  readonly metadata: Readonly<Record<string, string>>;
}

export interface CreateMultipartUploadInput extends StorageLocation {
  readonly contentType: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface SignUploadPartInput extends StorageLocation {
  readonly uploadId: string;
  readonly partNumber: number;
  readonly expiresInSeconds: number;
}

export interface CompleteMultipartUploadInput extends StorageLocation {
  readonly uploadId: string;
  readonly parts: readonly MultipartPart[];
}

export interface AbortMultipartUploadInput extends StorageLocation {
  readonly uploadId: string;
}

export interface SignDownloadInput extends StorageLocation {
  readonly expiresInSeconds: number;
}

export interface WriteObjectInput extends StorageLocation {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

export interface StoragePort {
  createMultipartUpload(input: CreateMultipartUploadInput): Promise<MultipartUpload>;
  signUploadPart(input: SignUploadPartInput): Promise<SignedStorageRequest>;
  completeMultipartUpload(input: CompleteMultipartUploadInput): Promise<StoredObjectMetadata>;
  abortMultipartUpload(input: AbortMultipartUploadInput): Promise<void>;
  signDownload(input: SignDownloadInput): Promise<SignedStorageRequest>;
  headObject(input: StorageLocation): Promise<StoredObjectMetadata>;
  readObject(input: StorageLocation): Promise<Readable>;
  writeObject(input: WriteObjectInput): Promise<StoredObjectMetadata>;
  deleteObject(input: StorageLocation): Promise<void>;
}
