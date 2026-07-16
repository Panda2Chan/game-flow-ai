import { createHash } from 'node:crypto';

import type {
  AiProviderBundle,
  CoverBackgroundInput,
  CoverBackgroundOutput,
  HighlightAnalysisInput,
  HighlightAnalysisOutput,
  PlatformTitlesInput,
  PlatformTitlesOutput,
  ProviderMetadata,
  ProviderUsage,
  ReferenceStyleAnalysisInput,
  ReferenceStyleAnalysisOutput,
  ScriptGenerationInput,
  ScriptOutput,
  SpeechInput,
  SpeechOutput,
  SubtitleAlignmentInput,
  SubtitleAlignmentOutput,
  TranscriptionInput,
  TranscriptionOutput,
} from '@gameflow/ai';

export type GenerationOperation =
  | 'TRANSCRIPTION'
  | 'HIGHLIGHT_ANALYSIS'
  | 'REFERENCE_STYLE_ANALYSIS'
  | 'SCRIPT_GENERATION'
  | 'SPEECH_SYNTHESIS'
  | 'SUBTITLE_ALIGNMENT'
  | 'TITLE_GENERATION'
  | 'COVER_BACKGROUND';

export interface GenerationOperationConfig {
  provider: string;
  model: string;
  promptVersion: string;
}

export interface GenerationBudgetPolicy {
  maxTotalFrames: number;
  maxTotalAudioSeconds: number;
  maxConcurrentCalls: number;
  maxAttemptsPerCall: number;
}

export interface GenerationPrice {
  inputTokensPerMillionUsd?: number;
  outputTokensPerMillionUsd?: number;
  audioInputSecondUsd?: number;
  audioOutputSecondUsd?: number;
  generatedImageUsd?: number;
}

export type GenerationCost =
  { status: 'KNOWN'; currency: 'USD'; estimatedCostUsd: number } | { status: 'UNKNOWN' };

export interface GenerationInputMetrics {
  frameCount: number;
  audioInputSeconds: number;
}

export interface GenerationAuditError {
  category: string;
  retryable: boolean;
  httpStatus?: number;
}

export interface GenerationAuditRecord {
  operation: GenerationOperation;
  inputHash: string;
  attempt: number;
  status: 'SUCCEEDED' | 'FAILED' | 'REJECTED';
  provider: string;
  model: string;
  promptVersion: string;
  inputMetrics: GenerationInputMetrics;
  usage: ProviderUsage;
  attemptDurationMs: number;
  providerDurationMs: number | null;
  cost: GenerationCost;
  error?: GenerationAuditError;
}

export type GenerationClaim =
  { disposition: 'EXECUTE' } | { disposition: 'REUSE_SUCCEEDED' } | { disposition: 'IN_PROGRESS' };

export interface GenerationCompletion {
  operation: GenerationOperation;
  inputHash: string;
  status: 'SUCCEEDED' | 'FAILED';
}

export interface GenerationAuditPort {
  beginGeneration(input: {
    operation: GenerationOperation;
    inputHash: string;
  }): Promise<GenerationClaim>;
  recordAttempt(record: GenerationAuditRecord): Promise<void>;
  finishGeneration(completion: GenerationCompletion): Promise<void>;
}

export interface GenerationAuditOptions {
  auditPort: GenerationAuditPort;
  policy: GenerationBudgetPolicy;
  operations: Readonly<Record<GenerationOperation, GenerationOperationConfig>>;
  prices: Readonly<Record<string, GenerationPrice>>;
  now?: () => number;
}

export class GenerationGuardError extends Error {
  constructor(
    readonly code:
      | 'FRAME_BUDGET_EXCEEDED'
      | 'AUDIO_BUDGET_EXCEEDED'
      | 'GENERATION_ALREADY_SUCCEEDED'
      | 'GENERATION_IN_PROGRESS'
      | 'INVALID_GENERATION_AUDIT_CONFIG',
    message: string,
  ) {
    super(message);
    this.name = 'GenerationGuardError';
  }
}

interface ProviderResult {
  metadata: ProviderMetadata;
}

class ConcurrencyGate {
  private active = 0;
  private readonly waiters: Array<(release: () => void) => void> = [];

  constructor(private readonly maximum: number) {}

