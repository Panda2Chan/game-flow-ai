import {
  isolateReferenceGuidedGenerationInput,
  referenceStyleProfileSchema,
  speechInputSchema,
  type ReferenceGuidanceDimension,
} from '../src';

const selectedDimensions: ReferenceGuidanceDimension[] = [
  'OPENING',
  'PACING',
  'NARRATION',
  'SCRIPT_STRUCTURE',
  'COPY_STYLE',
];

describe('参考内容 allowlist 与下游隔离', () => {
  it.each([
    ['transcript', '完整参考台词'],
    ['speakerIdentity', '某真人创作者'],
    ['voiceEmbedding', [0.1, 0.2]],
    ['logo', '品牌标识'],
    ['watermark', '水印位置'],
    ['musicFingerprint', 'fingerprint'],
    ['slogan', '独特口号'],
  ])('StyleProfile 拒绝禁用字段 %s', (field, value) => {
    const unsafe = {
      profileVersion: 'style-profile-v1',
      opening: {},
      pacing: {},
      narration: {},
      scriptStructure: {},
      copyStyle: {},
      visualStyle: {},
      audioMix: {},
      confidence: 0.8,
      provenance: {},
      [field]: value,
    };

    expect(referenceStyleProfileSchema.safeParse(unsafe).success).toBe(false);
  });

  it('显式挑选允许字段，参考帧、音频、完整转写与 OCR 不会进入生成输入', () => {
    const styleProfile = {
      profileVersion: 'style-profile-v1',
      opening: {
        availability: 'AVAILABLE' as const,
        hookType: 'RESULT_FIRST' as const,
        durationMsRange: [600, 1_500] as [number, number],
        visualEntry: 'ACTION_FIRST' as const,
        narrationEntry: 'IMMEDIATE' as const,
        evidence: [{ startMs: 0, endMs: 900, confidence: 0.9, observedPattern: '先展示结果' }],
      },
      pacing: {
        availability: 'AVAILABLE' as const,
        shotDurationMsRange: [700, 1_600] as [number, number],
        cutDensity: 'HIGH' as const,
        informationDensity: 'HIGH' as const,
        wordsPerMinuteRange: [180, 230] as [number, number],
        pauseStyle: 'SHORT' as const,
        evidence: [{ startMs: 0, endMs: 4_000, confidence: 0.85, observedPattern: '快速推进' }],
      },
      narration: {
        availability: 'AVAILABLE' as const,
        tone: 'DIRECT' as const,
        energy: 'HIGH' as const,
        pointOfView: 'FIRST_PERSON' as const,
        sentencePattern: 'SHORT' as const,
        emotionalArc: 'BUILD_TO_PAYOFF' as const,
        evidence: [{ startMs: 0, endMs: 3_000, confidence: 0.82, observedPattern: '短句推进' }],
      },
      scriptStructure: {
        availability: 'AVAILABLE' as const,
        beats: [
          { role: 'HOOK' as const, order: 0, durationRatio: 0.2 },
          { role: 'PAYOFF' as const, order: 1, durationRatio: 0.8 },
        ],
        evidence: [{ startMs: 0, endMs: 8_000, confidence: 0.8, observedPattern: '结果前置' }],
      },
      copyStyle: {
        availability: 'AVAILABLE' as const,
        titlePattern: 'QUESTION' as const,
        formality: 'CASUAL' as const,
        sentenceLength: 'SHORT' as const,
        punctuation: 'RESTRAINED' as const,
        callToAction: 'NONE' as const,
        evidence: [{ startMs: 0, endMs: 2_000, confidence: 0.78, observedPattern: '疑问开场' }],
      },
      visualStyle: {
        availability: 'AVAILABLE' as const,
        layout: 'GAMEPLAY_FOCUS' as const,
        subtitlePosition: 'LOWER_THIRD' as const,
        subtitleDensity: 'MEDIUM' as const,
        transitions: ['CUT'] as 'CUT'[],
        brightness: 'BALANCED' as const,
        contrast: 'HIGH' as const,
        evidence: [{ startMs: 0, endMs: 5_000, confidence: 0.86, observedPattern: '画面优先' }],
      },
      audioMix: {
        availability: 'AVAILABLE' as const,
        sourceAudio: 'MEDIUM' as const,
        backgroundMusic: 'LOW' as const,
        narration: 'HIGH' as const,
        evidence: [{ startMs: 0, endMs: 5_000, confidence: 0.8, observedPattern: '旁白占主导' }],
      },
      confidence: 0.83,
      provenance: {
        schemaVersion: '1.0.0',
        model: 'fake-reference-style-v1',
        promptVersion: 'fake-prompt-v1',
        inputChecksum: 'b'.repeat(64),
        durationMs: 5,
        usage: { inputTokens: 0, outputTokens: 0 },
      },
    };

    const isolated = isolateReferenceGuidedGenerationInput({
      sourceEvidence: [
        {
          id: 'source-evidence-1',
          kind: 'FRAME',
          startMs: 2_000,
          endMs: 2_040,
          summary: '源视频中的反击画面',
        },
      ],
      userIntent: '讲清这次反击为什么成功',
      profileVersionId: 'profile-db-id-1',
      selectedDimensions,
      styleProfile,
      referenceArtifacts: {
        rawFrames: ['DO_NOT_LEAK_FRAME'],
        audioObjectKey: 'DO_NOT_LEAK_AUDIO',
        fullTranscript: 'DO_NOT_LEAK_TRANSCRIPT',
        ocrText: 'DO_NOT_LEAK_OCR',
      },
    });
    const serialized = JSON.stringify(isolated);

    expect(isolated.referenceGuidance?.selectedDimensions).toEqual(selectedDimensions);
    expect(serialized).not.toContain('DO_NOT_LEAK');
    expect(serialized).not.toContain('referenceArtifacts');
  });

  it('Speech 合同拒绝参考音频、speaker embedding 和真人身份', () => {
    const unsafeSpeechInput = {
      text: '全新脚本',
      voiceStyle: {
        voiceCatalogId: 'GF_NEUTRAL_01',
        speed: 1,
        energy: 0.5,
        pause: 'MEDIUM',
        emphasis: 'MEDIUM',
        emotion: 'NEUTRAL',
      },
      referenceAudio: new Uint8Array([1, 2, 3]),
      speakerEmbedding: [0.2, 0.4],
      speakerIdentity: '某真人创作者',
    };

    expect(speechInputSchema.safeParse(unsafeSpeechInput).success).toBe(false);
  });
});
