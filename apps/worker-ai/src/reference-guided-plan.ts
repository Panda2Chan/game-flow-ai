import {
  generationContextSchema,
  referenceGuidanceDimensionSchema,
  referenceStyleProfileSchema,
  type GenerationContext,
  type ReferenceGuidanceDimension,
  type ReferenceStyleProfile,
  type SourceEvidence,
} from '@gameflow/ai';

export const REFERENCE_PLAN_DIMENSIONS = [
  'OPENING',
  'PACING',
  'NARRATION',
  'SCRIPT_STRUCTURE',
  'COPY_STYLE',
  'VISUAL_STYLE',
] as const satisfies readonly ReferenceGuidanceDimension[];

type SupportedReferencePlanDimension = (typeof REFERENCE_PLAN_DIMENSIONS)[number];
type ReferenceConstraints = NonNullable<GenerationContext['referenceGuidance']>['dimensions'];

export interface DisabledReferenceDimension {
  dimension: SupportedReferencePlanDimension;
  reason: 'LOW_CONFIDENCE' | 'UNAVAILABLE' | 'INSUFFICIENT_EVIDENCE';
}

interface CommonPlanInput {
  mode: 'STANDARD' | 'REFERENCE_GUIDED';
  runId: string;
  sourceEvidence: SourceEvidence[];
  userIntent: string;
}

export interface StandardPlanInput extends CommonPlanInput {
  mode: 'STANDARD';
}

export interface ReferenceGuidedPlanInput extends CommonPlanInput {
  mode: 'REFERENCE_GUIDED';
  profileVersionId: string;
  styleProfile: ReferenceStyleProfile;
  selectedDimensions: ReferenceGuidanceDimension[];
}

export type BuildReferenceGuidedPlanInput = StandardPlanInput | ReferenceGuidedPlanInput;

const originalityRules = {
  facts: 'SOURCE_EVIDENCE_ONLY',
  wording: 'GENERATE_NEW_TEXT',
  voice: 'CONTROLLED_SYNTHETIC_ONLY',
  assetLineage: 'SOURCE_OR_GENERATED_ONLY',
} as const;

interface BaseReferencePlan {
  runId: string;
  generationContext: GenerationContext;
  constraints: ReferenceConstraints;
  appliedDimensions: ReferenceGuidanceDimension[];
  disabledDimensions: DisabledReferenceDimension[];
  originalityRules: typeof originalityRules;
}

export interface StandardReferencePlan extends BaseReferencePlan {
  mode: 'STANDARD';
  appliedDimensions: [];
  disabledDimensions: [];
}

export interface GuidedReferencePlan extends BaseReferencePlan {
  mode: 'REFERENCE_GUIDED';
  profileVersionId: string;
  appliedDimensions: SupportedReferencePlanDimension[];
}

export type ReferenceGuidedPlan = StandardReferencePlan | GuidedReferencePlan;

export class ReferenceGuidedPlanError extends Error {
  constructor(
    readonly code:
      | 'UNSAFE_REFERENCE_INPUT'
      | 'INVALID_STYLE_PROFILE'
      | 'INVALID_PLAN_INPUT'
      | 'UNSUPPORTED_REFERENCE_DIMENSION'
      | 'REFERENCE_DIMENSION_DISABLED',
    message: string,
    readonly disabledDimensions: DisabledReferenceDimension[] = [],
  ) {
    super(message);
    this.name = 'ReferenceGuidedPlanError';
  }
}

const DIMENSION_FIELDS = {
  OPENING: 'opening',
  PACING: 'pacing',
  NARRATION: 'narration',
  SCRIPT_STRUCTURE: 'scriptStructure',
  COPY_STYLE: 'copyStyle',
  VISUAL_STYLE: 'visualStyle',
} as const satisfies Record<SupportedReferencePlanDimension, keyof ReferenceStyleProfile>;

const MINIMUM_DIMENSION_CONFIDENCE = 0.6;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function assertExactInputKeys(
  value: unknown,
  allowedKeys: ReadonlySet<string>,
): asserts value is Record<string, unknown> {
  if (!isRecord(value)) {
    throw new ReferenceGuidedPlanError('INVALID_PLAN_INPUT', 'Plan input must be an object');
  }

  const extraKeys = Object.keys(value).filter((key) => !allowedKeys.has(key));
  if (extraKeys.length > 0) {
    throw new ReferenceGuidedPlanError(
      'UNSAFE_REFERENCE_INPUT',
      `Reference generation input contains forbidden fields: ${extraKeys.join(', ')}`,
    );
  }
}

