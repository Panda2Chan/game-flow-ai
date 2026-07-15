import {
  createDeterministicFakeAiProvider,
  type AiProviderBundle,
  type CoverBackgroundInput,
  type CoverBackgroundOutput,
  type HighlightAnalysisInput,
  type HighlightAnalysisOutput,
  type PlatformTitlesInput,
  type PlatformTitlesOutput,
  type ReferenceStyleAnalysisInput,
  type ReferenceStyleAnalysisOutput,
  type ScriptGenerationInput,
  type ScriptOutput,
  type SpeechInput,
  type SpeechOutput,
  type SubtitleAlignmentInput,
  type SubtitleAlignmentOutput,
  type TranscriptionInput,
  type TranscriptionOutput,
} from '@gameflow/ai';

import {
  AiContentStageExecutor,
  type AiStagePersistencePort,
  type MediaProbePort,
  type PersistedVoiceAsset,
  type StageCommit,
  type VariantPlan,
  type VariantWorkItem,
} from './content-stage-executor';

const fakeProvider = createDeterministicFakeAiProvider();

class RecordingProvider implements AiProviderBundle {
  readonly calls = {
    transcription: [] as TranscriptionInput[],
    highlights: [] as HighlightAnalysisInput[],
    scripts: [] as ScriptGenerationInput[],
    speech: [] as SpeechInput[],
    subtitles: [] as SubtitleAlignmentInput[],
    titles: [] as PlatformTitlesInput[],
  };

  transcriptionOutput?: TranscriptionOutput;
  highlightOutput?: HighlightAnalysisOutput;
  scriptOutputs: Array<ScriptOutput | Error> = [];
  speechOutput?: SpeechOutput;
  subtitleOutput?: SubtitleAlignmentOutput;
  titleOutput?: PlatformTitlesOutput;

  async transcribe(input: TranscriptionInput): Promise<TranscriptionOutput> {
    this.calls.transcription.push(input);
    return this.transcriptionOutput ?? fakeProvider.transcribe(input);
  }

  async analyzeHighlights(input: HighlightAnalysisInput): Promise<HighlightAnalysisOutput> {
    this.calls.highlights.push(input);
    return this.highlightOutput ?? fakeProvider.analyzeHighlights(input);
  }

  analyzeReferenceStyle(input: ReferenceStyleAnalysisInput): Promise<ReferenceStyleAnalysisOutput> {
    return fakeProvider.analyzeReferenceStyle(input);
  }

  async generateScript(input: ScriptGenerationInput): Promise<ScriptOutput> {
    this.calls.scripts.push(input);
    const queued = this.scriptOutputs.shift();
    if (queued instanceof Error) {
      throw queued;
    }
    return queued ?? fakeProvider.generateScript(input);
  }

  async synthesizeSpeech(input: SpeechInput): Promise<SpeechOutput> {
    this.calls.speech.push(input);
    return this.speechOutput ?? fakeProvider.synthesizeSpeech(input);
  }

  async alignSubtitles(input: SubtitleAlignmentInput): Promise<SubtitleAlignmentOutput> {
    this.calls.subtitles.push(input);
    return this.subtitleOutput ?? fakeProvider.alignSubtitles(input);
  }

  async generateTitles(input: PlatformTitlesInput): Promise<PlatformTitlesOutput> {
    this.calls.titles.push(input);
    return this.titleOutput ?? fakeProvider.generateTitles(input);
  }

  generateCoverBackground(input: CoverBackgroundInput): Promise<CoverBackgroundOutput> {
    return fakeProvider.generateCoverBackground(input);
  }
}

class MemoryPersistence implements AiStagePersistencePort {
  readonly stages: StageCommit[] = [];
  readonly highlights = new Map<string, unknown[]>();
  readonly variantPlans = new Map<string, VariantPlan[]>();
  readonly scripts = new Map<string, ScriptOutput['data']>();
  readonly voices = new Map<string, PersistedVoiceAsset>();
  readonly subtitles = new Map<string, SubtitleAlignmentOutput['data']>();
  readonly platformPackages = new Map<string, PlatformTitlesOutput['data']['titles']>();
  readonly failures = new Map<string, { code: string; message: string }>();

