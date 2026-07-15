import {
  cjkNgramOverlap,
  fingerprintMatch,
  longestCommonContiguous,
  prepareAllowlist,
  prepareText,
  type PreparedText,
} from './text-similarity';

export type OriginalityDecision = 'PASS' | 'REWRITE_REQUIRED' | 'BLOCKED';

export type AssetLineageRole =
  'SOURCE_VIDEO' | 'REFERENCE_VIDEO' | 'APPROVED_TTS' | 'GENERATED_BACKGROUND' | 'FONT';

export interface OriginalityAssessmentInput {
  readonly generated: {
    readonly script: string;
    readonly titles: readonly string[];
    readonly coverCopy?: string;
  };
  readonly references: readonly { readonly id: string; readonly text: string }[];
  readonly attempt: number;
  readonly allowlist?: readonly string[];
  readonly voiceSafety: {
    readonly usesReferenceAudio: boolean;
    readonly usesSpeakerEmbedding: boolean;
    readonly requestedRealPersonIdentity: string | null;
  };
  readonly lineage: readonly {
    readonly assetId: string;
    readonly role: AssetLineageRole;
  }[];
}

export interface OriginalityRules {
  readonly checkerVersion: string;
  readonly maxContinuousCjkChars: number;
  readonly maxContinuousEnglishWords: number;
  readonly cjkNgramSize: number;
  readonly maxCjkNgramOverlapRatio: number;
  readonly minSharedCjkNgrams: number;
  readonly minLongestCommonSubstringChars: number;
  readonly maxLongestCommonSubstringRatio: number;
  readonly minExactSentenceUnits: number;
  readonly maxInputChars: number;
}

export type OriginalityRiskCode =
  | 'CJK_CONTIGUOUS_MATCH'
  | 'ENGLISH_CONTIGUOUS_MATCH'
  | 'CJK_NGRAM_OVERLAP'
  | 'LONGEST_COMMON_SUBSTRING'
  | 'EXACT_SENTENCE_MATCH'
  | 'REFERENCE_AUDIO_USED'
  | 'SPEAKER_EMBEDDING_USED'
  | 'REAL_PERSON_VOICE_IDENTITY'
  | 'REFERENCE_ASSET_LINEAGE';

export interface OriginalityRisk {
  readonly code: OriginalityRiskCode;
  readonly category: 'TEXT_OVERLAP' | 'VOICE_IDENTITY' | 'ASSET_LINEAGE';
  readonly message: string;
  readonly generatedField?: string;
  readonly referenceId?: string;
  readonly matchedLength?: number;
  readonly score?: number;
  readonly threshold?: number;
  readonly matchFingerprint?: string;
}

export interface OriginalityAssessment {
  readonly checkerVersion: string;
  readonly decision: OriginalityDecision;
  readonly attempt: number;
  readonly canProceedToTts: boolean;
  readonly requiresRewrite: boolean;
  readonly nextAction:
    'NONE' | 'REWRITE_ONCE' | 'STOP_VARIANT' | 'USE_CONTROLLED_VOICE' | 'REMOVE_REFERENCE_LINEAGE';
  readonly risks: readonly OriginalityRisk[];
  readonly disclaimer: string;
}

export const DEFAULT_ORIGINALITY_RULES: OriginalityRules = {
  checkerVersion: 'originality@1.0.0',
  maxContinuousCjkChars: 12,
  maxContinuousEnglishWords: 8,
  cjkNgramSize: 4,
  maxCjkNgramOverlapRatio: 0.45,
  minSharedCjkNgrams: 4,
  minLongestCommonSubstringChars: 12,
  maxLongestCommonSubstringRatio: 0.5,
  minExactSentenceUnits: 8,
  maxInputChars: 1_000_000,
};

const DISCLAIMER = '该结果仅用于产品风险筛查，不构成法律意见或不侵权保证。';

interface GeneratedField {
  readonly name: string;
  readonly text: string;
}

export class OriginalityGuard {
  private readonly rules: OriginalityRules;

  constructor(rules: Partial<OriginalityRules> = {}) {
    this.rules = { ...DEFAULT_ORIGINALITY_RULES, ...rules };
    this.validateRules();
  }

