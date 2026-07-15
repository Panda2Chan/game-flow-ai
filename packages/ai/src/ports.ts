import type {
  CoverBackgroundInput,
  CoverBackgroundOutput,
  HighlightAnalysisInput,
  HighlightAnalysisOutput,
  PlatformTitlesInput,
  PlatformTitlesOutput,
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
} from './schemas';

export interface TranscriptionProvider {
  transcribe(input: TranscriptionInput): Promise<TranscriptionOutput>;
}

export interface HighlightAnalysisProvider {
  analyzeHighlights(input: HighlightAnalysisInput): Promise<HighlightAnalysisOutput>;
}

export interface ReferenceStyleAnalysisProvider {
  analyzeReferenceStyle(input: ReferenceStyleAnalysisInput): Promise<ReferenceStyleAnalysisOutput>;
}

export interface ScriptProvider {
  generateScript(input: ScriptGenerationInput): Promise<ScriptOutput>;
}

export interface SpeechProvider {
  synthesizeSpeech(input: SpeechInput): Promise<SpeechOutput>;
}

export interface SubtitleAlignmentProvider {
  alignSubtitles(input: SubtitleAlignmentInput): Promise<SubtitleAlignmentOutput>;
}

export interface TitleProvider {
  generateTitles(input: PlatformTitlesInput): Promise<PlatformTitlesOutput>;
}

export interface CoverBackgroundProvider {
  generateCoverBackground(input: CoverBackgroundInput): Promise<CoverBackgroundOutput>;
}

export interface AiProviderBundle
  extends
    TranscriptionProvider,
    HighlightAnalysisProvider,
    ReferenceStyleAnalysisProvider,
    ScriptProvider,
    SpeechProvider,
    SubtitleAlignmentProvider,
    TitleProvider,
    CoverBackgroundProvider {}