const buildBaseContext = (input: CommonPlanInput): GenerationContext => {
  if (
    typeof input.runId !== 'string' ||
    input.runId.trim().length === 0 ||
    input.runId.length > 128
  ) {
    throw new ReferenceGuidedPlanError('INVALID_PLAN_INPUT', 'Run ID is invalid');
  }
  try {
    return generationContextSchema.parse({
      sourceEvidence: input.sourceEvidence,
      userIntent: input.userIntent,
      referenceGuidance: null,
    });
  } catch {
    throw new ReferenceGuidedPlanError(
      'INVALID_PLAN_INPUT',
      'Run ID, source evidence, or user intent is invalid',
    );
  }
};

const disabledReason = (
  profile: ReferenceStyleProfile,
  dimension: SupportedReferencePlanDimension,
): DisabledReferenceDimension['reason'] | null => {
  const field = DIMENSION_FIELDS[dimension];
  const style = profile[field] as ReferenceStyleProfile[typeof field];

  if (style.availability === 'LOW_CONFIDENCE') {
    return 'LOW_CONFIDENCE';
  }
  if (style.availability === 'UNAVAILABLE') {
    return 'UNAVAILABLE';
  }
  if (
    style.evidence.length === 0 ||
    style.evidence.reduce((sum, evidence) => sum + evidence.confidence, 0) / style.evidence.length <
      MINIMUM_DIMENSION_CONFIDENCE
  ) {
    return 'INSUFFICIENT_EVIDENCE';
  }
  return null;
};

const sanitizeDimension = (
  profile: ReferenceStyleProfile,
  dimension: SupportedReferencePlanDimension,
): ReferenceConstraints[keyof ReferenceConstraints] => {
  switch (dimension) {
    case 'OPENING':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        hookType: profile.opening.hookType,
        durationMsRange: [...profile.opening.durationMsRange],
        visualEntry: profile.opening.visualEntry,
        narrationEntry: profile.opening.narrationEntry,
      };
    case 'PACING':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        shotDurationMsRange: [...profile.pacing.shotDurationMsRange],
        cutDensity: profile.pacing.cutDensity,
        informationDensity: profile.pacing.informationDensity,
        wordsPerMinuteRange: [...profile.pacing.wordsPerMinuteRange],
        pauseStyle: profile.pacing.pauseStyle,
      };
    case 'NARRATION':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        tone: profile.narration.tone,
        energy: profile.narration.energy,
        pointOfView: profile.narration.pointOfView,
        sentencePattern: profile.narration.sentencePattern,
        emotionalArc: profile.narration.emotionalArc,
      };
    case 'SCRIPT_STRUCTURE':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        beats: profile.scriptStructure.beats.map((beat) => ({ ...beat })),
      };
    case 'COPY_STYLE':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        titlePattern: profile.copyStyle.titlePattern,
        formality: profile.copyStyle.formality,
        sentenceLength: profile.copyStyle.sentenceLength,
        punctuation: profile.copyStyle.punctuation,
        callToAction: profile.copyStyle.callToAction,
      };
    case 'VISUAL_STYLE':
      return {
        availability: 'AVAILABLE',
        evidence: [],
        layout: profile.visualStyle.layout,
        subtitlePosition: profile.visualStyle.subtitlePosition,
        subtitleDensity: profile.visualStyle.subtitleDensity,
        transitions: [...profile.visualStyle.transitions],
        brightness: profile.visualStyle.brightness,
        contrast: profile.visualStyle.contrast,
      };
  }
};

const sanitizeSelectedDimensions = (
  profile: ReferenceStyleProfile,
  selectedDimensions: SupportedReferencePlanDimension[],
): ReferenceConstraints => {
  const constraints: ReferenceConstraints = {};
  for (const dimension of selectedDimensions) {
    const field = DIMENSION_FIELDS[dimension];
    const sanitized = sanitizeDimension(profile, dimension);
    Object.assign(constraints, { [field]: sanitized });
  }
  return constraints;
};

