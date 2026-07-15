export interface ObservabilityContext {
  readonly requestId: string;
  readonly projectId?: string;
  readonly runId?: string;
  readonly stageRunId?: string;
  readonly jobId?: string;
}

export type ObservabilityContextExtension = Partial<ObservabilityContext>;

const CONTEXT_KEYS = ['requestId', 'projectId', 'runId', 'stageRunId', 'jobId'] as const;
type ContextKey = (typeof CONTEXT_KEYS)[number];

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SECRET_LIKE_ID_PATTERN = /^(?:sk-(?:proj-)?|AKIA|ASIA)/iu;

export class InvalidObservabilityContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidObservabilityContextError';
  }
}

export class ContextConflictError extends Error {
  constructor(readonly key: ContextKey) {
    super(`Child observability context cannot replace ${key}`);
    this.name = 'ContextConflictError';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const validateRawContext = (
  raw: unknown,
  requireRequestId: boolean,
): Record<ContextKey, string | undefined> => {
  if (!isRecord(raw)) {
    throw new InvalidObservabilityContextError('Observability context must be an object');
  }
  const unknownKeys = Object.keys(raw).filter((key) => !CONTEXT_KEYS.includes(key as ContextKey));
  if (unknownKeys.length > 0) {
    throw new InvalidObservabilityContextError(
      `Observability context contains unsupported fields: ${unknownKeys.join(', ')}`,
    );
  }

  const validated = {} as Record<ContextKey, string | undefined>;
  for (const key of CONTEXT_KEYS) {
    const value = raw[key];
    if (value === undefined) {
      validated[key] = undefined;
      continue;
    }
    if (
      typeof value !== 'string' ||
      !ID_PATTERN.test(value) ||
      SECRET_LIKE_ID_PATTERN.test(value)
    ) {
      throw new InvalidObservabilityContextError(`${key} is invalid`);
    }
    validated[key] = value;
  }
  if (requireRequestId && validated.requestId === undefined) {
    throw new InvalidObservabilityContextError('requestId is required');
  }
  return validated;
};

const compactContext = (context: Record<ContextKey, string | undefined>): ObservabilityContext => {
  const result: Record<string, string> = { requestId: context.requestId as string };
  for (const key of CONTEXT_KEYS.slice(1)) {
    const value = context[key];
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return Object.freeze(result) as unknown as ObservabilityContext;
};

export const createObservabilityContext = (input: ObservabilityContext): ObservabilityContext =>
  compactContext(validateRawContext(input, true));

export const deriveObservabilityContext = (
  parent: ObservabilityContext,
  extension: ObservabilityContextExtension,
): ObservabilityContext => {
  const validatedParent = validateRawContext(parent, true);
  const validatedExtension = validateRawContext(extension, false);
  const next = { ...validatedParent };

  for (const key of CONTEXT_KEYS) {
    const childValue = validatedExtension[key];
    if (childValue === undefined) {
      continue;
    }
    const parentValue = validatedParent[key];
    if (parentValue !== undefined && parentValue !== childValue) {
      throw new ContextConflictError(key);
    }
    next[key] = childValue;
  }
  return compactContext(next);
};