  acquire(): Promise<() => void> {
    if (this.active < this.maximum) {
      this.active += 1;
      return Promise.resolve(this.createRelease());
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  private createRelease(): () => void {
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      this.active -= 1;
      const next = this.waiters.shift();
      if (next) {
        this.active += 1;
        next(this.createRelease());
      }
    };
  }
}

const stableHashValue = (value: unknown): unknown => {
  if (value instanceof Uint8Array) {
    return {
      byteLength: value.byteLength,
      bytesSha256: createHash('sha256').update(value).digest('hex'),
    };
  }
  if (Array.isArray(value)) {
    return value.map(stableHashValue);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, entry]) => [key, stableHashValue(entry)]),
    );
  }
  if (value === undefined) {
    return { undefined: true };
  }
  return value;
};

export const hashGenerationInput = (operation: GenerationOperation, input: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify({ operation, input: stableHashValue(input) }))
    .digest('hex');

const inputMetrics = (operation: GenerationOperation, input: unknown): GenerationInputMetrics => {
  if (operation === 'TRANSCRIPTION') {
    const transcription = input as TranscriptionInput;
    return {
      frameCount: 0,
      audioInputSeconds:
        transcription.audioChunks.reduce((total, chunk) => total + chunk.endMs - chunk.startMs, 0) /
        1_000,
    };
  }
  if (operation === 'HIGHLIGHT_ANALYSIS') {
    return {
      frameCount: (input as HighlightAnalysisInput).frames.length,
      audioInputSeconds: 0,
    };
  }
  if (operation === 'REFERENCE_STYLE_ANALYSIS') {
    const reference = input as ReferenceStyleAnalysisInput;
    return {
      frameCount: reference.frames.length,
      audioInputSeconds: reference.hasAudio ? reference.durationMs / 1_000 : 0,
    };
  }
  return { frameCount: 0, audioInputSeconds: 0 };
};

const classifiedError = (error: unknown): GenerationAuditError => {
  const candidate = error as {
    category?: unknown;
    retryable?: unknown;
    status?: unknown;
  };
  const category =
    typeof candidate.category === 'string' && candidate.category.trim().length > 0
      ? candidate.category
      : 'UNKNOWN';
  const retryable = candidate.retryable === true;
  const httpStatus =
    typeof candidate.status === 'number' &&
    Number.isInteger(candidate.status) &&
    candidate.status >= 100 &&
    candidate.status <= 599
      ? candidate.status
      : undefined;
  return {
    category,
    retryable,
    ...(httpStatus === undefined ? {} : { httpStatus }),
  };
};

const priceKey = (provider: string, model: string): string => `${provider}:${model}`;

const calculateCost = (
  provider: string,
  model: string,
  usage: ProviderUsage,
  prices: GenerationAuditOptions['prices'],
): GenerationCost => {
  const price = prices[priceKey(provider, model)];
  const metrics = [
    {
      value: usage.inputTokens,
      unitPrice: price?.inputTokensPerMillionUsd,
      divisor: 1_000_000,
    },
    {
      value: usage.outputTokens,
      unitPrice: price?.outputTokensPerMillionUsd,
      divisor: 1_000_000,
    },
    {
      value: usage.audioInputSeconds,
      unitPrice: price?.audioInputSecondUsd,
      divisor: 1,
    },
    {
      value: usage.audioOutputSeconds,
      unitPrice: price?.audioOutputSecondUsd,
      divisor: 1,
    },
    {
      value: usage.generatedImages,
      unitPrice: price?.generatedImageUsd,
      divisor: 1,
    },
  ].filter((metric) => metric.value !== undefined);

  if (metrics.length === 0 || metrics.some((metric) => metric.unitPrice === undefined)) {
    return { status: 'UNKNOWN' };
  }

  const estimatedCostUsd = metrics.reduce(
    (total, metric) => total + ((metric.value ?? 0) * (metric.unitPrice ?? 0)) / metric.divisor,
    0,
  );
  return {
    status: 'KNOWN',
    currency: 'USD',
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(9)),
  };
};

