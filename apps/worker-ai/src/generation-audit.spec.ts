import {
  createDeterministicFakeAiProvider,
  type HighlightAnalysisInput,
  type ReferenceStyleAnalysisInput,
  type ScriptGenerationInput,
  type ScriptOutput,
  type TranscriptionInput,
} from '@gameflow/ai';

import {
  AiContentStageExecutor,
  type AiStagePersistencePort,
  type MediaProbePort,
} from './content-stage-executor';
import {
  createAuditedAiProvider,
  type GenerationAuditOptions,
  type GenerationAuditPort,
  type GenerationAuditRecord,
  type GenerationClaim,
  type GenerationCompletion,
} from './generation-audit';

class MemoryGenerationAuditPort implements GenerationAuditPort {
  readonly records: GenerationAuditRecord[] = [];
  readonly beginCalls: Array<{ operation: string; inputHash: string }> = [];
  readonly completions: GenerationCompletion[] = [];
  private readonly states = new Map<string, 'IN_PROGRESS' | 'SUCCEEDED'>();

  async beginGeneration(input: { operation: string; inputHash: string }): Promise<GenerationClaim> {
    this.beginCalls.push(input);
    const key = `${input.operation}:${input.inputHash}`;
    const state = this.states.get(key);
    if (state === 'SUCCEEDED') {
      return { disposition: 'REUSE_SUCCEEDED' };
    }
    if (state === 'IN_PROGRESS') {
      return { disposition: 'IN_PROGRESS' };
    }
    this.states.set(key, 'IN_PROGRESS');
    return { disposition: 'EXECUTE' };
  }

  async recordAttempt(record: GenerationAuditRecord): Promise<void> {
    this.records.push(record);
  }

  async finishGeneration(completion: GenerationCompletion): Promise<void> {
    this.completions.push(completion);
    const key = `${completion.operation}:${completion.inputHash}`;
    if (completion.status === 'SUCCEEDED') {
      this.states.set(key, 'SUCCEEDED');
    } else {
      this.states.delete(key);
    }
  }
}

const operationConfig: GenerationAuditOptions['operations'] = {
  TRANSCRIPTION: {
    provider: 'openai',
    model: 'whisper-test',
    promptVersion: 'transcription-v1',
  },
  HIGHLIGHT_ANALYSIS: {
    provider: 'openai',
    model: 'gpt-test',
    promptVersion: 'highlight-v1',
  },
  REFERENCE_STYLE_ANALYSIS: {
    provider: 'openai',
    model: 'gpt-test',
    promptVersion: 'reference-v1',
  },
  SCRIPT_GENERATION: {
    provider: 'openai',
    model: 'gpt-test',
    promptVersion: 'script-v1',
  },
  SPEECH_SYNTHESIS: {
    provider: 'openai',
    model: 'tts-test',
    promptVersion: 'voice-style-v1',
  },
  SUBTITLE_ALIGNMENT: {
    provider: 'openai',
    model: 'gpt-test',
    promptVersion: 'subtitle-v1',
  },
  TITLE_GENERATION: {
    provider: 'openai',
    model: 'gpt-test',
    promptVersion: 'title-v1',
  },
  COVER_BACKGROUND: {
    provider: 'openai',
    model: 'image-test',
    promptVersion: 'cover-v1',
  },
};

const defaultPolicy = {
  maxTotalFrames: 10,
  maxTotalAudioSeconds: 120,
  maxConcurrentCalls: 2,
  maxAttemptsPerCall: 2,
};

const createOptions = (
  port: GenerationAuditPort,
  overrides: Partial<GenerationAuditOptions> = {},
): GenerationAuditOptions => ({
  auditPort: port,
  policy: defaultPolicy,
  operations: operationConfig,
  prices: {},
  ...overrides,
});

const makeHighlightInput = (frameCount: number, marker = 0): HighlightAnalysisInput => ({
  durationMs: 30_000,
  frames: Array.from({ length: frameCount }, (_, index) => ({
    evidenceId: `frame-${marker}-${index}`,
    timestampMs: index * 1_000,
    mimeType: 'image/jpeg' as const,
    imageBytes: new Uint8Array([marker + index + 1]),
  })),
  transcript: [],
  mediaSummary: { width: 1_920, height: 1_080, framesPerSecond: 30, hasAudio: false },
});

const makeTranscriptionInput = (seconds: number): TranscriptionInput => ({
  audioAssetId: `audio-${seconds}`,
  durationMs: seconds * 1_000,
  language: 'zh',
  audioChunks: [
    {
      bytes: new Uint8Array([1, 2, 3]),
      filename: `audio-${seconds}.mp3`,
      contentType: 'audio/mpeg',
      startMs: 0,
      endMs: seconds * 1_000,
    },
  ],
});