  assess(input: OriginalityAssessmentInput): OriginalityAssessment {
    this.validateInput(input);

    const hardRisks = this.findHardBlockers(input);
    if (hardRisks.length > 0) {
      const hasLineageRisk = hardRisks.some(({ category }) => category === 'ASSET_LINEAGE');
      return this.createAssessment(input.attempt, 'BLOCKED', hardRisks, {
        requiresRewrite: false,
        nextAction: hasLineageRisk ? 'REMOVE_REFERENCE_LINEAGE' : 'USE_CONTROLLED_VOICE',
      });
    }

    const textRisks = this.findTextRisks(input);
    if (textRisks.length === 0) {
      return this.createAssessment(input.attempt, 'PASS', [], {
        requiresRewrite: false,
        nextAction: 'NONE',
      });
    }

    if (input.attempt === 1) {
      return this.createAssessment(input.attempt, 'REWRITE_REQUIRED', textRisks, {
        requiresRewrite: true,
        nextAction: 'REWRITE_ONCE',
      });
    }

    return this.createAssessment(input.attempt, 'BLOCKED', textRisks, {
      requiresRewrite: false,
      nextAction: 'STOP_VARIANT',
    });
  }

  private findHardBlockers(input: OriginalityAssessmentInput): OriginalityRisk[] {
    const risks: OriginalityRisk[] = [];

    if (input.voiceSafety.usesReferenceAudio) {
      risks.push({
        code: 'REFERENCE_AUDIO_USED',
        category: 'VOICE_IDENTITY',
        message: '配音输入包含参考音频，必须改用受控合成声音。',
      });
    }
    if (input.voiceSafety.usesSpeakerEmbedding) {
      risks.push({
        code: 'SPEAKER_EMBEDDING_USED',
        category: 'VOICE_IDENTITY',
        message: '配音输入包含 speaker embedding，当前流程禁止声音克隆。',
      });
    }
    if ((input.voiceSafety.requestedRealPersonIdentity ?? '').trim().length > 0) {
      risks.push({
        code: 'REAL_PERSON_VOICE_IDENTITY',
        category: 'VOICE_IDENTITY',
        message: '配音配置要求复现真人身份，必须选择受控合成声音。',
      });
    }

    for (const asset of input.lineage) {
      if (asset.role === 'REFERENCE_VIDEO') {
        risks.push({
          code: 'REFERENCE_ASSET_LINEAGE',
          category: 'ASSET_LINEAGE',
          message: `输出 lineage 包含参考素材 ${asset.assetId}，不得进入渲染或下载。`,
        });
      }
    }

    return risks;
  }

  private findTextRisks(input: OriginalityAssessmentInput): OriginalityRisk[] {
    const allowlist = prepareAllowlist(input.allowlist ?? []);
    const generatedFields = this.generatedFields(input);
    const preparedReferences = input.references.map((reference) => ({
      id: reference.id,
      prepared: prepareText(reference.text, allowlist),
    }));
    const risks: OriginalityRisk[] = [];

    for (const field of generatedFields) {
      const generated = prepareText(field.text, allowlist);
      for (const reference of preparedReferences) {
        risks.push(...this.compare(field.name, generated, reference.id, reference.prepared));
      }
    }

    return risks;
  }

