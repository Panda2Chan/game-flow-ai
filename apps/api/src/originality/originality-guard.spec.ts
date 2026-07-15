import { OriginalityGuard, type OriginalityAssessmentInput } from './originality-guard';

const safeInput = (
  overrides: Partial<OriginalityAssessmentInput> = {},
): OriginalityAssessmentInput => ({
  generated: {
    script: '这次先观察位置，再用新的路线完成反击。',
    titles: ['一次耐心判断带来的反击'],
    coverCopy: '抓住空档',
  },
  references: [
    {
      id: 'reference-1',
      text: '镜头快速切换，旁白先提出问题，然后展示操作过程。',
    },
  ],
  attempt: 1,
  allowlist: [],
  voiceSafety: {
    usesReferenceAudio: false,
    usesSpeakerEmbedding: false,
    requestedRealPersonIdentity: null,
  },
  lineage: [
    { assetId: 'source-video-1', role: 'SOURCE_VIDEO' },
    { assetId: 'voice-1', role: 'APPROVED_TTS' },
  ],
  ...overrides,
});

describe('OriginalityGuard', () => {
  const guard = new OriginalityGuard({
    maxContinuousCjkChars: 8,
    maxContinuousEnglishWords: 3,
    cjkNgramSize: 3,
    maxCjkNgramOverlapRatio: 0.55,
    minSharedCjkNgrams: 3,
    minLongestCommonSubstringChars: 8,
    maxLongestCommonSubstringRatio: 0.6,
    minExactSentenceUnits: 6,
  });

  it('规范化 NFKC、大小写、空白和标点后识别英文连续词', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: 'ＬＡＳＴ　ＳＥＣＯＮＤ！ Keep, Moving Now.', titles: [] },
        references: [{ id: 'reference-en', text: 'last second keep moving now' }],
      }),
    );

    expect(result.decision).toBe('REWRITE_REQUIRED');
    expect(result.risks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'ENGLISH_CONTIGUOUS_MATCH', matchedLength: 5 }),
      ]),
    );
  });

  it('识别跨空白和标点的中文连续片段、n-gram 与最长公共子串', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: '最后一秒，稳住节奏，抓住机会完成反击。', titles: [] },
        references: [{ id: 'reference-zh', text: '最后一秒稳住节奏抓住机会完成反击' }],
      }),
    );

    expect(result.decision).toBe('REWRITE_REQUIRED');
    expect(result.risks.map(({ code }) => code)).toEqual(
      expect.arrayContaining([
        'CJK_CONTIGUOUS_MATCH',
        'CJK_NGRAM_OVERLAP',
        'LONGEST_COMMON_SUBSTRING',
      ]),
    );
    expect(
      result.risks.every(
        (risk) =>
          risk.matchFingerprint === undefined || /^[a-f0-9]{64}$/.test(risk.matchFingerprint),
      ),
    ).toBe(true);
  });

  it('识别规范化后的完整句子重合', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: '先看小地图再做决定。接下来是全新的解释。', titles: [] },
        references: [{ id: 'reference-sentence', text: '另一个开头。先看小地图，再做决定！' }],
      }),
    );

    expect(result.risks).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'EXACT_SENTENCE_MATCH' })]),
    );
  });

  it.each([
    ['TITLE_0', { script: '全新的脚本内容', titles: ['独特标题不能直接复制'] }],
    ['COVER_COPY', { script: '全新的脚本内容', titles: [], coverCopy: '独特封面文案不能复制' }],
  ])('同时检查脚本之外的 %s 字段', (field, generated) => {
    const referenceText = field === 'TITLE_0' ? '独特标题不能直接复制' : '独特封面文案不能复制';
    const result = guard.assess(
      safeInput({ generated, references: [{ id: 'reference-copy', text: referenceText }] }),
    );

    expect(result.risks).toEqual(
      expect.arrayContaining([expect.objectContaining({ generatedField: field })]),
    );
  });

  it('从双方文本移除受控白名单事实短语，避免游戏名误报', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: '王者荣耀 亚瑟', titles: ['王者荣耀'] },
        references: [{ id: 'reference-allowlist', text: '王者荣耀，亚瑟。' }],
        allowlist: ['王者荣耀', '亚瑟'],
      }),
    );

    expect(result.decision).toBe('PASS');
    expect(result.risks).toEqual([]);
  });

  it('首次文本超限只要求一次原创化重写，并禁止进入 TTS', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: '这个完整句子不应该被直接复制。', titles: [] },
        references: [{ id: 'reference-rewrite', text: '这个完整句子不应该被直接复制。' }],
        attempt: 1,
      }),
    );

    expect(result).toEqual(
      expect.objectContaining({
        decision: 'REWRITE_REQUIRED',
        requiresRewrite: true,
        canProceedToTts: false,
        nextAction: 'REWRITE_ONCE',
      }),
    );
  });

  it('一次重写后仍超限直接阻断 Variant', () => {
    const result = guard.assess(
      safeInput({
        generated: { script: '这个完整句子不应该被直接复制。', titles: [] },
        references: [{ id: 'reference-block', text: '这个完整句子不应该被直接复制。' }],
        attempt: 2,
      }),
    );

    expect(result).toEqual(
      expect.objectContaining({
        decision: 'BLOCKED',
        requiresRewrite: false,
        canProceedToTts: false,
        nextAction: 'STOP_VARIANT',
      }),
    );
  });

  it.each([
    ['usesReferenceAudio', { usesReferenceAudio: true }],
    ['usesSpeakerEmbedding', { usesSpeakerEmbedding: true }],
    ['requestedRealPersonIdentity', { requestedRealPersonIdentity: '某真人创作者' }],
  ] as const)('声音身份风险 %s 直接阻断且不进入重写', (_name, unsafeFlag) => {
    const result = guard.assess(
      safeInput({
        voiceSafety: {
          usesReferenceAudio: false,
          usesSpeakerEmbedding: false,
          requestedRealPersonIdentity: null,
          ...unsafeFlag,
        },
      }),
    );

    expect(result.decision).toBe('BLOCKED');
    expect(result.requiresRewrite).toBe(false);
    expect(result.nextAction).toBe('USE_CONTROLLED_VOICE');
    expect(result.risks.some(({ category }) => category === 'VOICE_IDENTITY')).toBe(true);
  });

  it('任一 REFERENCE_VIDEO 祖先进入输出 lineage 时直接阻断', () => {
    const result = guard.assess(
      safeInput({
        lineage: [
          { assetId: 'source-video-1', role: 'SOURCE_VIDEO' },
          { assetId: 'reference-frame-1', role: 'REFERENCE_VIDEO' },
        ],
      }),
    );

    expect(result.decision).toBe('BLOCKED');
    expect(result.nextAction).toBe('REMOVE_REFERENCE_LINEAGE');
    expect(result.risks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'REFERENCE_ASSET_LINEAGE',
          category: 'ASSET_LINEAGE',
        }),
      ]),
    );
  });

  it('无风险时允许进入 TTS，并明确结果不构成法律保证', () => {
    const result = guard.assess(safeInput());

    expect(result.decision).toBe('PASS');
    expect(result.canProceedToTts).toBe(true);
    expect(result.disclaimer).toContain('不构成法律意见或不侵权保证');
    expect(result.checkerVersion).toMatch(/^originality@/);
  });

  it('拒绝无效 attempt，防止无限重写绕过门禁', () => {
    expect(() => guard.assess(safeInput({ attempt: 0 }))).toThrow(/attempt/);
  });
});
