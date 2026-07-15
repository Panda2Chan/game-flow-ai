import { createHash } from 'node:crypto';

type JsonPrimitive = boolean | number | string | null;
type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface StageInputFingerprint {
  assetChecksums: string[];
  stageVersion: string;
  promptVersionId?: string;
  modelId?: string;
  runParameters: Record<string, unknown>;
  reference?: {
    assetChecksum: string;
    styleProfileVersionId: string;
    dimensions: string[];
  };
  originalityRuleVersion?: string;
}

function canonicalize(value: unknown): JsonValue {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map(canonicalize);
  }

  if (typeof value === 'object') {
    return Object.entries(value)
      .filter((entry) => entry[1] !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .reduce<Record<string, JsonValue>>((result, [key, entryValue]) => {
        result[key] = canonicalize(entryValue);
        return result;
      }, {});
  }

  throw new TypeError(`Unsupported stage input value: ${typeof value}`);
}

export function computeStageInputHash(input: StageInputFingerprint): string {
  const normalized = {
    ...input,
    assetChecksums: [...input.assetChecksums].sort(),
    reference: input.reference
      ? {
          ...input.reference,
          dimensions: [...input.reference.dimensions].sort(),
        }
      : undefined,
  };

  return createHash('sha256')
    .update(JSON.stringify(canonicalize(normalized)))
    .digest('hex');
}
