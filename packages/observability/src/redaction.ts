import { Buffer } from 'node:buffer';

export type RedactedLogValue =
  null | boolean | number | string | RedactedLogValue[] | { [key: string]: RedactedLogValue };

export interface LogRedactionOptions {
  maxStringLength?: number;
  maxArrayLength?: number;
  maxObjectKeys?: number;
  maxDepth?: number;
}

interface ResolvedRedactionOptions {
  maxStringLength: number;
  maxArrayLength: number;
  maxObjectKeys: number;
  maxDepth: number;
}

const DEFAULT_OPTIONS: ResolvedRedactionOptions = {
  maxStringLength: 2_000,
  maxArrayLength: 50,
  maxObjectKeys: 50,
  maxDepth: 6,
};

const REDACTED = '[REDACTED]';
const REDACTED_CONTENT = '[REDACTED_CONTENT]';

const SENSITIVE_FIELDS = new Set([
  'apikey',
  'openaiapikey',
  'accesskey',
  'accesskeyid',
  'awsaccesskeyid',
  'secretaccesskey',
  'awssecretaccesskey',
  'authorization',
  'proxyauthorization',
  'cookie',
  'setcookie',
  'password',
  'clientsecret',
  'accesstoken',
  'refreshtoken',
  'idtoken',
  'sessiontoken',
  'securitytoken',
  'credential',
]);

const CONTENT_FIELDS = new Set([
  'transcript',
  'transcription',
  'transcriptsegments',
  'fulltranscript',
  'ocr',
  'ocrtext',
  'ocrresult',
  'prompt',
  'promptinput',
  'systemprompt',
  'userprompt',
  'rawprompt',
  'modelinput',
  'untrustedinput',
  'input',
  'rawinput',
  'rawoutput',
  'requestbody',
  'responsebody',
  'modeloutput',
  'mediacontent',
  'imagebytes',
  'audiobytes',
  'videobytes',
]);

const SIGNED_QUERY_FIELDS = new Set([
  'x-amz-algorithm',
  'x-amz-credential',
  'x-amz-date',
  'x-amz-expires',
  'x-amz-security-token',
  'x-amz-signature',
  'x-amz-signedheaders',
  'awsaccesskeyid',
  'signature',
  'expires',
  'key-pair-id',
  'googleaccessid',
  'x-goog-signature',
  'x-goog-credential',
  'token',
  'sig',
]);

const normalizeField = (field: string): string => field.replace(/[^A-Za-z0-9]/gu, '').toLowerCase();

const redactSignedUrl = (candidate: string): string => {
  try {
    const url = new URL(candidate);
    const containsSignature = [...url.searchParams.keys()].some((key) =>
      SIGNED_QUERY_FIELDS.has(key.toLowerCase()),
    );
    if (!containsSignature) {
      return candidate;
    }
    return `${url.origin}${url.pathname}?[REDACTED_QUERY]`;
  } catch {
    return candidate;
  }
};

const redactStringPatterns = (value: string): string => {
  const withoutSignedQueries = value.replace(/https?:\/\/[^\s"'<>]+/giu, redactSignedUrl);
  return withoutSignedQueries
    .replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{12,}\b/giu, REDACTED)
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu, REDACTED)
    .replace(/\b(?:Cookie|Set-Cookie)\s*:\s*[^\r\n]+/giu, `Cookie: ${REDACTED}`)
    .replace(/\b(?:AWS_SECRET_ACCESS_KEY|AWS_SESSION_TOKEN)\s*=\s*[^\s,;]+/giu, REDACTED)
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/giu, `Bearer ${REDACTED}`)
    .replace(/\bBasic\s+[A-Za-z0-9+/=]+/giu, `Basic ${REDACTED}`)
    .replace(/\b(?:api[_-]?key|access[_-]?token|secret)\s*[=:]\s*[^\s,;]+/giu, REDACTED);
};

const truncateString = (value: string, maximum: number): string => {
  if (value.length <= maximum) {
    return value;
  }
  return `${value.slice(0, maximum)}...[TRUNCATED:${value.length - maximum} chars]`;
};

