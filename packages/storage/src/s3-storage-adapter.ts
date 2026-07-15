import { Readable } from 'node:stream';

import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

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

export interface S3StorageAdapterConfig {
  readonly client?: S3Client;
  readonly region?: string;
  readonly endpoint?: string;
  readonly publicEndpoint?: string;
  readonly forcePathStyle?: boolean;
  readonly credentials?: {
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
    readonly sessionToken?: string;
  };
  readonly now?: () => Date;
}

const isNotFound = (error: unknown): boolean => {
  if (!(error instanceof Error)) {
    return false;
  }
  const status = (error as Error & { $metadata?: { httpStatusCode?: number } }).$metadata
    ?.httpStatusCode;
  return status === 404 || error.name === 'NotFound' || error.name === 'NoSuchKey';
};

const isMissingUpload = (error: unknown): boolean =>
  error instanceof Error && (error.name === 'NoSuchUpload' || isNotFound(error));

const normalizeEtag = (etag: string | undefined): string => etag?.replace(/^"|"$/gu, '') ?? '';

export class S3StorageAdapter implements StoragePort {
  private readonly client: S3Client;
  private readonly signingClient: S3Client;
  private readonly now: () => Date;

  constructor(config: S3StorageAdapterConfig) {
    const createClient = (endpoint: string | undefined): S3Client =>
      new S3Client({
        region: config.region ?? 'us-east-1',
        ...(endpoint === undefined ? {} : { endpoint }),
        ...(config.forcePathStyle === undefined ? {} : { forcePathStyle: config.forcePathStyle }),
        ...(config.credentials === undefined ? {} : { credentials: config.credentials }),
      });
    this.client = config.client ?? createClient(config.endpoint);
    this.signingClient =
      config.publicEndpoint === undefined ? this.client : createClient(config.publicEndpoint);
    this.now = config.now ?? (() => new Date());
  }

  async createMultipartUpload(input: CreateMultipartUploadInput): Promise<MultipartUpload> {
    validateStorageLocation(input);
    const metadata = normalizeStorageMetadata(input.metadata);
    const response = await this.client.send(
      new CreateMultipartUploadCommand({
        Bucket: input.bucket,
        Key: input.key,
        ContentType: input.contentType,
        ...(Object.keys(metadata).length === 0 ? {} : { Metadata: { ...metadata } }),
      }),
    );
    if (response.UploadId === undefined) {
      throw new Error('S3 did not return an upload ID');
    }
    return { bucket: input.bucket, key: input.key, uploadId: response.UploadId };
  }

  async signUploadPart(input: SignUploadPartInput): Promise<SignedStorageRequest> {
    validateStorageLocation(input);
    validatePartNumber(input.partNumber);
    validateExpiry(input.expiresInSeconds);
    const url = await getSignedUrl(
      this.signingClient,
      new UploadPartCommand({
        Bucket: input.bucket,
        Key: input.key,
        UploadId: input.uploadId,
        PartNumber: input.partNumber,
      }),
      { expiresIn: input.expiresInSeconds },
    );
    return this.signedRequest('PUT', url, input.expiresInSeconds);
  }

  async completeMultipartUpload(
    input: CompleteMultipartUploadInput,
  ): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    const parts = normalizeCompletedParts(input.parts);
    try {
      await this.client.send(
        new CompleteMultipartUploadCommand({
          Bucket: input.bucket,
          Key: input.key,
          UploadId: input.uploadId,
          MultipartUpload: {
            Parts: parts.map((part) => ({ ETag: part.etag, PartNumber: part.partNumber })),
          },
        }),
      );
    } catch (error) {
      if (isMissingUpload(error)) {
        throw new MultipartUploadNotFoundError(input.uploadId);
      }
      throw error;
    }
    return this.headObject(input);
  }

  async abortMultipartUpload(input: AbortMultipartUploadInput): Promise<void> {
    validateStorageLocation(input);
    try {
      await this.client.send(
        new AbortMultipartUploadCommand({
          Bucket: input.bucket,
          Key: input.key,
          UploadId: input.uploadId,
        }),
      );
    } catch (error) {
      if (!isMissingUpload(error)) {
        throw error;
      }
    }
  }

  async signDownload(input: SignDownloadInput): Promise<SignedStorageRequest> {
    validateStorageLocation(input);
    validateExpiry(input.expiresInSeconds);
    const url = await getSignedUrl(
      this.signingClient,
      new GetObjectCommand({ Bucket: input.bucket, Key: input.key }),
      { expiresIn: input.expiresInSeconds },
    );
    return this.signedRequest('GET', url, input.expiresInSeconds);
  }

  async headObject(input: StorageLocation): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    try {
      const response = await this.client.send(
        new HeadObjectCommand({ Bucket: input.bucket, Key: input.key }),
      );
      return {
        bucket: input.bucket,
        key: input.key,
        sizeBytes: response.ContentLength ?? 0,
        etag: normalizeEtag(response.ETag),
        ...(response.ContentType === undefined ? {} : { contentType: response.ContentType }),
        ...(response.LastModified === undefined
          ? {}
          : { lastModified: response.LastModified.toISOString() }),
        metadata: { ...(response.Metadata ?? {}) },
      };
    } catch (error) {
      if (isNotFound(error)) {
        throw new StorageObjectNotFoundError(input.bucket, input.key);
      }
      throw error;
    }
  }

  async readObject(input: StorageLocation): Promise<Readable> {
    validateStorageLocation(input);
    try {
      const response = await this.client.send(
        new GetObjectCommand({ Bucket: input.bucket, Key: input.key }),
      );
      if (response.Body === undefined) {
        throw new Error('S3 object response did not include a body');
      }
      if (response.Body instanceof Readable) {
        return response.Body;
      }
      const transformable = response.Body as { transformToByteArray?: () => Promise<Uint8Array> };
      if (transformable.transformToByteArray !== undefined) {
        return Readable.from([Buffer.from(await transformable.transformToByteArray())]);
      }
      throw new Error('S3 object body cannot be converted to a Node.js readable stream');
    } catch (error) {
      if (isNotFound(error)) {
        throw new StorageObjectNotFoundError(input.bucket, input.key);
      }
      throw error;
    }
  }

  async writeObject(input: WriteObjectInput): Promise<StoredObjectMetadata> {
    validateStorageLocation(input);
    if (input.body.byteLength === 0 || input.contentType.trim().length === 0) {
      throw new TypeError('Stored object body and content type are required');
    }
    const metadata = normalizeStorageMetadata(input.metadata);
    await this.client.send(
      new PutObjectCommand({
        Body: input.body,
        Bucket: input.bucket,
        ContentType: input.contentType,
        Key: input.key,
        ...(Object.keys(metadata).length === 0 ? {} : { Metadata: { ...metadata } }),
      }),
    );
    return this.headObject(input);
  }

  async deleteObject(input: StorageLocation): Promise<void> {
    validateStorageLocation(input);
    await this.client.send(new DeleteObjectCommand({ Bucket: input.bucket, Key: input.key }));
  }

  private signedRequest(
    method: SignedStorageRequest['method'],
    url: string,
    expiresInSeconds: number,
  ): SignedStorageRequest {
    return {
      method,
      url,
      headers: {},
      expiresAt: new Date(this.now().getTime() + expiresInSeconds * 1_000).toISOString(),
    };
  }
}