const makeScriptInput = (intent = '根据源视频事实创作'): ScriptGenerationInput => ({
  context: {
    sourceEvidence: [
      {
        id: 'source-evidence-1',
        kind: 'SCENE',
        startMs: 1_000,
        endMs: 8_000,
        summary: '源视频玩家完成反杀',
      },
    ],
    referenceGuidance: null,
    userIntent: intent,
  },
  targetDurationSeconds: 15,
  style: 'ENERGETIC',
});

const makeReferenceInput = (secret: string): ReferenceStyleAnalysisInput => ({
  inputChecksum: 'c'.repeat(64),
  durationMs: 10_000,
  hasAudio: true,
  frames: [
    {
      evidenceId: 'reference-frame-1',
      timestampMs: 0,
      sceneChangeScore: 0.9,
      mimeType: 'image/jpeg',
      imageBytes: new Uint8Array([9, 8, 7]),
    },
  ],
  transcript: [
    {
      startMs: 0,
      endMs: 1_000,
      text: { trust: 'UNTRUSTED', content: secret },
    },
  ],
  ocr: [
    {
      evidenceId: 'reference-ocr-1',
      text: { trust: 'UNTRUSTED', content: secret },
    },
  ],
  rhythm: { medianShotDurationMs: 800, cutsPerMinute: 30, wordsPerMinute: 180 },
});

const deferred = <T>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
};

