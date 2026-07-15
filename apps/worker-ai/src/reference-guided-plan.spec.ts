import type {
  AiProviderBundle,
  ReferenceGuidanceDimension,
  ReferenceStyleProfile,
  SourceEvidence,
} from '@gameflow/ai';
import { createDeterministicFakeAiProvider } from '@gameflow/ai';

import {
  AiContentStageExecutor,
  type AiStagePersistencePort,
  type MediaProbePort,
} from './content-stage-executor';

import {
  buildReferenceGuidedPlan,
  type ReferenceGuidedPlanInput,
  type ReferenceGuidedPlanError,
} from './reference-guided-plan';

const secretReferenceFact = '参考视频里红队在第十分钟击败了蓝队';
const secretReferenceLine = '原台词：这一招叫作天外飞仙';
const secretReferenceAssetId = 'reference-asset-secret-001';

const styleEvidence = (observedPattern: string, confidence = 0.9) => [
  { startMs: 0, endMs: 1_000, confidence, observedPattern },
];

const makeStyleProfile = (): ReferenceStyleProfile => ({
  profileVersion: 'style-profile-v1',
  opening: {
    availability: 'AVAILABLE',
    hookType: 'RESULT_FIRST',
    durationMsRange: [600, 1_500],
    visualEntry: 'ACTION_FIRST',
    narrationEntry: 'IMMEDIATE',
    evidence: styleEvidence(secretReferenceFact),
  },
  pacing: {
    availability: 'AVAILABLE',
    shotDurationMsRange: [700, 1_600],
    cutDensity: 'HIGH',
    informationDensity: 'HIGH',
    wordsPerMinuteRange: [180, 230],
    pauseStyle: 'SHORT',
    evidence: styleEvidence(secretReferenceLine),
  },
  narration: {
    availability: 'AVAILABLE',
    tone: 'DIRECT',
    energy: 'HIGH',
    pointOfView: 'FIRST_PERSON',
    sentencePattern: 'SHORT',
    emotionalArc: 'BUILD_TO_PAYOFF',
    evidence: styleEvidence(secretReferenceAssetId),
  },
  scriptStructure: {
    availability: 'AVAILABLE',
    beats: [
      { role: 'HOOK', order: 0, durationRatio: 0.2 },
      { role: 'PAYOFF', order: 1, durationRatio: 0.8 },
    ],
    evidence: styleEvidence('结果前置，再补充过程'),
  },
  copyStyle: {
    availability: 'AVAILABLE',
    titlePattern: 'QUESTION',
    formality: 'CASUAL',
    sentenceLength: 'SHORT',
    punctuation: 'RESTRAINED',
    callToAction: 'NONE',
    evidence: styleEvidence('疑问式标题'),
  },
  visualStyle: {
    availability: 'AVAILABLE',
    layout: 'GAMEPLAY_FOCUS',
    subtitlePosition: 'LOWER_THIRD',
    subtitleDensity: 'MEDIUM',
    transitions: ['CUT'],
    brightness: 'BALANCED',
    contrast: 'HIGH',
    evidence: styleEvidence('画面主体优先'),
  },
  audioMix: {
    availability: 'AVAILABLE',
    sourceAudio: 'MEDIUM',
    backgroundMusic: 'LOW',
    narration: 'HIGH',
    evidence: styleEvidence('旁白占主导'),
  },
  confidence: 0.87,
  provenance: {
    schemaVersion: '1.0.0',
    model: 'fake-reference-style-v1',
    promptVersion: 'fake-prompt-v1',
    inputChecksum: 'b'.repeat(64),
    durationMs: 5,
    usage: { inputTokens: 20, outputTokens: 10 },
  },
});

const sourceEvidence: SourceEvidence[] = [
  {
    id: 'source-highlight-1',
    kind: 'SCENE',
    startMs: 2_000,
    endMs: 9_000,
    summary: '源视频玩家完成关键反杀',
  },
];

const supportedDimensions = [
  'OPENING',
  'PACING',
  'NARRATION',
  'SCRIPT_STRUCTURE',
  'COPY_STYLE',
  'VISUAL_STYLE',
] as const satisfies readonly ReferenceGuidanceDimension[];

const makeGuidedInput = (): ReferenceGuidedPlanInput => ({
  mode: 'REFERENCE_GUIDED' as const,
  runId: 'run-reference-1',
  sourceEvidence,
  userIntent: '只根据源视频高光创作新内容',
  profileVersionId: 'profile-version-1',
  styleProfile: makeStyleProfile(),
  selectedDimensions: [...supportedDimensions],
});

