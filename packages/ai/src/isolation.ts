import {
  generationContextSchema,
  referenceStyleProfileSchema,
  type GenerationContext,
  type ReferenceGuidanceDimension,
  type ReferenceStyleProfile,
  type SourceEvidence,
} from './schemas';

export interface ReferenceArtifacts {
  readonly rawFrames?: readonly string[];
  readonly audioObjectKey?: string;
  readonly fullTranscript?: string;
  readonly ocrText?: string;
}

export interface ReferenceGuidedIsolationInput {
  readonly sourceEvidence: readonly SourceEvidence[];
  readonly userIntent: string;
  readonly profileVersionId: string;
  readonly selectedDimensions: readonly ReferenceGuidanceDimension[];
  readonly styleProfile: ReferenceStyleProfile;
  readonly referenceArtifacts?: ReferenceArtifacts;
}

const dimensionField = {
  OPENING: 'opening',
  PACING: 'pacing',
  NARRATION: 'narration',
  SCRIPT_STRUCTURE: 'scriptStructure',
  COPY_STYLE: 'copyStyle',
  VISUAL_STYLE: 'visualStyle',
  AUDIO_MIX: 'audioMix',
} as const;

export function isolateReferenceGuidedGenerationInput(
  input: ReferenceGuidedIsolationInput,
): GenerationContext {
  const profile = referenceStyleProfileSchema.parse(input.styleProfile);
  const selectedDimensions = [...new Set(input.selectedDimensions)];
  const dimensions: Record<string, unknown> = {};

  for (const dimension of selectedDimensions) {
    const field = dimensionField[dimension];
    dimensions[field] = profile[field];
  }

  // 参考原始内容只存在于隔离器入参；返回值由显式 allowlist 重建。
  return generationContextSchema.parse({
    sourceEvidence: input.sourceEvidence,
    userIntent: input.userIntent,
    referenceGuidance: {
      profileVersionId: input.profileVersionId,
      schemaVersion: profile.provenance.schemaVersion,
      profileConfidence: profile.confidence,
      selectedDimensions,
      dimensions,
    },
  });
}
