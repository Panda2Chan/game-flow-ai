export interface PlannedStage {
  key: string;
  dependsOn: string[];
}

export interface PipelinePlanOptions {
  referenceGuidanceEnabled: boolean;
}

export interface ReferenceFailureRecovery {
  canContinueCurrentRun: false;
  actions: ['RETRY_REFERENCE', 'REPLACE_REFERENCE', 'START_STANDARD_RUN'];
}

export class PipelinePlanner {
  planInitial(options: PipelinePlanOptions): PlannedStage[] {
    const sourceStages: PlannedStage[] = [
      { key: 'probe-source', dependsOn: [] },
      { key: 'preprocess-source', dependsOn: ['probe-source'] },
      { key: 'transcribe-source', dependsOn: ['preprocess-source'] },
      { key: 'sample-source-frames', dependsOn: ['preprocess-source'] },
      {
        key: 'analyze-highlights',
        dependsOn: ['transcribe-source', 'sample-source-frames'],
      },
    ];

    if (!options.referenceGuidanceEnabled) {
      return sourceStages;
    }

    return [
      ...sourceStages,
      { key: 'verify-reference-rights', dependsOn: [] },
      { key: 'probe-reference', dependsOn: ['verify-reference-rights'] },
      { key: 'preprocess-reference', dependsOn: ['probe-reference'] },
      { key: 'transcribe-reference', dependsOn: ['preprocess-reference'] },
      { key: 'sample-reference-frames', dependsOn: ['preprocess-reference'] },
      { key: 'analyze-reference-rhythm', dependsOn: ['preprocess-reference'] },
      {
        key: 'extract-reference-style-profile',
        dependsOn: ['transcribe-reference', 'sample-reference-frames', 'analyze-reference-rhythm'],
      },
    ];
  }

  planAfterAnalysis(options: PipelinePlanOptions): PlannedStage[] {
    if (options.referenceGuidanceEnabled) {
      return [
        {
          key: 'build-reference-guided-plan',
          dependsOn: ['analyze-highlights', 'extract-reference-style-profile'],
        },
      ];
    }

    return [{ key: 'plan-variants', dependsOn: ['analyze-highlights'] }];
  }

  recoverReferenceFailure(): ReferenceFailureRecovery {
    return {
      canContinueCurrentRun: false,
      actions: ['RETRY_REFERENCE', 'REPLACE_REFERENCE', 'START_STANDARD_RUN'],
    };
  }

  planVariantFinalization(variantId: string): PlannedStage[] {
    const scoped = (stage: string) => `${stage}:${variantId}`;

    return [
      { key: scoped('cut-clip'), dependsOn: [scoped('plan-variant')] },
      { key: scoped('generate-script'), dependsOn: [scoped('plan-variant')] },
      {
        key: scoped('originality-check'),
        dependsOn: [scoped('generate-script')],
      },
      {
        key: scoped('synthesize-voice'),
        dependsOn: [scoped('originality-check')],
      },
      {
        key: scoped('align-subtitles'),
        dependsOn: [scoped('synthesize-voice')],
      },
      {
        key: scoped('generate-platform-titles'),
        dependsOn: [scoped('originality-check')],
      },
      {
        key: scoped('render-cover'),
        dependsOn: [scoped('originality-check')],
      },
      {
        key: scoped('compose'),
        dependsOn: [scoped('cut-clip'), scoped('synthesize-voice'), scoped('align-subtitles')],
      },
      { key: scoped('quality-check'), dependsOn: [scoped('compose')] },
      {
        key: scoped('asset-lineage-check'),
        dependsOn: [
          scoped('quality-check'),
          scoped('generate-platform-titles'),
          scoped('render-cover'),
        ],
      },
    ];
  }
}