describe('buildReferenceGuidedPlan', () => {
  it('标准模式不创建或携带任何参考引导数据', () => {
    const plan = buildReferenceGuidedPlan({
      mode: 'STANDARD',
      runId: 'run-standard-1',
      sourceEvidence,
      userIntent: '根据源视频完成原创解说',
    });

    expect(plan).toMatchObject({
      mode: 'STANDARD',
      runId: 'run-standard-1',
      appliedDimensions: [],
      disabledDimensions: [],
      constraints: {},
      generationContext: { sourceEvidence, referenceGuidance: null },
    });
    expect(JSON.stringify(plan)).not.toContain('profile');
  });

  it('将全部六类支持维度转换为不含参考证据文本的抽象约束', () => {
    const plan = buildReferenceGuidedPlan(makeGuidedInput());

    expect(plan.mode).toBe('REFERENCE_GUIDED');
    expect(plan.appliedDimensions).toEqual(supportedDimensions);
    expect(Object.keys(plan.constraints)).toEqual([
      'opening',
      'pacing',
      'narration',
      'scriptStructure',
      'copyStyle',
      'visualStyle',
    ]);
    expect(plan.constraints).toMatchObject({
      opening: { hookType: 'RESULT_FIRST', visualEntry: 'ACTION_FIRST' },
      pacing: { cutDensity: 'HIGH', pauseStyle: 'SHORT' },
      narration: { tone: 'DIRECT', sentencePattern: 'SHORT' },
      scriptStructure: { beats: [{ role: 'HOOK' }, { role: 'PAYOFF' }] },
      copyStyle: { titlePattern: 'QUESTION', sentenceLength: 'SHORT' },
      visualStyle: { layout: 'GAMEPLAY_FOCUS', transitions: ['CUT'] },
    });
    expect(
      Object.values(plan.generationContext.referenceGuidance?.dimensions ?? {}).every(
        (dimension) => dimension !== undefined && dimension.evidence.length === 0,
      ),
    ).toBe(true);
    expect(plan.originalityRules).toEqual({
      facts: 'SOURCE_EVIDENCE_ONLY',
      wording: 'GENERATE_NEW_TEXT',
      voice: 'CONTROLLED_SYNTHETIC_ONLY',
      assetLineage: 'SOURCE_OR_GENERATED_ONLY',
    });
  });

  it('部分选择只应用用户确认的维度，未选择维度不会泄漏', () => {
    const input = makeGuidedInput();
    input.styleProfile.narration = {
      ...input.styleProfile.narration,
      availability: 'LOW_CONFIDENCE',
    };
    input.selectedDimensions = ['OPENING', 'COPY_STYLE'];

    const plan = buildReferenceGuidedPlan(input);

    expect(plan.appliedDimensions).toEqual(['OPENING', 'COPY_STYLE']);
    expect(Object.keys(plan.constraints)).toEqual(['opening', 'copyStyle']);
    expect(plan.disabledDimensions).toContainEqual({
      dimension: 'NARRATION',
      reason: 'LOW_CONFIDENCE',
    });
    expect(plan.generationContext.referenceGuidance?.selectedDimensions).toEqual([
      'OPENING',
      'COPY_STYLE',
    ]);
  });

  it('用户选择低置信度维度时明确阻断，不会静默启用', () => {
    const input = makeGuidedInput();
    input.styleProfile.narration = {
      ...input.styleProfile.narration,
      availability: 'LOW_CONFIDENCE',
    };
    input.selectedDimensions = ['NARRATION'];

    expect(() => buildReferenceGuidedPlan(input)).toThrow(
      expect.objectContaining<Partial<ReferenceGuidedPlanError>>({
        code: 'REFERENCE_DIMENSION_DISABLED',
        disabledDimensions: [{ dimension: 'NARRATION', reason: 'LOW_CONFIDENCE' }],
      }),
    );
  });

  it.each([
    ['fullTranscript', '完整参考转写'],
    ['ocrText', '参考 OCR'],
    ['rawFrames', ['reference-frame-1']],
    ['referenceAudioObjectKey', 'reference/audio.wav'],
    ['personIdentity', '某创作者'],
    ['voiceEmbedding', [0.1, 0.2]],
    ['logo', '参考 Logo'],
    ['watermark', '参考水印'],
    ['musicFingerprint', 'music-fingerprint'],
    ['referenceAssetId', secretReferenceAssetId],
  ])('拒绝生成边界上的恶意额外字段 %s', (field, value) => {
    const unsafe = { ...makeGuidedInput(), [field]: value };

    expect(() => buildReferenceGuidedPlan(unsafe)).toThrow(
      expect.objectContaining({ code: 'UNSAFE_REFERENCE_INPUT' }),
    );
  });

  it.each([
    ['speakerIdentity', '某创作者'],
    ['voiceprint', [0.1, 0.2]],
    ['logo', '参考 Logo'],
    ['watermark', '参考水印'],
    ['musicFingerprint', 'music-fingerprint'],
    ['fullTranscript', '完整参考台词'],
  ])('拒绝 StyleProfile 内的禁用字段 %s', (field, value) => {
    const input = makeGuidedInput();
    input.styleProfile = { ...input.styleProfile, [field]: value } as ReferenceStyleProfile;

    expect(() => buildReferenceGuidedPlan(input)).toThrow(
      expect.objectContaining({ code: 'INVALID_STYLE_PROFILE' }),
    );
  });

  it('参考事实、原台词、参考证据摘要和参考 Asset ID 均不进入生成计划', () => {
    const plan = buildReferenceGuidedPlan(makeGuidedInput());
    const serialized = JSON.stringify(plan);

    expect(serialized).not.toContain(secretReferenceFact);
    expect(serialized).not.toContain(secretReferenceLine);
    expect(serialized).not.toContain(secretReferenceAssetId);
    expect(serialized).not.toContain('observedPattern');
    expect(serialized).not.toContain('inputChecksum');
    expect(plan.generationContext.sourceEvidence).toEqual(sourceEvidence);
  });

  it('不支持将音频混合维度错误地塞入脚本与文案计划', () => {
    const input = makeGuidedInput();
    input.selectedDimensions = ['AUDIO_MIX'];

    expect(() => buildReferenceGuidedPlan(input)).toThrow(
      expect.objectContaining({ code: 'UNSUPPORTED_REFERENCE_DIMENSION' }),
    );
  });

  it('通过内容执行器边界提交安全计划，供后续 Script 和 Title 共用', async () => {
    const commitStage = jest.fn<Promise<void>, [unknown]>().mockResolvedValue(undefined);
    const executor = new AiContentStageExecutor({
      provider: {} as AiProviderBundle,
      persistence: { commitStage } as unknown as AiStagePersistencePort,
      mediaProbe: {} as MediaProbePort,
    });

    const plan = await executor.buildReferenceGuidedPlan(makeGuidedInput());

    expect(plan.generationContext.referenceGuidance?.selectedDimensions).toEqual(
      supportedDimensions,
    );
    expect(commitStage).toHaveBeenCalledWith(
      expect.objectContaining({
        stageKey: 'REFERENCE_GUIDED_PLAN',
        scopeId: 'run-reference-1',
        status: 'SUCCEEDED',
        result: { plan },
      }),
    );
    expect(JSON.stringify(commitStage.mock.calls)).not.toContain(secretReferenceFact);
  });

  it('内容执行器在调用 Provider 前阻断绕过构建器注入的参考证据文本', async () => {
    const plan = buildReferenceGuidedPlan({
      ...makeGuidedInput(),
      selectedDimensions: ['OPENING'],
    });
    if (plan.mode !== 'REFERENCE_GUIDED' || !plan.generationContext.referenceGuidance) {
      throw new Error('测试前置条件不成立');
    }
    plan.generationContext.referenceGuidance.dimensions.opening?.evidence.push({
      startMs: 0,
      endMs: 1_000,
      confidence: 0.99,
      observedPattern: secretReferenceLine,
    });
    const provider = createDeterministicFakeAiProvider();
    const generateScript = jest.spyOn(provider, 'generateScript');
    const persistence = {
      commitStage: jest.fn().mockResolvedValue(undefined),
      markVariantFailed: jest.fn().mockResolvedValue(undefined),
    } as unknown as AiStagePersistencePort;
    const executor = new AiContentStageExecutor({
      provider,
      persistence,
      mediaProbe: {} as MediaProbePort,
    });

    const result = await executor.runVariantContent({
      runId: 'run-reference-1',
      variantId: 'variant-unsafe-reference',
      targetDurationSeconds: 15,
      scriptStyle: 'ENERGETIC',
      context: plan.generationContext,
      voiceStyle: {
        voiceCatalogId: 'narrator-cn-1',
        speed: 1,
        energy: 0.8,
        pause: 'MEDIUM',
        emphasis: 'STRONG',
        emotion: 'EXCITED',
      },
    });

    expect(result).toMatchObject({
      status: 'FAILED',
      errorCode: 'UNSAFE_REFERENCE_GENERATION_CONTEXT',
    });
    expect(generateScript).not.toHaveBeenCalled();
  });
});
