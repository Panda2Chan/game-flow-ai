import { InvalidStorageLocationError } from './storage-errors';
import type { MultipartPart, StorageLocation } from './storage-port';

const BUCKET_PATTERN = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u;
const METADATA_KEY_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u;
const WINDOWS_ABSOLUTE_PATH = /^[a-z]:\//iu;
const URI_ABSOLUTE_PATH = /^[a-z][a-z0-9+.-]*:\/\//iu;

const containsControlCharacter = (value: string): boolean =>
  Array.from(value).some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || codePoint === 127;
  });

export const validateStorageLocation = ({ bucket, key }: StorageLocation): void => {
  if (
    !BUCKET_PATTERN.test(bucket) ||
    bucket.includes('..') ||
    bucket.includes('.-') ||
    bucket.includes('-.')
  ) {
    throw new InvalidStorageLocationError('Storage bucket name is invalid');
  }
  if (
    key.length === 0 ||
    key.startsWith('/') ||
    WINDOWS_ABSOLUTE_PATH.test(key) ||
    URI_ABSOLUTE_PATH.test(key) ||
    key.includes('..') ||
    key.includes('\\') ||
    containsControlCharacter(key) ||
    Buffer.byteLength(key, 'utf8') > 1_024
  ) {
    throw new InvalidStorageLocationError('Storage object key is unsafe');
  }
};

export const validateExpiry = (expiresInSeconds: number): void => {
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 1 || expiresInSeconds > 604_800) {
    throw new InvalidStorageLocationError(
      'Signed request expiry must be between 1 and 604800 seconds',
    );
  }
};

export const validatePartNumber = (partNumber: number): void => {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
    throw new InvalidStorageLocationError('Multipart partNumber must be between 1 and 10000');
  }
};

export const normalizeCompletedParts = (parts: readonly MultipartPart[]): MultipartPart[] => {
  if (parts.length < 1 || parts.length > 10_000) {
    throw new InvalidStorageLocationError('Multipart completion requires 1 to 10000 parts');
  }

  const sorted = [...parts].sort((left, right) => left.partNumber - right.partNumber);
  sorted.forEach((part, index) => {
    validatePartNumber(part.partNumber);
    if (part.etag.trim().length === 0) {
      throw new InvalidStorageLocationError('Multipart ETag must not be empty');
    }
    if (index > 0 && sorted[index - 1]?.partNumber === part.partNumber) {
      throw new InvalidStorageLocationError('Multipart partNumber must be unique');
    }
  });
  return sorted;
};

export const normalizeStorageMetadata = (
  metadata: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> => {
  const normalized: Record<string, string> = {};
  for (const [rawKey, value] of Object.entries(metadata ?? {})) {
    const key = rawKey.trim().toLowerCase();
    if (!METADATA_KEY_PATTERN.test(key)) {
      throw new InvalidStorageLocationError('Storage metadata key is invalid');
    }
    if (containsControlCharacter(value)) {
      throw new InvalidStorageLocationError('Storage metadata value contains control characters');
    }
    if (normalized[key] !== undefined && normalized[key] !== value) {
      throw new InvalidStorageLocationError('Storage metadata keys collide after normalization');
    }
    normalized[key] = value;
  }
  return normalized;
};
