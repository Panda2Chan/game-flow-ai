import { PipelinePlanner } from './pipeline-planner';

describe('PipelinePlanner', () => {
  const planner = new PipelinePlanner();

  it('plans the source branch without reference dependencies', () => {
    const stages = planner.planInitial({ referenceGuidanceEnabled: false });

    expect(stages).toContainEqual({ key: 'probe-source', dependsOn: [] });
    expect(stages).toContainEqual({
      key: 'analyze-highlights',
      dependsOn: ['transcribe-source', 'sample-source-frames'],
    });
    expect(stages.some((stage) => stage.key.includes('reference'))).toBe(false);
  });

  it('plans source and reference branches in parallel', () => {
    const stages = planner.planInitial({ referenceGuidanceEnabled: true });

    expect(stages).toContainEqual({ key: 'probe-source', dependsOn: [] });
    expect(stages).toContainEqual({ key: 'verify-reference-rights', dependsOn: [] });
    expect(stages).toContainEqual({
      key: 'extract-reference-style-profile',
      dependsOn: ['transcribe-reference', 'sample-reference-frames', 'analyze-reference-rhythm'],
    });
  });

  it('joins reference guidance only after highlights and style profile succeed', () => {
    expect(planner.planAfterAnalysis({ referenceGuidanceEnabled: true })).toEqual([
      {
        key: 'build-reference-guided-plan',
        dependsOn: ['analyze-highlights', 'extract-reference-style-profile'],
      },
    ]);
    expect(planner.planAfterAnalysis({ referenceGuidanceEnabled: false })).toEqual([
      { key: 'plan-variants', dependsOn: ['analyze-highlights'] },
    ]);
  });

  it('does not silently downgrade a failed reference run', () => {
    expect(planner.recoverReferenceFailure()).toEqual({
      canContinueCurrentRun: false,
      actions: ['RETRY_REFERENCE', 'REPLACE_REFERENCE', 'START_STANDARD_RUN'],
    });
  });

  it('unlocks composition only after every media dependency succeeds', () => {
    expect(planner.planVariantFinalization('variant-1')).toContainEqual({
      key: 'compose:variant-1',
      dependsOn: ['cut-clip:variant-1', 'synthesize-voice:variant-1', 'align-subtitles:variant-1'],
    });
  });
});