  async commitStage(commit: StageCommit): Promise<void> {
    this.stages.push(commit);
  }

  async saveHighlights(runId: string, highlights: unknown[]): Promise<void> {
    this.highlights.set(runId, highlights);
  }

  async saveVariantPlans(runId: string, plans: VariantPlan[]): Promise<void> {
    this.variantPlans.set(runId, plans);
  }

  async saveScript(variantId: string, script: ScriptOutput['data']): Promise<void> {
    this.scripts.set(variantId, script);
  }

  async findActiveVoiceAsset(variantId: string): Promise<PersistedVoiceAsset | null> {
    return this.voices.get(variantId) ?? null;
  }

  async saveVoiceAsset(asset: PersistedVoiceAsset): Promise<PersistedVoiceAsset> {
    const existing = this.voices.get(asset.variantId);
    if (existing) {
      return existing;
    }
    this.voices.set(asset.variantId, asset);
    return asset;
  }

  async saveSubtitles(
    variantId: string,
    subtitles: SubtitleAlignmentOutput['data'],
  ): Promise<void> {
    this.subtitles.set(variantId, subtitles);
  }

  async savePlatformPackages(
    variantId: string,
    titles: PlatformTitlesOutput['data']['titles'],
  ): Promise<void> {
    this.platformPackages.set(variantId, titles);
  }

  async markVariantFailed(
    variantId: string,
    failure: { code: string; message: string },
  ): Promise<void> {
    this.failures.set(variantId, failure);
  }
}

class RecordingMediaProbe implements MediaProbePort {
  readonly calls: Array<{ bytes: Uint8Array; contentType: string }> = [];

  async probeAudio(input: { bytes: Uint8Array; contentType: string }) {
    this.calls.push(input);
    return {
      checksumSha256: 'a'.repeat(64),
      durationMs: 14_500,
      format: 'mp3',
      sampleRateHz: 44_100,
      channels: 1,
    };
  }
}

const transcriptionMetadata = {
  provider: 'fake' as const,
  model: 'fake-transcription-v1',
  durationMs: 1,
  usage: {},
};

const makeScriptOutput = (estimatedSpeechDurationMs: number): ScriptOutput => ({
  data: {
    style: 'ENERGETIC',
    targetDurationSeconds: 15,
    narration: '高光时刻，立即出发。',
    summary: '高光时刻',
    estimatedSpeechDurationMs,
    beats: [
      {
        role: 'HOOK',
        text: '高光时刻，立即出发。',
        durationRatio: 1,
        sourceEvidenceIds: ['highlight-1'],
      },
    ],
  },
  metadata: {
    provider: 'fake',
    model: 'fake-script-v1',
    durationMs: 1,
    usage: {},
  },
});

const makeVariant = (
  variantId: string,
  style: VariantWorkItem['scriptStyle'] = 'ENERGETIC',
): VariantWorkItem => ({
  runId: 'run-1',
  variantId,
  targetDurationSeconds: 15,
  scriptStyle: style,
  context: {
    sourceEvidence: [
      {
        id: 'highlight-1',
        kind: 'SCENE',
        startMs: 1_000,
        endMs: 8_000,
        summary: '玩家完成关键反杀',
      },
    ],
    referenceGuidance: null,
    userIntent: '突出反杀时刻',
  },
  voiceStyle: {
    voiceCatalogId: 'narrator-cn-1',
    speed: 1,
    energy: 0.9,
    pause: 'MEDIUM',
    emphasis: 'STRONG',
    emotion: 'EXCITED',
  },
});

const createSubject = () => {
  const provider = new RecordingProvider();
  const persistence = new MemoryPersistence();
  const mediaProbe = new RecordingMediaProbe();
  const executor = new AiContentStageExecutor({ provider, persistence, mediaProbe });

  return { executor, mediaProbe, persistence, provider };
};