  private compare(
    generatedField: string,
    generated: PreparedText,
    referenceId: string,
    reference: PreparedText,
  ): OriginalityRisk[] {
    const risks: OriginalityRisk[] = [];
    const commonCjk = longestCommonContiguous(reference.cjk, generated.cjk);
    if (commonCjk.length > this.rules.maxContinuousCjkChars) {
      risks.push({
        code: 'CJK_CONTIGUOUS_MATCH',
        category: 'TEXT_OVERLAP',
        message: `检测到 ${commonCjk.length} 个连续中文字符重合。`,
        generatedField,
        referenceId,
        matchedLength: commonCjk.length,
        threshold: this.rules.maxContinuousCjkChars,
        matchFingerprint: fingerprintMatch(commonCjk.tokens),
      });
    }

    const commonEnglish = longestCommonContiguous(reference.englishWords, generated.englishWords);
    if (commonEnglish.length > this.rules.maxContinuousEnglishWords) {
      risks.push({
        code: 'ENGLISH_CONTIGUOUS_MATCH',
        category: 'TEXT_OVERLAP',
        message: `检测到 ${commonEnglish.length} 个连续英文单词重合。`,
        generatedField,
        referenceId,
        matchedLength: commonEnglish.length,
        threshold: this.rules.maxContinuousEnglishWords,
        matchFingerprint: fingerprintMatch(commonEnglish.tokens),
      });
    }

    const ngrams = cjkNgramOverlap(reference.cjk, generated.cjk, this.rules.cjkNgramSize);
    if (
      ngrams.shared >= this.rules.minSharedCjkNgrams &&
      ngrams.ratio >= this.rules.maxCjkNgramOverlapRatio
    ) {
      risks.push({
        code: 'CJK_NGRAM_OVERLAP',
        category: 'TEXT_OVERLAP',
        message: `中文 ${this.rules.cjkNgramSize}-gram 重合率为 ${ngrams.ratio.toFixed(3)}。`,
        generatedField,
        referenceId,
        matchedLength: ngrams.shared,
        score: ngrams.ratio,
        threshold: this.rules.maxCjkNgramOverlapRatio,
        ...(ngrams.fingerprint === undefined ? {} : { matchFingerprint: ngrams.fingerprint }),
      });
    }

    const commonText = longestCommonContiguous(reference.compact, generated.compact);
    const commonTextRatio =
      generated.compact.length === 0 ? 0 : commonText.length / generated.compact.length;
    if (
      commonText.length >= this.rules.minLongestCommonSubstringChars &&
      commonTextRatio >= this.rules.maxLongestCommonSubstringRatio
    ) {
      risks.push({
        code: 'LONGEST_COMMON_SUBSTRING',
        category: 'TEXT_OVERLAP',
        message: `最长公共连续片段占生成字段的 ${(commonTextRatio * 100).toFixed(1)}%。`,
        generatedField,
        referenceId,
        matchedLength: commonText.length,
        score: commonTextRatio,
        threshold: this.rules.maxLongestCommonSubstringRatio,
        matchFingerprint: fingerprintMatch(commonText.tokens),
      });
    }

    const referenceSentences = new Set(reference.sentences);
    const matchingSentence = generated.sentences.find(
      (sentence) =>
        Array.from(sentence).length >= this.rules.minExactSentenceUnits &&
        referenceSentences.has(sentence),
    );
    if (matchingSentence !== undefined) {
      risks.push({
        code: 'EXACT_SENTENCE_MATCH',
        category: 'TEXT_OVERLAP',
        message: '检测到规范化后完整句子重合。',
        generatedField,
        referenceId,
        matchedLength: Array.from(matchingSentence).length,
        threshold: this.rules.minExactSentenceUnits,
        matchFingerprint: fingerprintMatch(Array.from(matchingSentence)),
      });
    }

    return risks;
  }

  private generatedFields(input: OriginalityAssessmentInput): GeneratedField[] {
    const fields: GeneratedField[] = [{ name: 'SCRIPT', text: input.generated.script }];
    input.generated.titles.forEach((title, index) =>
      fields.push({ name: `TITLE_${index}`, text: title }),
    );
    if ((input.generated.coverCopy ?? '').trim().length > 0) {
      fields.push({ name: 'COVER_COPY', text: input.generated.coverCopy! });
    }
    return fields;
  }

  private createAssessment(
    attempt: number,
    decision: OriginalityDecision,
    risks: readonly OriginalityRisk[],
    outcome: Pick<OriginalityAssessment, 'requiresRewrite' | 'nextAction'>,
  ): OriginalityAssessment {
    return {
      checkerVersion: this.rules.checkerVersion,
      decision,
      attempt,
      canProceedToTts: decision === 'PASS',
      requiresRewrite: outcome.requiresRewrite,
      nextAction: outcome.nextAction,
      risks,
      disclaimer: DISCLAIMER,
    };
  }

  private validateInput(input: OriginalityAssessmentInput): void {
    if (!Number.isInteger(input.attempt) || input.attempt < 1) {
      throw new Error('Originality assessment attempt must be a positive integer');
    }
    const inputChars =
      input.generated.script.length +
      input.generated.titles.reduce((total, title) => total + title.length, 0) +
      (input.generated.coverCopy?.length ?? 0) +
      input.references.reduce((total, reference) => total + reference.text.length, 0);
    if (inputChars > this.rules.maxInputChars) {
      throw new Error('Originality assessment input exceeds maxInputChars');
    }
    if (input.references.some((reference) => reference.id.trim().length === 0)) {
      throw new Error('Originality assessment reference id must not be empty');
    }
  }

  private validateRules(): void {
    const positiveIntegers = [
      this.rules.maxContinuousCjkChars,
      this.rules.maxContinuousEnglishWords,
      this.rules.cjkNgramSize,
      this.rules.minSharedCjkNgrams,
      this.rules.minLongestCommonSubstringChars,
      this.rules.minExactSentenceUnits,
      this.rules.maxInputChars,
    ];
    if (positiveIntegers.some((value) => !Number.isInteger(value) || value < 1)) {
      throw new Error('Originality integer rule values must be positive integers');
    }
    if (
      this.rules.maxCjkNgramOverlapRatio <= 0 ||
      this.rules.maxCjkNgramOverlapRatio > 1 ||
      this.rules.maxLongestCommonSubstringRatio <= 0 ||
      this.rules.maxLongestCommonSubstringRatio > 1
    ) {
      throw new Error('Originality ratio rule values must be in (0, 1]');
    }
  }
}