const validateOptions = (options: GenerationAuditOptions): void => {
  const { policy } = options;
  const validPolicy =
    Number.isInteger(policy.maxTotalFrames) &&
    policy.maxTotalFrames >= 0 &&
    Number.isFinite(policy.maxTotalAudioSeconds) &&
    policy.maxTotalAudioSeconds >= 0 &&
    Number.isInteger(policy.maxConcurrentCalls) &&
    policy.maxConcurrentCalls >= 1 &&
    Number.isInteger(policy.maxAttemptsPerCall) &&
    policy.maxAttemptsPerCall >= 1;
  const validOperations = Object.values(options.operations).every(
    ({ provider, model, promptVersion }) =>
      provider.trim().length > 0 && model.trim().length > 0 && promptVersion.trim().length > 0,
  );
  const validPrices = Object.values(options.prices).every((price) =>
    Object.values(price).every((value) => Number.isFinite(value) && value >= 0),
  );

  if (!validPolicy || !validOperations || !validPrices) {
    throw new GenerationGuardError(
      'INVALID_GENERATION_AUDIT_CONFIG',
      'Generation audit policy, operation identity, or prices are invalid',
    );
  }
};

class AuditedAiProvider implements AiProviderBundle {
  private readonly concurrency: ConcurrencyGate;
  private readonly now: () => number;
  private readonly resultCache = new Map<string, ProviderResult>();
  private readonly inFlight = new Map<string, Promise<ProviderResult>>();
  private usedFrames = 0;
  private usedAudioSeconds = 0;

  constructor(
    private readonly provider: AiProviderBundle,
    private readonly options: GenerationAuditOptions,
  ) {
    validateOptions(options);
    this.concurrency = new ConcurrencyGate(options.policy.maxConcurrentCalls);
    this.now = options.now ?? Date.now;
  }

  transcribe(input: TranscriptionInput): Promise<TranscriptionOutput> {
    return this.invoke('TRANSCRIPTION', input, () => this.provider.transcribe(input));
  }

  analyzeHighlights(input: HighlightAnalysisInput): Promise<HighlightAnalysisOutput> {
    return this.invoke('HIGHLIGHT_ANALYSIS', input, () => this.provider.analyzeHighlights(input));
  }

  analyzeReferenceStyle(input: ReferenceStyleAnalysisInput): Promise<ReferenceStyleAnalysisOutput> {
    return this.invoke('REFERENCE_STYLE_ANALYSIS', input, () =>
      this.provider.analyzeReferenceStyle(input),
    );
  }

  generateScript(input: ScriptGenerationInput): Promise<ScriptOutput> {
    return this.invoke('SCRIPT_GENERATION', input, () => this.provider.generateScript(input));
  }

  synthesizeSpeech(input: SpeechInput): Promise<SpeechOutput> {
    return this.invoke('SPEECH_SYNTHESIS', input, () => this.provider.synthesizeSpeech(input));
  }

  alignSubtitles(input: SubtitleAlignmentInput): Promise<SubtitleAlignmentOutput> {
    return this.invoke('SUBTITLE_ALIGNMENT', input, () => this.provider.alignSubtitles(input));
  }

  generateTitles(input: PlatformTitlesInput): Promise<PlatformTitlesOutput> {
    return this.invoke('TITLE_GENERATION', input, () => this.provider.generateTitles(input));
  }

  generateCoverBackground(input: CoverBackgroundInput): Promise<CoverBackgroundOutput> {
    return this.invoke('COVER_BACKGROUND', input, () =>
      this.provider.generateCoverBackground(input),
    );
  }

  private invoke<Input, Output extends ProviderResult>(
    operation: GenerationOperation,
    input: Input,
    call: () => Promise<Output>,
  ): Promise<Output> {
    const inputHash = hashGenerationInput(operation, input);
    const cacheKey = `${operation}:${inputHash}`;
    const cached = this.resultCache.get(cacheKey);
    if (cached) {
      return Promise.resolve(cached as Output);
    }
    const active = this.inFlight.get(cacheKey);
    if (active) {
      return active as Promise<Output>;
    }

    const execution = this.execute(operation, inputHash, inputMetrics(operation, input), call);
    this.inFlight.set(cacheKey, execution);
    void execution.then(
      (output) => {
        this.resultCache.set(cacheKey, output);
        this.inFlight.delete(cacheKey);
      },
      () => this.inFlight.delete(cacheKey),
    );
    return execution;
  }

