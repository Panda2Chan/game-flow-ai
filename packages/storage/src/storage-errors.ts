export class InvalidStorageLocationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStorageLocationError';
  }
}

export class StorageObjectNotFoundError extends Error {
  constructor(bucket: string, key: string) {
    super(`Storage object was not found: ${bucket}/${key}`);
    this.name = 'StorageObjectNotFoundError';
  }
}

export class MultipartUploadNotFoundError extends Error {
  constructor(uploadId: string) {
    super(`Multipart upload was not found: ${uploadId}`);
    this.name = 'MultipartUploadNotFoundError';
  }
}