export const buildReferenceGuidedPlan = (
  rawInput: BuildReferenceGuidedPlanInput,
): ReferenceGuidedPlan => {
  if (
    !isRecord(rawInput) ||
    (rawInput.mode !== 'STANDARD' && rawInput.mode !== 'REFERENCE_GUIDED')
  ) {
    throw new ReferenceGuidedPlanError('INVALID_PLAN_INPUT', 'Creation mode is invalid');
  }

  if (rawInput.mode === 'STANDARD') {
    assertExactInputKeys(rawInput, new Set(['mode', 'runId', 'sourceEvidence', 'userIntent']));
    const generationContext = buildBaseContext(rawInput as unknown as StandardPlanInput);
    return {
      mode: 'STANDARD',
      runId: rawInput.runId as string,
      generationContext,
      constraints: {},
      appliedDimensions: [],
      disabledDimensions: [],
      originalityRules,
    };
  }

  assertExactInputKeys(
    rawInput,
    new Set([
      'mode',
      'runId',
      'sourceEvidence',
      'userIntent',
      'profileVersionId',
      'styleProfile',
      'selectedDimensions',
    ]),
  );

  const input = rawInput as unknown as ReferenceGuidedPlanInput;
  const baseContext = buildBaseContext(input);
  let profile: ReferenceStyleProfile;
  try {
    profile = referenceStyleProfileSchema.parse(input.styleProfile);
  } catch {
    throw new ReferenceGuidedPlanError(
      'INVALID_STYLE_PROFILE',
      'StyleProfile contains invalid or forbidden fields',
    );
  }

  let selectedDimensions: ReferenceGuidanceDimension[];
  try {
    selectedDimensions = referenceGuidanceDimensionSchema
      .array()
      .min(1)
      .max(7)
      .parse(input.selectedDimensions);
  } catch {
    throw new ReferenceGuidedPlanError(
      'INVALID_PLAN_INPUT',
      'At least one valid reference dimension must be selected',
    );
  }
  if (new Set(selectedDimensions).size !== selectedDimensions.length) {
    throw new ReferenceGuidedPlanError('INVALID_PLAN_INPUT', 'Reference dimensions must be unique');
  }

  const unsupported = selectedDimensions.filter(
    (dimension) =>
      !REFERENCE_PLAN_DIMENSIONS.includes(dimension as SupportedReferencePlanDimension),
  );
  if (unsupported.length > 0) {
    throw new ReferenceGuidedPlanError(
      'UNSUPPORTED_REFERENCE_DIMENSION',
      `Reference dimensions are not supported by the script plan: ${unsupported.join(', ')}`,
    );
  }

  const supportedSelection = selectedDimensions as SupportedReferencePlanDimension[];
  const disabledDimensions = REFERENCE_PLAN_DIMENSIONS.flatMap((dimension) => {
    const reason = disabledReason(profile, dimension);
    return reason ? [{ dimension, reason }] : [];
  });
  const selectedDisabled = disabledDimensions.filter(({ dimension }) =>
    supportedSelection.includes(dimension),
  );
  if (selectedDisabled.length > 0) {
    throw new ReferenceGuidedPlanError(
      'REFERENCE_DIMENSION_DISABLED',
      `Selected reference dimensions cannot be enabled: ${selectedDisabled
        .map(({ dimension, reason }) => `${dimension} (${reason})`)
        .join(', ')}`,
      selectedDisabled,
    );
  }

  const constraints = sanitizeSelectedDimensions(profile, supportedSelection);
  let generationContext: GenerationContext;
  try {
    generationContext = generationContextSchema.parse({
      ...baseContext,
      referenceGuidance: {
        profileVersionId: input.profileVersionId,
        schemaVersion: profile.provenance.schemaVersion,
        profileConfidence: profile.confidence,
        selectedDimensions: supportedSelection,
        dimensions: constraints,
      },
    });
  } catch {
    throw new ReferenceGuidedPlanError(
      'INVALID_PLAN_INPUT',
      'Reference plan does not satisfy the generation boundary',
    );
  }

  return {
    mode: 'REFERENCE_GUIDED',
    runId: input.runId,
    profileVersionId: input.profileVersionId,
    generationContext,
    constraints,
    appliedDimensions: supportedSelection,
    disabledDimensions,
    originalityRules,
  };
};