describe('AiContentStageExecutor', () => {
  it('将无音轨转录标记为 SKIPPED，且仍允许视觉高光分析', async () => {
    const { executor, persistence, provider } = createSubject();

    const transcription = await executor.runTranscription({
      runId: 'run-1',
      audioAssetId: null,
      durationMs: 30_000,
      language: 'auto',
      audioChunks: [],
    });
    const highlights = await executor.runHighlightAnalysis({
      runId: 'run-1',
      durationMs: 30_000,
      frames: [
        {
          evidenceId: 'frame-1',
          timestampMs: 5_000,
          mimeType: 'image/jpeg',
          imageBytes: new Uint8Array([1]),
        },
      ],
      transcript: transcription.segments,
      mediaSummary: { width: 1_920, height: 1_080, framesPerSecond: 30, hasAudio: false },
    });

    expect(transcription.status).toBe('SKIPPED');
    expect(provider.calls.transcription).toHaveLength(0);
    expect(provider.calls.highlights).toHaveLength(1);
    expect(highlights.status).toBe('SUCCEEDED');
    expect(persistence.stages[0]).toMatchObject({
      stageKey: 'TRANSCRIPTION',
      status: 'SKIPPED',
      result: { reason: 'NO_AUDIO_TRACK' },
    });
  });

  it('一次提交所有长音频分块，并确定性合并重复边界片段', async () => {
    const { executor, provider } = createSubject();
    provider.transcriptionOutput = {
      data: {
        language: 'zh',
        segments: [
          { startMs: 58_000, endMs: 61_000, text: '漂亮的反杀', confidence: 0.91 },
          { startMs: 58_500, endMs: 61_500, text: '漂亮的反杀', confidence: 0.95 },
          { startMs: 70_000, endMs: 73_000, text: '继续推进', confidence: 0.9 },
        ],
      },
      metadata: transcriptionMetadata,
    };

    const result = await executor.runTranscription({
      runId: 'run-1',
      audioAssetId: 'audio-1',
      durationMs: 120_000,
      language: 'zh',
      audioChunks: [
        {
          bytes: new Uint8Array([1]),
          filename: 'part-1.mp3',
          contentType: 'audio/mpeg',
          startMs: 0,
          endMs: 60_000,
        },
        {
          bytes: new Uint8Array([2]),
          filename: 'part-2.mp3',
          contentType: 'audio/mpeg',
          startMs: 58_000,
          endMs: 120_000,
        },
      ],
    });

    expect(provider.calls.transcription).toHaveLength(1);
    expect(provider.calls.transcription[0]?.audioChunks).toHaveLength(2);
    expect(result.segments).toEqual([
      { startMs: 58_000, endMs: 61_500, text: '漂亮的反杀', confidence: 0.95 },
      { startMs: 70_000, endMs: 73_000, text: '继续推进', confidence: 0.9 },
    ]);
  });

  it('拒绝越界候选，归并重叠候选，并按分数稳定排序与截断', async () => {
    const { executor, persistence, provider } = createSubject();
    provider.highlightOutput = {
      data: {
        outcome: 'FOUND',
        highlights: [
          {
            startMs: 3_000,
            endMs: 11_000,
            score: 0.8,
            reason: '连续击杀',
            evidenceIds: ['frame-1'],
            suggestedDurationSeconds: 15,
          },
          {
            startMs: 5_000,
            endMs: 12_000,
            score: 0.95,
            reason: '完成反杀',
            evidenceIds: ['frame-2'],
            suggestedDurationSeconds: 15,
          },
          {
            startMs: 19_000,
            endMs: 31_000,
            score: 0.99,
            reason: '越界候选',
            evidenceIds: ['frame-3'],
            suggestedDurationSeconds: 15,
          },
          {
            startMs: 15_000,
            endMs: 21_000,
            score: 0.72,
            reason: '关键推进',
            evidenceIds: ['frame-4'],
            suggestedDurationSeconds: 15,
          },
        ],
      },
      metadata: {
        provider: 'fake',
        model: 'fake-highlight-v1',
        durationMs: 1,
        usage: {},
      },
    };

    const result = await executor.runHighlightAnalysis({
      runId: 'run-1',
      durationMs: 30_000,
      frames: [],
      transcript: [],
      mediaSummary: { width: 1_920, height: 1_080, framesPerSecond: 30, hasAudio: true },
      maxHighlights: 2,
    });

    expect(result.highlights).toEqual([
      expect.objectContaining({
        rank: 1,
        startMs: 3_000,
        endMs: 12_000,
        score: 0.95,
        reason: '完成反杀',
        evidenceIds: ['frame-1', 'frame-2'],
      }),
      expect.objectContaining({ rank: 2, startMs: 15_000, endMs: 21_000, score: 0.72 }),
    ]);
    expect(persistence.highlights.get('run-1')).toEqual(result.highlights);
  });

  it('高光为空时成功结束且不伪造结果', async () => {
    const { executor, persistence, provider } = createSubject();
    provider.highlightOutput = {
      data: { outcome: 'NOT_FOUND', highlights: [] },
      metadata: {
        provider: 'fake',
        model: 'fake-highlight-v1',
        durationMs: 1,
        usage: {},
      },
    };

    const result = await executor.runHighlightAnalysis({
      runId: 'run-1',
      durationMs: 30_000,
      frames: [],
      transcript: [],
      mediaSummary: { width: 1_920, height: 1_080, framesPerSecond: 30, hasAudio: false },
    });

    expect(result).toMatchObject({
      status: 'SUCCEEDED',
      outcome: 'NOT_FOUND',
      highlights: [],
      recoveryAction: 'ADJUST_ANALYSIS_CONFIG',
    });
    expect(persistence.highlights.get('run-1')).toEqual([]);
  });

  it('规划 15/30/45/60 秒 Variant，短源视频降级且所有窗口不越界', async () => {
    const { executor, persistence } = createSubject();

    const plans = await executor.planVariants({
      runId: 'run-1',
      sourceDurationMs: 20_000,
      highlights: [
        {
          rank: 1,
          startMs: 1_000,
          endMs: 8_000,
          score: 0.9,
          reason: '反杀',
          evidenceIds: ['frame-1'],
          suggestedDurationSeconds: 15,
        },
      ],
      targetDurationsSeconds: [15, 30, 45, 60],
      scriptStyle: 'ENERGETIC',
      maxVariants: 4,
    });

    expect(plans.map((plan) => plan.requestedDurationSeconds)).toEqual([15, 30, 45, 60]);
    expect(plans[0]).toMatchObject({ clipStartMs: 0, clipEndMs: 15_000, actualDurationMs: 15_000 });
    expect(plans.slice(1)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ clipStartMs: 0, clipEndMs: 20_000, actualDurationMs: 20_000 }),
      ]),
    );
    expect(plans.every((plan) => plan.clipStartMs >= 0 && plan.clipEndMs <= 20_000)).toBe(true);
    expect(persistence.variantPlans.get('run-1')).toEqual(plans);
  });

  it('Variant 组合超过预算时在持久化前拒绝', async () => {
    const { executor, persistence } = createSubject();
    const highlights = Array.from({ length: 3 }, (_, index) => ({
      rank: index + 1,
      startMs: index * 5_000,
      endMs: index * 5_000 + 4_000,
      score: 0.9 - index * 0.1,
      reason: `高光 ${index + 1}`,
      evidenceIds: [`frame-${index + 1}`],
      suggestedDurationSeconds: 15 as const,
    }));

    await expect(
      executor.planVariants({
        runId: 'run-1',
        sourceDurationMs: 60_000,
        highlights,
        targetDurationsSeconds: [15, 30],
        scriptStyle: 'ENERGETIC',
        maxVariants: 5,
      }),
    ).rejects.toMatchObject({ code: 'VARIANT_LIMIT_EXCEEDED' });
    expect(persistence.variantPlans.size).toBe(0);
  });

  it.each(['ENERGETIC', 'TACTICAL', 'HUMOROUS', 'STORYTELLING', 'CONCISE'] as const)(
    '五种脚本风格 %s 均可完成同一路径',
    async (style) => {
      const { executor, persistence } = createSubject();

      const result = await executor.runVariantContent(makeVariant(`variant-${style}`, style));

      expect(result.status).toBe('SUCCEEDED');
      expect(persistence.scripts.get(`variant-${style}`)?.style).toBe(style);
    },
  );

  it('脚本超出朗读预算时最多压缩修订一次', async () => {
    const { executor, provider } = createSubject();
    provider.scriptOutputs.push(makeScriptOutput(20_000), makeScriptOutput(14_000));

    const result = await executor.runVariantContent(makeVariant('variant-compress'));

    expect(result.status).toBe('SUCCEEDED');
    expect(provider.calls.scripts).toHaveLength(2);
    expect(provider.calls.scripts[1]?.context.userIntent).toContain('压缩');
  });

  it('单个 Variant 脚本两次超时只隔离该 Variant，其他 Variant 继续', async () => {
    const { executor, persistence, provider } = createSubject();
    provider.scriptOutputs.push(makeScriptOutput(20_000), makeScriptOutput(19_000));

    const results = await executor.runVariants([
      makeVariant('variant-failed'),
      makeVariant('variant-succeeded'),
    ]);

    expect(results.map((result) => result.status)).toEqual(['FAILED', 'SUCCEEDED']);
    expect(persistence.failures.get('variant-failed')).toMatchObject({
      code: 'SCRIPT_DURATION_BUDGET_EXCEEDED',
    });
    expect(persistence.scripts.has('variant-succeeded')).toBe(true);
  });

  it('配音必须经过媒体探测，重试时复用唯一活动资产', async () => {
    const { executor, mediaProbe, persistence, provider } = createSubject();
    const variant = makeVariant('variant-voice-retry');

    const first = await executor.runVariantContent(variant);
    const second = await executor.runVariantContent(variant);

    expect(first.status).toBe('SUCCEEDED');
    expect(second.status).toBe('SUCCEEDED');
    expect(provider.calls.speech).toHaveLength(1);
    expect(mediaProbe.calls).toHaveLength(1);
    expect(persistence.voices.size).toBe(1);
    expect(persistence.voices.get(variant.variantId)).toMatchObject({
      durationMs: 14_500,
      checksumSha256: 'a'.repeat(64),
      format: 'mp3',
    });
  });

  it('拒绝非单调、重叠或超过配音时长的字幕', async () => {
    const { executor, persistence, provider } = createSubject();
    provider.subtitleOutput = {
      data: {
        segments: [
          { startMs: 0, endMs: 8_000, text: '第一句' },
          { startMs: 7_500, endMs: 15_000, text: '第二句' },
        ],
        srt: 'invalid',
        ass: 'invalid',
      },
      metadata: {
        provider: 'fake',
        model: 'fake-subtitle-v1',
        durationMs: 1,
        usage: {},
      },
    };

    const result = await executor.runVariantContent(makeVariant('variant-invalid-subtitles'));

    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'INVALID_SUBTITLE_TIMELINE' });
    expect(persistence.subtitles.has('variant-invalid-subtitles')).toBe(false);
  });

  it('五平台标题必须完整、唯一并满足平台长度限制', async () => {
    const { executor, persistence, provider } = createSubject();
    provider.titleOutput = {
      data: {
        titles: [
          {
            platform: 'DOUYIN',
            title: '这是一条明显超过抖音标题长度约束的测试标题需要在发布前被系统明确拒绝',
          },
          { platform: 'KUAISHOU', title: '关键反杀' },
          { platform: 'BILIBILI', title: '关键反杀' },
          { platform: 'XIAOHONGSHU', title: '关键反杀' },
          { platform: 'WECHAT_CHANNELS', title: '关键反杀' },
        ],
      },
      metadata: {
        provider: 'fake',
        model: 'fake-title-v1',
        durationMs: 1,
        usage: {},
      },
    };

    const result = await executor.runVariantContent(makeVariant('variant-invalid-title'));

    expect(result).toMatchObject({ status: 'FAILED', errorCode: 'INVALID_PLATFORM_TITLES' });
    expect(persistence.platformPackages.has('variant-invalid-title')).toBe(false);
  });
});