const resolveOptions = (options: LogRedactionOptions): ResolvedRedactionOptions => {
  const resolved = { ...DEFAULT_OPTIONS, ...options };
  if (
    !Number.isInteger(resolved.maxStringLength) ||
    resolved.maxStringLength < 1 ||
    !Number.isInteger(resolved.maxArrayLength) ||
    resolved.maxArrayLength < 1 ||
    !Number.isInteger(resolved.maxObjectKeys) ||
    resolved.maxObjectKeys < 1 ||
    !Number.isInteger(resolved.maxDepth) ||
    resolved.maxDepth < 1
  ) {
    throw new RangeError('Log redaction limits must be positive integers');
  }
  return resolved;
};

const binarySize = (value: unknown): number | null => {
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return value.byteLength;
  }
  if (value instanceof ArrayBuffer || value instanceof SharedArrayBuffer) {
    return value.byteLength;
  }
  if (ArrayBuffer.isView(value)) {
    return value.byteLength;
  }
  if (typeof Blob !== 'undefined' && value instanceof Blob) {
    return value.size;
  }
  return null;
};

const sanitizeKey = (key: string, index: number): string => {
  const sanitized = redactStringPatterns(key);
  return sanitized === key ? key : `[REDACTED_KEY_${index}]`;
};

const redactDeep = (
  value: unknown,
  options: ResolvedRedactionOptions,
  depth: number,
  ancestors: WeakSet<object>,
): RedactedLogValue => {
  if (value === null) {
    return null;
  }
  if (typeof value === 'string') {
    return truncateString(redactStringPatterns(value), options.maxStringLength);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : `[${String(value)}]`;
  }
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'bigint') {
    return `${value.toString()}n`;
  }
  if (typeof value === 'undefined') {
    return '[UNDEFINED]';
  }
  if (typeof value === 'symbol') {
    return '[SYMBOL]';
  }
  if (typeof value === 'function') {
    return '[FUNCTION]';
  }

  const size = binarySize(value);
  if (size !== null) {
    return `[REDACTED_BINARY:${size} bytes]`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? '[INVALID_DATE]' : value.toISOString();
  }
  if (value instanceof URL) {
    return truncateString(redactStringPatterns(value.toString()), options.maxStringLength);
  }
  if (value instanceof Error) {
    return {
      name: truncateString(redactStringPatterns(value.name), options.maxStringLength),
      message: truncateString(redactStringPatterns(value.message), options.maxStringLength),
    };
  }
  if (depth >= options.maxDepth) {
    return '[MAX_DEPTH]';
  }
  if (ancestors.has(value)) {
    return '[CIRCULAR]';
  }

  ancestors.add(value);
  try {
    if (Array.isArray(value)) {
      const visible = value
        .slice(0, options.maxArrayLength)
        .map((entry) => redactDeep(entry, options, depth + 1, ancestors));
      if (value.length > options.maxArrayLength) {
        visible.push(`[TRUNCATED:${value.length - options.maxArrayLength} items]`);
      }
      return visible;
    }

    const result: Record<string, RedactedLogValue> = {};
    const keys = Object.keys(value).sort();
    const visibleKeys = keys.slice(0, options.maxObjectKeys);
    visibleKeys.forEach((key, index) => {
      const outputKey = sanitizeKey(key, index);
      const normalizedKey = normalizeField(key);
      if (SENSITIVE_FIELDS.has(normalizedKey)) {
        result[outputKey] = REDACTED;
        return;
      }
      if (CONTENT_FIELDS.has(normalizedKey)) {
        result[outputKey] = REDACTED_CONTENT;
        return;
      }
      try {
        result[outputKey] = redactDeep(
          (value as Record<string, unknown>)[key],
          options,
          depth + 1,
          ancestors,
        );
      } catch {
        result[outputKey] = '[UNREADABLE]';
      }
    });
    if (keys.length > options.maxObjectKeys) {
      result.__truncatedKeys = `[TRUNCATED:${keys.length - options.maxObjectKeys} keys]`;
    }
    return result;
  } finally {
    ancestors.delete(value);
  }
};

export const redactLogValue = (
  value: unknown,
  options: LogRedactionOptions = {},
): RedactedLogValue => redactDeep(value, resolveOptions(options), 0, new WeakSet());

export const serializeLogValue = (value: unknown, options: LogRedactionOptions = {}): string =>
  JSON.stringify(redactLogValue(value, options));