  private async execute<Output extends ProviderResult>(
    operation: GenerationOperation,
    inputHash: string,
    metrics: GenerationInputMetrics,
    call: () => Promise<Output>,
  ): Promise<Output> {
    const claim = await this.options.auditPort.beginGeneration({ operation, inputHash });
    if (claim.disposition === 'REUSE_SUCCEEDED') {
      throw new GenerationGuardError(
        'GENERATION_ALREADY_SUCCEEDED',
        'A successful Generation already exists for this input hash',
      );
    }
    if (claim.disposition === 'IN_PROGRESS') {
      throw new GenerationGuardError(
        'GENERATION_IN_PROGRESS',
        'Another Worker is processing this Generation input hash',
      );
    }

    for (let attempt = 1; attempt <= this.options.policy.maxAttemptsPerCall; attempt += 1) {
      try {
        this.reserveBudget(metrics);
      } catch (error) {
        const operationIdentity = this.options.operations[operation];
        await this.options.auditPort.recordAttempt({
          operation,
          inputHash,
          attempt,
          status: 'REJECTED',
          provider: operationIdentity.provider,
          model: operationIdentity.model,
          promptVersion: operationIdentity.promptVersion,
          inputMetrics: metrics,
          usage: {},
          attemptDurationMs: 0,
          providerDurationMs: null,
          cost: { status: 'UNKNOWN' },
          error: { category: 'BUDGET', retryable: false },
        });
        await this.finish(operation, inputHash, 'FAILED');
        throw error;
      }

      const release = await this.concurrency.acquire();
      const startedAt = this.now();
      let providerOutcome: { ok: true; output: Output } | { ok: false; error: unknown };
      try {
        providerOutcome = { ok: true, output: await call() };
      } catch (error) {
        providerOutcome = { ok: false, error };
      } finally {
        release();
      }

      if (providerOutcome.ok) {
        const output = providerOutcome.output;
        const operationIdentity = this.options.operations[operation];
        await this.options.auditPort.recordAttempt({
          operation,
          inputHash,
          attempt,
          status: 'SUCCEEDED',
          provider: output.metadata.provider,
          model: output.metadata.model,
          promptVersion: operationIdentity.promptVersion,
          inputMetrics: metrics,
          usage: { ...output.metadata.usage },
          attemptDurationMs: Math.max(0, this.now() - startedAt),
          providerDurationMs: output.metadata.durationMs,
          cost: calculateCost(
            output.metadata.provider,
            output.metadata.model,
            output.metadata.usage,
            this.options.prices,
          ),
        });
        await this.finish(operation, inputHash, 'SUCCEEDED');
        return output;
      }

      const auditError = classifiedError(providerOutcome.error);
      const operationIdentity = this.options.operations[operation];
      await this.options.auditPort.recordAttempt({
        operation,
        inputHash,
        attempt,
        status: 'FAILED',
        provider: operationIdentity.provider,
        model: operationIdentity.model,
        promptVersion: operationIdentity.promptVersion,
        inputMetrics: metrics,
        usage: {},
        attemptDurationMs: Math.max(0, this.now() - startedAt),
        providerDurationMs: null,
        cost: { status: 'UNKNOWN' },
        error: auditError,
      });
      if (!auditError.retryable || attempt === this.options.policy.maxAttemptsPerCall) {
        await this.finish(operation, inputHash, 'FAILED');
        throw providerOutcome.error;
      }
    }

    throw new Error('Unreachable generation attempt state');
  }

  private reserveBudget(metrics: GenerationInputMetrics): void {
    const nextFrames = this.usedFrames + metrics.frameCount;
    if (nextFrames > this.options.policy.maxTotalFrames) {
      throw new GenerationGuardError(
        'FRAME_BUDGET_EXCEEDED',
        `Generation frame budget exceeded: ${nextFrames}/${this.options.policy.maxTotalFrames}`,
      );
    }
    const nextAudioSeconds = this.usedAudioSeconds + metrics.audioInputSeconds;
    if (nextAudioSeconds > this.options.policy.maxTotalAudioSeconds) {
      throw new GenerationGuardError(
        'AUDIO_BUDGET_EXCEEDED',
        `Generation audio budget exceeded: ${nextAudioSeconds}/${this.options.policy.maxTotalAudioSeconds}`,
      );
    }
    this.usedFrames = nextFrames;
    this.usedAudioSeconds = nextAudioSeconds;
  }

  private finish(
    operation: GenerationOperation,
    inputHash: string,
    status: GenerationCompletion['status'],
  ): Promise<void> {
    return this.options.auditPort.finishGeneration({ operation, inputHash, status });
  }
}

export const createAuditedAiProvider = (
  provider: AiProviderBundle,
  options: GenerationAuditOptions,
): AiProviderBundle => new AuditedAiProvider(provider, options);
