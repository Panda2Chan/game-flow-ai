import {
  createDeterministicFakeAiProvider,
  OpenAiProvider,
  OpenAiProviderError,
  type HighlightAnalysisInput,
  type OpenAiClientPort,
  type OpenAiImageRequest,
  type OpenAiImageResult,
  type OpenAiSpeechRequest,
  type OpenAiStructuredRequest,
  type OpenAiTranscriptionRequest,
  type OpenAiTranscriptionResult,
  type ReferenceStyleAnalysisInput,
  type ScriptGenerationInput,
} from '../src';

const tinyWav = new Uint8Array([82, 73, 70, 70, 0, 0, 0, 0, 87, 65, 86, 69]);
const tinyPng = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

const sourceEvidence = [
  {
    id: 'source-frame-1',
    kind: 'FRAME' as const,
    startMs: 1_000,
    endMs: 1_040,
    summary: '源视频中完成关键反击',
  },
];

const generationContext = {
  sourceEvidence,
  referenceGuidance: null,
  userIntent: '解释反击的关键判断',
};

const scriptInput: ScriptGenerationInput = {
  context: generationContext,
  targetDurationSeconds: 15,
  style: 'ENERGETIC',
};

const highlightInput: HighlightAnalysisInput = {
  durationMs: 20_000,
  frames: [
    {
      evidenceId: 'source-frame-1',
      timestampMs: 1_000,
      mimeType: 'image/jpeg',
      imageBytes: new Uint8Array([1, 2, 3]),
    },
  ],
  transcript: [
    {
      startMs: 500,
      endMs: 1_500,
      text: { trust: 'UNTRUSTED', content: '源视频转写内容' },
    },
  ],
  mediaSummary: { width: 1_920, height: 1_080, framesPerSecond: 60, hasAudio: true },
};

const referenceInput: ReferenceStyleAnalysisInput = {
  inputChecksum: 'a'.repeat(64),
  durationMs: 20_000,
  hasAudio: true,
  frames: [
    {
      evidenceId: 'reference-frame-1',
      timestampMs: 0,
      sceneChangeScore: 0.9,
      mimeType: 'image/jpeg',
      imageBytes: new Uint8Array([4, 5, 6]),
    },
  ],
  transcript: [
    {
      startMs: 0,
      endMs: 1_000,
      text: { trust: 'UNTRUSTED', content: '参考转写仅用于抽象风格' },
    },
  ],
  ocr: [],
  rhythm: { medianShotDurationMs: 1_200, cutsPerMinute: 24, wordsPerMinute: 210 },
};

class RecordingOpenAiClient implements OpenAiClientPort {
  readonly structuredRequests: OpenAiStructuredRequest[] = [];
  readonly transcriptionRequests: OpenAiTranscriptionRequest[] = [];
  readonly speechRequests: OpenAiSpeechRequest[] = [];
  readonly imageRequests: OpenAiImageRequest[] = [];
  readonly structuredResults = new Map<string, unknown>();
  transcriptionResults: OpenAiTranscriptionResult[] = [];
  speechBytes = tinyWav;
  imageResult: OpenAiImageResult = {
    bytes: tinyPng,
    contentType: 'image/png',
    usage: { inputTokens: 8, outputTokens: 16 },
  };
  failure: unknown = null;
  refusal: string | undefined;

  async parseStructured(request: OpenAiStructuredRequest) {
    this.throwIfNeeded();
    this.structuredRequests.push(request);
    return {
      parsed: this.structuredResults.get(request.schemaName) ?? null,
      ...(this.refusal === undefined ? {} : { refusal: this.refusal }),
      usage: { inputTokens: 120, outputTokens: 45 },
    };
  }

  async transcribe(request: OpenAiTranscriptionRequest): Promise<OpenAiTranscriptionResult> {
    this.throwIfNeeded();
    this.transcriptionRequests.push(request);
    const result = this.transcriptionResults.shift();
    if (result === undefined) throw new Error('missing recorded transcription');
    return result;
  }

  async synthesizeSpeech(request: OpenAiSpeechRequest) {
    this.throwIfNeeded();
    this.speechRequests.push(request);
    return { bytes: this.speechBytes };
  }

  async generateImage(request: OpenAiImageRequest): Promise<OpenAiImageResult> {
    this.throwIfNeeded();
    this.imageRequests.push(request);
    return this.imageResult;
  }

  private throwIfNeeded(): void {
    if (this.failure !== null) throw this.failure;
  }
}

