import type { AiProviderBundle } from './ports';
import {
  coverBackgroundInputSchema,
  coverBackgroundOutputSchema,
  highlightAnalysisInputSchema,
  highlightAnalysisOutputSchema,
  platformTitlesInputSchema,
  platformTitlesOutputSchema,
  referenceStyleAnalysisInputSchema,
  referenceStyleAnalysisOutputSchema,
  scriptGenerationInputSchema,
  scriptOutputSchema,
  speechInputSchema,
  speechOutputSchema,
  subtitleAlignmentInputSchema,
  subtitleAlignmentOutputSchema,
  transcriptionInputSchema,
  transcriptionOutputSchema,
  type Platform,
  type ProviderMetadata,
  type ScriptOutput,
} from './schemas';

const metadata = (model: string, usage: ProviderMetadata['usage'] = {}): ProviderMetadata => ({
  provider: 'fake',
  model,
  durationMs: 0,
  usage,
});

const formatSrtTime = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const millis = milliseconds % 1_000;
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')},${millis.toString().padStart(3, '0')}`;
};

const formatAssTime = (milliseconds: number): string => {
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const seconds = Math.floor((milliseconds % 60_000) / 1_000);
  const centiseconds = Math.floor((milliseconds % 1_000) / 10);
  return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds
    .toString()
    .padStart(2, '0')}.${centiseconds.toString().padStart(2, '0')}`;
};

const createToneWav = (durationMs: number): Uint8Array => {
  const sampleRate = 16_000;
  const sampleCount = Math.max(1, Math.round((sampleRate * durationMs) / 1_000));
  const dataSize = sampleCount * 2;
  const bytes = new Uint8Array(44 + dataSize);
  const view = new DataView(bytes.buffer);
  const writeAscii = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index));
    }
  };

  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, dataSize, true);

  for (let index = 0; index < sampleCount; index += 1) {
    const attack = Math.min(1, index / 320);
    const release = Math.min(1, (sampleCount - index) / 320);
    const envelope = Math.min(attack, release);
    const sample = Math.round(
      Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 1_200 * envelope,
    );
    view.setInt16(44 + index * 2, sample, true);
  }

  return bytes;
};

const titleByPlatform: Record<Platform, string> = {
  DOUYIN: '最后一秒，这波反击怎么做到的？',
  KUAISHOU: '关键时刻稳住，完成极限反击',
  BILIBILI: '复盘一次极限反击：判断、时机与执行',
  XIAOHONGSHU: '游戏高光复盘｜最后一秒的正确选择',
  WECHAT_CHANNELS: '最后一秒完成反击，关键判断在这里',
};

export class DeterministicFakeAiProvider implements AiProviderBundle {
  async transcribe(rawInput: Parameters<AiProviderBundle['transcribe']>[0]) {
    const input = transcriptionInputSchema.parse(rawInput);
    return transcriptionOutputSchema.parse({
      data: {
        language: input.language === 'auto' ? 'zh' : input.language,
        segments: [
          {
            startMs: 0,
            endMs: input.durationMs,
            text: '关键时刻保持节奏，抓住机会完成反击。',
            confidence: 0.98,
          },
        ],
      },
      metadata: metadata('fake-transcription-v1', {
        audioInputSeconds: input.durationMs / 1_000,
      }),
    });
  }

  async analyzeHighlights(rawInput: Parameters<AiProviderBundle['analyzeHighlights']>[0]) {
    const input = highlightAnalysisInputSchema.parse(rawInput);
    const evidenceId = input.frames[0]?.evidenceId;
    const hasEvidence = evidenceId !== undefined;
    const candidateDurationMs = Math.min(15_000, input.durationMs);

    return highlightAnalysisOutputSchema.parse({
      data: {
        outcome: hasEvidence ? 'FOUND' : 'NOT_FOUND',
        highlights: hasEvidence
          ? [
              {
                startMs: 0,
                endMs: candidateDurationMs,
                score: 0.92,
                reason: '源画面包含明确的动作变化和结果反馈。',
                evidenceIds: [evidenceId],
                suggestedDurationSeconds: 15,
              },
            ]
          : [],
      },
      metadata: metadata('fake-highlight-v1'),
    });
  }

  async analyzeReferenceStyle(rawInput: Parameters<AiProviderBundle['analyzeReferenceStyle']>[0]) {
    const input = referenceStyleAnalysisInputSchema.parse(rawInput);
    const evidenceEndMs = Math.min(input.durationMs, 4_000);
    const evidence = [
      {
        startMs: 0,
        endMs: Math.max(1, evidenceEndMs),
        confidence: 0.86,
        observedPattern: '开头快速给出结果，随后补充过程。',
      },
    ];
    const audioAvailability = input.hasAudio ? 'AVAILABLE' : 'UNAVAILABLE';

    return referenceStyleAnalysisOutputSchema.parse({
      data: {
        profileVersion: 'style-profile-v1',
        opening: {
          availability: 'AVAILABLE',
          hookType: 'RESULT_FIRST',
          durationMsRange: [600, 1_500],
          visualEntry: 'ACTION_FIRST',
          narrationEntry: input.hasAudio ? 'IMMEDIATE' : 'NONE',
          evidence,
        },
        pacing: {
          availability: 'AVAILABLE',
          shotDurationMsRange: [
            700,
            Math.max(700, Math.round(input.rhythm.medianShotDurationMs * 1.4)),
          ],
          cutDensity: input.rhythm.cutsPerMinute >= 20 ? 'HIGH' : 'MEDIUM',
          informationDensity: 'HIGH',
          wordsPerMinuteRange: input.hasAudio
            ? [
                Math.max(0, Math.round(input.rhythm.wordsPerMinute * 0.9)),
                Math.round(input.rhythm.wordsPerMinute * 1.1),
              ]
            : [0, 0],
          pauseStyle: input.hasAudio ? 'SHORT' : 'NOT_APPLICABLE',
          evidence,
        },
        narration: {
          availability: audioAvailability,
          tone: input.hasAudio ? 'DIRECT' : 'NOT_APPLICABLE',
          energy: input.hasAudio ? 'HIGH' : 'NOT_APPLICABLE',
          pointOfView: input.hasAudio ? 'FIRST_PERSON' : 'NOT_APPLICABLE',
          sentencePattern: input.hasAudio ? 'SHORT' : 'NOT_APPLICABLE',
          emotionalArc: input.hasAudio ? 'BUILD_TO_PAYOFF' : 'NOT_APPLICABLE',
          evidence: input.hasAudio ? evidence : [],
        },
        scriptStructure: {
          availability: 'AVAILABLE',
          beats: [
            { role: 'HOOK', order: 0, durationRatio: 0.2 },
            { role: 'CONTEXT', order: 1, durationRatio: 0.3 },
            { role: 'PAYOFF', order: 2, durationRatio: 0.5 },
          ],
          evidence,
        },
        copyStyle: {
          availability: 'AVAILABLE',
          titlePattern: 'QUESTION',
          formality: 'CASUAL',
          sentenceLength: 'SHORT',
          punctuation: 'RESTRAINED',
          callToAction: 'NONE',
          evidence,
        },
        visualStyle: {
          availability: 'AVAILABLE',
          layout: 'GAMEPLAY_FOCUS',
          subtitlePosition: 'LOWER_THIRD',
          subtitleDensity: 'MEDIUM',
          transitions: ['CUT'],
          brightness: 'BALANCED',
          contrast: 'HIGH',
          evidence,
        },
        audioMix: {
          availability: audioAvailability,
          sourceAudio: input.hasAudio ? 'MEDIUM' : 'NONE',
          backgroundMusic: input.hasAudio ? 'LOW' : 'NONE',
          narration: input.hasAudio ? 'HIGH' : 'NONE',
          evidence: input.hasAudio ? evidence : [],
        },
        confidence: input.hasAudio ? 0.86 : 0.72,
        provenance: {
          schemaVersion: '1.0.0',
          model: 'fake-reference-style-v1',
          promptVersion: 'fake-reference-style-prompt-v1',
          inputChecksum: input.inputChecksum,
          durationMs: 0,
          usage: { inputTokens: 0, outputTokens: 0 },
        },
      },
      metadata: metadata('fake-reference-style-v1'),
    });
  }

  async generateScript(
    rawInput: Parameters<AiProviderBundle['generateScript']>[0],
  ): Promise<ScriptOutput> {
    const input = scriptGenerationInputSchema.parse(rawInput);
    const evidenceIds = input.context.sourceEvidence.map(({ id }) => id);
    const narration = '关键时刻先稳住节奏，再抓住对手空档，一次果断反击完成逆转。';

    return scriptOutputSchema.parse({
      data: {
        style: input.style,
        targetDurationSeconds: input.targetDurationSeconds,
        narration,
        summary: '基于源视频证据复盘关键反击。',
        estimatedSpeechDurationMs: Math.min(
          input.targetDurationSeconds * 1_000,
          narration.length * 180,
        ),
        beats: [
          {
            role: 'HOOK',
            text: '最后一秒，还有机会吗？',
            durationRatio: 0.3,
            sourceEvidenceIds: evidenceIds,
          },
          {
            role: 'PAYOFF',
            text: '稳住节奏，抓住空档，反击完成逆转。',
            durationRatio: 0.7,
            sourceEvidenceIds: evidenceIds,
          },
        ],
      },
      metadata: metadata('fake-script-v1'),
    });
  }

  async synthesizeSpeech(rawInput: Parameters<AiProviderBundle['synthesizeSpeech']>[0]) {
    const input = speechInputSchema.parse(rawInput);
    const durationMs = Math.max(
      800,
      Math.min(12_000, Math.round((input.text.length * 180) / input.voiceStyle.speed)),
    );

    return speechOutputSchema.parse({
      data: {
        audioBytes: createToneWav(durationMs),
        contentType: 'audio/wav',
        format: 'pcm_s16le',
        durationMs,
        sampleRateHz: 16_000,
        channels: 1,
      },
      metadata: metadata('fake-speech-v1', { audioOutputSeconds: durationMs / 1_000 }),
    });
  }

  async alignSubtitles(rawInput: Parameters<AiProviderBundle['alignSubtitles']>[0]) {
    const input = subtitleAlignmentInputSchema.parse(rawInput);
    const totalWeight = input.beats.reduce((sum, beat) => sum + beat.durationRatio, 0);
    let cursorMs = 0;
    const segments = input.beats.map((beat, index) => {
      const isLast = index === input.beats.length - 1;
      const durationMs = Math.max(
        1,
        Math.round((input.audioDurationMs * beat.durationRatio) / totalWeight),
      );
      const endMs = isLast
        ? input.audioDurationMs
        : Math.min(input.audioDurationMs, cursorMs + durationMs);
      const segment = { startMs: cursorMs, endMs, text: beat.text };
      cursorMs = endMs;
      return segment;
    });
    const srt = segments
      .map(
        (segment, index) =>
          `${index + 1}\n${formatSrtTime(segment.startMs)} --> ${formatSrtTime(segment.endMs)}\n${segment.text}`,
      )
      .join('\n\n');
    const assHeader = [
      '[Script Info]',
      'ScriptType: v4.00+',
      'PlayResX: 1080',
      'PlayResY: 1920',
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Text',
    ].join('\n');
    const assEvents = segments
      .map(
        (segment) =>
          `Dialogue: 0,${formatAssTime(segment.startMs)},${formatAssTime(segment.endMs)},Default,${segment.text}`,
      )
      .join('\n');

    return subtitleAlignmentOutputSchema.parse({
      data: { segments, srt, ass: `${assHeader}\n${assEvents}` },
      metadata: metadata('fake-subtitle-alignment-v1'),
    });
  }

  async generateTitles(rawInput: Parameters<AiProviderBundle['generateTitles']>[0]) {
    const input = platformTitlesInputSchema.parse(rawInput);
    return platformTitlesOutputSchema.parse({
      data: {
        titles: input.platforms.map((platform) => ({ platform, title: titleByPlatform[platform] })),
      },
      metadata: metadata('fake-title-v1'),
    });
  }

  async generateCoverBackground(
    rawInput: Parameters<AiProviderBundle['generateCoverBackground']>[0],
  ) {
    const input = coverBackgroundInputSchema.parse(rawInput);
    const keyframe = input.context.sourceEvidence.find(({ kind }) => kind === 'FRAME');
    if (keyframe === undefined) {
      throw new Error('Fake cover background requires source FRAME evidence');
    }

    return coverBackgroundOutputSchema.parse({
      data: { kind: 'SOURCE_KEYFRAME', sourceEvidenceId: keyframe.id },
      metadata: metadata('fake-cover-background-v1'),
    });
  }
}

export const createDeterministicFakeAiProvider = (): AiProviderBundle =>
  new DeterministicFakeAiProvider();
