import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

import { MultipartUploadNotFoundError, StorageObjectNotFoundError } from './storage-errors';
import type {
  AbortMultipartUploadInput,
  CompleteMultipartUploadInput,
  CreateMultipartUploadInput,
  MultipartUpload,
  SignDownloadInput,
  SignedStorageRequest,
  SignUploadPartInput,
  StorageLocation,
  StoragePort,
  StoredObjectMetadata,
  WriteObjectInput,
} from './storage-port';
import {
  normalizeCompletedParts,
  normalizeStorageMetadata,
  validateExpiry,
  validatePartNumber,
  validateStorageLocation,
} from './storage-validation';

interface StoredObject {
  readonly body: Uint8Array;
  readonly contentType: string;
  readonly etag: string;
  readonly lastModified: string;
  readonly metadata: Readonly<Record<string, string>>;
}

interface PendingUpload {
  readonly bucket: string;
  readonly key: string;
  readonly contentType: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly parts: Map<number, { readonly body: Uint8Array; readonly etag: string }>;
}

export interface InMemoryStorageFakeOptions {
  readonly now?: () => Date;
}

const objectId = ({ bucket, key }: StorageLocation): string => `${bucket}\u0000${key}`;

const checksum = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export class InMemoryStorageFake implements StoragePort {
  private readonly now: () => Date;
  private readonly objects = new Map<string, StoredObject>();
  private readonly uploads = new Map<string, PendingUpload>();
  private uploadSequence = 0;

  constructor(options: InMemoryStorageFakeOptions = {}) {
    this.now = options.now ?? (() => new Date());
  }

  async createMultipartUpload(input: CreateMultipartUploadInput): Promise<MultipartUpload> {
    validateStorageLocation(input);
    if (input.contentType.trim().length === 0) {
      throw new TypeError('contentType must not be empty');
    }
    const uploadId = `upload-${String(++this.uploadSequence).padStart(6, '0')}`;
    this.uploads.set(uploadId, {
      bucket: input.bucket,
      key: input.key,
      contentType: input.contentType,
      metadata: normalizeStorageMetadata(input.metadata),
      parts: new Map(),
    });
    return { bucket: input.bucket, key: input.key, uploadId };
  }

  async signUploadPart(input: SignUploadPartInput): Promise<SignedStorageRequest> {
    validateStorageLocation(input);
    validatePartNumber(input.partNumber);
    validateExpiry(input.expiresInSeconds);
    this.requireUpload(input.uploadId, input);
    const expiresAt = new Date(this.now().getTime() + input.expiresInSeconds * 1_000).toISOString();
    const url = new URL('memory://storage/upload-part');
    url.searchParams.set('uploadId', input.uploadId);
    url.searchParams.set('partNumber', String(input.partNumber));
    url.searchParams.set('expiresAt', expiresAt);
    return { method: 'PUT', url: url.toString(), headers: {}, expiresAt };
  }

  async uploadSignedPart(urlValue: string, bytes: Uint8Array): Promise<{ etag: string }> {
    const url = this.parseSignedUrl(urlValue, '/upload-part');
    const uploadId = url.searchParams.get('uploadId') ?? '';
    const partNumber = Number(url.searchParams.get('partNumber'));
    const upload = this.requireUpload(uploadId);
    validatePartNumber(partNumber);
    const body = new Uint8Array(bytes);
    const etag = checksum(body);
    upload.parts.set(partNumber, { body, etag });
    return { etag };
  }

  async completeMultipartUpload(
    input: CompleteMultipartUploadInput,
  ): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    const upload = this.requireUpload(input.uploadId, input);
    const parts = normalizeCompletedParts(input.parts);
    const chunks = parts.map((part) => {
      const uploaded = upload.parts.get(part.partNumber);
      if (uploaded === undefined || uploaded.etag !== part.etag) {
        throw new Error(`Multipart part ${part.partNumber} or ETag does not match uploaded data`);
      }
      return uploaded.body;
    });
    const sizeBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
    const body = new Uint8Array(sizeBytes);
    let offset = 0;
    chunks.forEach((chunk) => {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    });
    const stored: StoredObject = {
      body,
      contentType: upload.contentType,
      etag: checksum(body),
      lastModified: this.now().toISOString(),
      metadata: { ...upload.metadata },
    };
    this.objects.set(objectId(input), stored);
    this.uploads.delete(input.uploadId);
    return this.metadata(input, stored);
  }

  async abortMultipartUpload(input: AbortMultipartUploadInput): Promise<void> {
    validateStorageLocation(input);
    const upload = this.uploads.get(input.uploadId);
    if (upload !== undefined && upload.bucket === input.bucket && upload.key === input.key) {
      this.uploads.delete(input.uploadId);
    }
  }

  async signDownload(input: SignDownloadInput): Promise<SignedStorageRequest> {
    validateStorageLocation(input);
    validateExpiry(input.expiresInSeconds);
    this.requireObject(input);
    const expiresAt = new Date(this.now().getTime() + input.expiresInSeconds * 1_000).toISOString();
    const url = new URL('memory://storage/download');
    url.searchParams.set('bucket', input.bucket);
    url.searchParams.set('key', input.key);
    url.searchParams.set('expiresAt', expiresAt);
    return { method: 'GET', url: url.toString(), headers: {}, expiresAt };
  }

  async downloadSigned(urlValue: string): Promise<Uint8Array> {
    const url = this.parseSignedUrl(urlValue, '/download');
    const location = {
      bucket: url.searchParams.get('bucket') ?? '',
      key: url.searchParams.get('key') ?? '',
    };
    validateStorageLocation(location);
    return new Uint8Array(this.requireObject(location).body);
  }

  async headObject(input: StorageLocation): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    return this.metadata(input, this.requireObject(input));
  }

  async readObject(input: StorageLocation): Promise<Readable> {
    validateStorageLocation(input);
    return Readable.from([Buffer.from(this.requireObject(input).body)]);
  }

  async writeObject(input: WriteObjectInput): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    if (input.body.byteLength === 0 || input.contentType.trim().length === 0) {
      throw new TypeError('Stored object body and content type are required');
    }
    const body = new Uint8Array(input.body);
    const stored: StoredObject = {
      body,
      contentType: input.contentType,
      etag: checksum(body),
      lastModified: this.now().toISOString(),
      metadata: normalizeStorageMetadata(input.metadata),
    };
    this.objects.set(objectId(input), stored);
    return this.metadata(input, stored);
  }

  async deleteObject(input: StorageLocation): Promise<void> {
    validateStorageLocation(input);
    this.objects.delete(objectId(input));
  }

  private parseSignedUrl(value: string, expectedPath: string): URL {
    const url = new URL(value);
    if (url.protocol !== 'memory:' || url.hostname !== 'storage' || url.pathname !== expectedPath) {
      throw new Error('Invalid in-memory signed URL');
    }
    const expiresAt = Date.parse(url.searchParams.get('expiresAt') ?? '');
    if (!Number.isFinite(expiresAt) || expiresAt < this.now().getTime()) {
      throw new Error('In-memory signed URL has expired');
    }
    return url;
  }

  private requireUpload(uploadId: string, location?: StorageLocation): PendingUpload {
    const upload = this.uploads.get(uploadId);
    if (
      upload === undefined ||
      (location !== undefined && (upload.bucket !== location.bucket || upload.key !== location.key))
    ) {
      throw new MultipartUploadNotFoundError(uploadId);
    }
    return upload;
  }

  private requireObject(input: StorageLocation): StoredObject {
    const stored = this.objects.get(objectId(input));
    if (stored === undefined) {
      throw new StorageObjectNotFoundError(input.bucket, input.key);
    }
    return stored;
  }

  private metadata(input: StorageLocation, stored: StoredObject): StoredObjectMetadata {
    return {
      bucket: input.bucket,
      key: input.key,
      sizeBytes: stored.body.byteLength,
      etag: stored.etag,
      contentType: stored.contentType,
      lastModified: stored.lastModified,
      metadata: { ...stored.metadata },
    };
  }
}