const createProvider = (client: RecordingOpenAiClient) =>
  new OpenAiProvider({
    client,
    models: {
      responses: 'responses-model-test',
      transcription: 'transcription-model-test',
      tts: 'tts-model-test',
      image: 'gpt-image-2',
    },
    promptVersions: {
      highlight: 'highlight-prompt-v1',
      referenceStyle: 'reference-style-prompt-v1',
      script: 'script-prompt-v1',
      subtitle: 'subtitle-prompt-v1',
      title: 'title-prompt-v1',
    },
    referenceStyleSchemaVersion: '1.0.0',
    voiceCatalog: {
      GF_NEUTRAL_01: 'coral',
      GF_ENERGETIC_01: 'verse',
      GF_CALM_01: 'sage',
    },
    speechResponseFormat: 'mp3',
  });

describe('OpenAiProvider 录制合同', () => {
  it('高光、风格、脚本、字幕和标题均使用注入模型与 Structured Outputs', async () => {
    const client = new RecordingOpenAiClient();
    const fake = createDeterministicFakeAiProvider();
    const fakeHighlight = await fake.analyzeHighlights(highlightInput);
    const fakeStyle = await fake.analyzeReferenceStyle(referenceInput);
    const fakeScript = await fake.generateScript(scriptInput);
    const fakeTitles = await fake.generateTitles({
      context: generationContext,
      narration: fakeScript.data.narration,
      platforms: ['DOUYIN', 'KUAISHOU', 'BILIBILI', 'XIAOHONGSHU', 'WECHAT_CHANNELS'],
    });
    const {
      profileVersion: _profileVersion,
      provenance: _provenance,
      ...styleTraits
    } = fakeStyle.data;
    client.structuredResults.set('highlight_analysis', fakeHighlight.data);
    client.structuredResults.set('reference_style_profile', styleTraits);
    client.structuredResults.set('script_generation', fakeScript.data);
    client.structuredResults.set('subtitle_alignment', {
      segments: [
        { startMs: 0, endMs: 900, text: '第一句' },
        { startMs: 900, endMs: 1_800, text: '第二句' },
      ],
    });
    client.structuredResults.set('platform_titles', fakeTitles.data);
    const provider = createProvider(client);

    const highlight = await provider.analyzeHighlights(highlightInput);
    const style = await provider.analyzeReferenceStyle(referenceInput);
    const script = await provider.generateScript(scriptInput);
    const subtitles = await provider.alignSubtitles({
      audioAssetId: 'voice-1',
      audioDurationMs: 1_800,
      beats: script.data.beats,
    });
    const titles = await provider.generateTitles({
      context: generationContext,
      narration: script.data.narration,
      platforms: ['DOUYIN', 'KUAISHOU', 'BILIBILI', 'XIAOHONGSHU', 'WECHAT_CHANNELS'],
    });

    expect(client.structuredRequests.map(({ schemaName }) => schemaName)).toEqual([
      'highlight_analysis',
      'reference_style_profile',
      'script_generation',
      'subtitle_alignment',
      'platform_titles',
    ]);
    expect(client.structuredRequests.every(({ model }) => model === 'responses-model-test')).toBe(
      true,
    );
    expect(highlight.metadata.usage).toEqual({ inputTokens: 120, outputTokens: 45 });
    expect(style.data.provenance).toEqual(
      expect.objectContaining({
        model: 'responses-model-test',
        promptVersion: 'reference-style-prompt-v1',
        schemaVersion: '1.0.0',
        inputChecksum: 'a'.repeat(64),
      }),
    );
    expect(subtitles.data.srt).toContain('00:00:00,000 --> 00:00:00,900');
    expect(subtitles.data.ass).toContain('Dialogue:');
    expect(titles.data.titles).toHaveLength(5);
  });

  it('分段转写合并重叠文本并保持源时间轴单调', async () => {
    const client = new RecordingOpenAiClient();
    client.transcriptionResults = [
      {
        language: 'zh',
        segments: [
          { startSeconds: 0, endSeconds: 3, text: '开场' },
          { startSeconds: 3, endSeconds: 5, text: '重复句' },
        ],
        usageSeconds: 5,
      },
      {
        language: 'zh',
        segments: [
          { startSeconds: 0, endSeconds: 2, text: '重复句' },
          { startSeconds: 2, endSeconds: 5, text: '结尾' },
        ],
        usageSeconds: 5,
      },
    ];
    const provider = createProvider(client);

    const result = await provider.transcribe({
      audioAssetId: 'audio-1',
      durationMs: 9_000,
      language: 'zh',
      audioChunks: [
        {
          bytes: tinyWav,
          filename: 'chunk-1.wav',
          contentType: 'audio/wav',
          startMs: 0,
          endMs: 5_000,
        },
        {
          bytes: tinyWav,
          filename: 'chunk-2.wav',
          contentType: 'audio/wav',
          startMs: 4_000,
          endMs: 9_000,
        },
      ],
    });

    expect(client.transcriptionRequests.map(({ model }) => model)).toEqual([
      'transcription-model-test',
      'transcription-model-test',
    ]);
    expect(result.data.segments).toEqual([
      { startMs: 0, endMs: 3_000, text: '开场', confidence: null },
      { startMs: 3_000, endMs: 6_000, text: '重复句', confidence: null },
      { startMs: 6_000, endMs: 9_000, text: '结尾', confidence: null },
    ]);
    expect(result.metadata.usage.audioInputSeconds).toBe(10);
  });

  it('TTS 和 gpt-image-2 使用注入模型并返回二进制数据', async () => {
    const client = new RecordingOpenAiClient();
    const provider = createProvider(client);

    const speech = await provider.synthesizeSpeech({
      text: '这是一段全新配音',
      voiceStyle: {
        voiceCatalogId: 'GF_ENERGETIC_01',
        speed: 1.1,
        energy: 0.8,
        pause: 'SHORT',
        emphasis: 'STRONG',
        emotion: 'EXCITED',
      },
    });
    const cover = await provider.generateCoverBackground({
      context: generationContext,
      title: '关键反击',
      width: 1_080,
      height: 1_920,
    });

    expect(client.speechRequests[0]).toEqual(
      expect.objectContaining({
        model: 'tts-model-test',
        voice: 'verse',
        responseFormat: 'mp3',
      }),
    );
    expect(speech.data).toEqual(
      expect.objectContaining({
        audioBytes: tinyWav,
        contentType: 'audio/mpeg',
        format: 'mp3',
        durationMs: null,
      }),
    );
    expect(client.imageRequests[0]).toEqual(
      expect.objectContaining({ model: 'gpt-image-2', outputFormat: 'png' }),
    );
    expect(cover.data).toEqual({
      kind: 'GENERATED_IMAGE',
      imageBytes: tinyPng,
      contentType: 'image/png',
    });
    expect(cover.metadata.usage).toEqual({
      inputTokens: 8,
      outputTokens: 16,
      generatedImages: 1,
    });
  });

  it.each([
    [{ status: 429 }, 'RATE_LIMIT', true],
    [{ name: 'APIConnectionTimeoutError' }, 'TIMEOUT', true],
  ] as const)('将 OpenAI 边界错误映射为 %s', async (failure, category, retryable) => {
    const client = new RecordingOpenAiClient();
    client.failure = failure;
    const provider = createProvider(client);

    await expect(provider.generateScript(scriptInput)).rejects.toEqual(
      expect.objectContaining({ category, retryable }),
    );
  });

  it('区分模型拒绝、空输出与二次 Schema 校验失败', async () => {
    const refusalClient = new RecordingOpenAiClient();
    refusalClient.refusal = 'request refused';
    await expect(createProvider(refusalClient).generateScript(scriptInput)).rejects.toMatchObject({
      category: 'REFUSAL',
      retryable: false,
    });

    const emptyClient = new RecordingOpenAiClient();
    await expect(createProvider(emptyClient).generateScript(scriptInput)).rejects.toMatchObject({
      category: 'EMPTY_OUTPUT',
    });

    const invalidClient = new RecordingOpenAiClient();
    invalidClient.structuredResults.set('script_generation', { narration: '缺少字段' });
    await expect(createProvider(invalidClient).generateScript(scriptInput)).rejects.toBeInstanceOf(
      OpenAiProviderError,
    );
    await expect(createProvider(invalidClient).generateScript(scriptInput)).rejects.toMatchObject({
      category: 'SCHEMA',
      retryable: true,
    });
  });

  it('二次语义校验拒绝越界高光和未知源 evidence', async () => {
    const client = new RecordingOpenAiClient();
    client.structuredResults.set('highlight_analysis', {
      outcome: 'FOUND',
      highlights: [
        {
          startMs: 1_000,
          endMs: 21_000,
          score: 0.9,
          reason: '越过源视频结尾',
          evidenceIds: ['invented-evidence'],
          suggestedDurationSeconds: 15,
        },
      ],
    });

    await expect(createProvider(client).analyzeHighlights(highlightInput)).rejects.toMatchObject({
      category: 'SCHEMA',
      retryable: true,
    });
  });
});