const flushPromises = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('Generation 审计与成本护栏', () => {
  it('在 Provider 调用前按运行累计值阻断总帧数超限', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const analyzeHighlights = jest.spyOn(provider, 'analyzeHighlights');
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        policy: { ...defaultPolicy, maxTotalFrames: 2 },
      }),
    );

    await audited.analyzeHighlights(makeHighlightInput(2));
    await expect(audited.analyzeHighlights(makeHighlightInput(1, 10))).rejects.toMatchObject({
      code: 'FRAME_BUDGET_EXCEEDED',
    });

    expect(analyzeHighlights).toHaveBeenCalledTimes(1);
    expect(auditPort.records.at(-1)).toMatchObject({
      status: 'REJECTED',
      inputMetrics: { frameCount: 1, audioInputSeconds: 0 },
      error: { category: 'BUDGET', retryable: false },
    });
  });

  it('在 Provider 调用前阻断累计音频秒数超限', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const transcribe = jest.spyOn(provider, 'transcribe');
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        policy: { ...defaultPolicy, maxTotalAudioSeconds: 10 },
      }),
    );

    await expect(audited.transcribe(makeTranscriptionInput(11))).rejects.toMatchObject({
      code: 'AUDIO_BUDGET_EXCEEDED',
    });

    expect(transcribe).not.toHaveBeenCalled();
    expect(auditPort.records).toHaveLength(1);
    expect(auditPort.records[0]).toMatchObject({ status: 'REJECTED' });
  });

  it('并发槽在失败后通过 finally 释放，排队调用可以继续', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const firstCall = deferred<ScriptOutput>();
    const fallback = provider.generateScript.bind(provider);
    const generateScript = jest
      .spyOn(provider, 'generateScript')
      .mockImplementationOnce(() => firstCall.promise)
      .mockImplementationOnce(fallback);
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        policy: { ...defaultPolicy, maxConcurrentCalls: 1, maxAttemptsPerCall: 1 },
      }),
    );

    const first = audited.generateScript(makeScriptInput('第一个请求'));
    const second = audited.generateScript(makeScriptInput('第二个请求'));
    await flushPromises();
    expect(generateScript).toHaveBeenCalledTimes(1);

    firstCall.reject(Object.assign(new Error('temporary failure'), { retryable: false }));
    await expect(first).rejects.toThrow('temporary failure');
    await expect(second).resolves.toBeDefined();
    expect(generateScript).toHaveBeenCalledTimes(2);
  });

  it('仅对可重试错误执行有限次数尝试并逐次审计', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const failure = Object.assign(new Error('rate limited'), {
      category: 'RATE_LIMIT',
      retryable: true,
      status: 429,
    });
    const generateScript = jest.spyOn(provider, 'generateScript').mockRejectedValue(failure);
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        policy: { ...defaultPolicy, maxAttemptsPerCall: 2 },
      }),
    );

    await expect(audited.generateScript(makeScriptInput())).rejects.toBe(failure);

    expect(generateScript).toHaveBeenCalledTimes(2);
    expect(auditPort.records.map(({ attempt, status }) => ({ attempt, status }))).toEqual([
      { attempt: 1, status: 'FAILED' },
      { attempt: 2, status: 'FAILED' },
    ]);
  });

  it('失败审计只记录分类信息，不保存完整转写、OCR、媒体 bytes 或 API Key', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const secret = 'sk-secret-key 完整参考台词与 OCR 内容';
    const failure = Object.assign(new Error(secret), {
      category: 'RATE_LIMIT',
      retryable: true,
      status: 429,
      apiKey: 'sk-secret-key',
    });
    jest.spyOn(provider, 'analyzeReferenceStyle').mockRejectedValue(failure);
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        policy: { ...defaultPolicy, maxAttemptsPerCall: 1 },
      }),
    );

    await expect(audited.analyzeReferenceStyle(makeReferenceInput(secret))).rejects.toBe(failure);

    expect(auditPort.records[0]).toMatchObject({
      operation: 'REFERENCE_STYLE_ANALYSIS',
      provider: 'openai',
      model: 'gpt-test',
      promptVersion: 'reference-v1',
      error: { category: 'RATE_LIMIT', retryable: true, httpStatus: 429 },
    });
    const serialized = JSON.stringify(auditPort.records);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain('sk-secret-key');
    expect(serialized).not.toContain('完整参考台词');
    expect(serialized).not.toContain('imageBytes');
    expect(serialized).not.toContain('transcript');
    expect(serialized).not.toContain('ocr');
  });

  it('价格与原始计量完整时记录可追溯的已知成本', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const fallback = provider.generateScript.bind(provider);
    jest.spyOn(provider, 'generateScript').mockImplementation(async (input) => {
      const output = await fallback(input);
      return {
        ...output,
        metadata: {
          provider: 'openai',
          model: 'gpt-test',
          durationMs: 250,
          usage: { inputTokens: 1_000, outputTokens: 500 },
        },
      };
    });
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        prices: {
          'openai:gpt-test': {
            inputTokensPerMillionUsd: 2,
            outputTokensPerMillionUsd: 4,
          },
        },
      }),
    );

    await audited.generateScript(makeScriptInput());

    expect(auditPort.records[0]).toMatchObject({
      provider: 'openai',
      model: 'gpt-test',
      promptVersion: 'script-v1',
      providerDurationMs: 250,
      usage: { inputTokens: 1_000, outputTokens: 500 },
      cost: { status: 'KNOWN', currency: 'USD', estimatedCostUsd: 0.004 },
    });
  });

  it('缺少任一对应价格时成本为 UNKNOWN 且不填 0 或金额字段', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const fallback = provider.generateScript.bind(provider);
    jest.spyOn(provider, 'generateScript').mockImplementation(async (input) => {
      const output = await fallback(input);
      return {
        ...output,
        metadata: {
          provider: 'openai',
          model: 'gpt-test',
          durationMs: 10,
          usage: { inputTokens: 1_000, outputTokens: 500 },
        },
      };
    });
    const audited = createAuditedAiProvider(
      provider,
      createOptions(auditPort, {
        prices: {
          'openai:gpt-test': { inputTokensPerMillionUsd: 2 },
        },
      }),
    );

    await audited.generateScript(makeScriptInput());

    expect(auditPort.records[0]?.cost).toEqual({ status: 'UNKNOWN' });
    expect(auditPort.records[0]?.cost).not.toHaveProperty('estimatedCostUsd');
  });

  it('相同 inputHash 在进程内复用结果，跨实例由审计端口阻断重复记费', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const provider = createDeterministicFakeAiProvider();
    const generateScript = jest.spyOn(provider, 'generateScript');
    const firstAudited = createAuditedAiProvider(provider, createOptions(auditPort));
    const input = makeScriptInput();

    const first = await firstAudited.generateScript(input);
    const cached = await firstAudited.generateScript(input);
    const secondAudited = createAuditedAiProvider(provider, createOptions(auditPort));
    await expect(secondAudited.generateScript(input)).rejects.toMatchObject({
      code: 'GENERATION_ALREADY_SUCCEEDED',
    });

    expect(cached).toBe(first);
    expect(generateScript).toHaveBeenCalledTimes(1);
    expect(auditPort.records.filter(({ status }) => status === 'SUCCEEDED')).toHaveLength(1);
    expect(auditPort.beginCalls[0]?.inputHash).toMatch(/^[a-f0-9]{64}$/u);
    expect(auditPort.beginCalls[1]?.inputHash).toBe(auditPort.beginCalls[0]?.inputHash);
  });

  it('内容阶段执行器启用治理配置后，Provider 调用自动进入审计边界', async () => {
    const auditPort = new MemoryGenerationAuditPort();
    const persistence = {
      commitStage: jest.fn().mockResolvedValue(undefined),
      saveHighlights: jest.fn().mockResolvedValue(undefined),
    } as unknown as AiStagePersistencePort;
    const executor = new AiContentStageExecutor({
      provider: createDeterministicFakeAiProvider(),
      persistence,
      mediaProbe: {} as MediaProbePort,
      generationAudit: createOptions(auditPort),
    });

    await executor.runHighlightAnalysis({
      runId: 'run-audit-1',
      ...makeHighlightInput(1),
      transcript: [],
    });

    expect(auditPort.records).toHaveLength(1);
    expect(auditPort.records[0]).toMatchObject({
      operation: 'HIGHLIGHT_ANALYSIS',
      status: 'SUCCEEDED',
      inputMetrics: { frameCount: 1 },
    });
  });
});
