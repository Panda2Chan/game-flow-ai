import {
  assetRoleSchema,
  createProjectInputSchema,
  exportStatusSchema,
  highlightSchema,
  pipelineErrorSchema,
  pipelineRunStatusSchema,
  stageRunStatusSchema,
  uploadSessionStatusSchema,
  variantStatusSchema,
} from '../src';

describe('public contracts', () => {
  it('accepts a bounded project configuration', () => {
    const result = createProjectInputSchema.parse({
      name: '夏季赛高光',
      targetDurationsSeconds: [15, 30],
      scriptStyle: 'ENERGETIC',
      maxVariants: 4,
    });

    expect(result.name).toBe('夏季赛高光');
    expect(result.targetDurationsSeconds).toEqual([15, 30]);
  });

  it('rejects unsupported durations and excessive variants', () => {
    expect(() =>
      createProjectInputSchema.parse({
        name: '越界项目',
        targetDurationsSeconds: [10],
        scriptStyle: 'ENERGETIC',
        maxVariants: 9,
      }),
    ).toThrow();
  });

  it('keeps source and reference assets as explicit roles', () => {
    expect(assetRoleSchema.parse('SOURCE_VIDEO')).toBe('SOURCE_VIDEO');
    expect(assetRoleSchema.parse('REFERENCE_VIDEO')).toBe('REFERENCE_VIDEO');
    expect(() => assetRoleSchema.parse('VIDEO')).toThrow();
  });

  it('locks public lifecycle vocabularies', () => {
    expect(uploadSessionStatusSchema.parse('COMPLETED')).toBe('COMPLETED');
    expect(pipelineRunStatusSchema.parse('PARTIALLY_SUCCEEDED')).toBe('PARTIALLY_SUCCEEDED');
    expect(stageRunStatusSchema.parse('RETRY_WAIT')).toBe('RETRY_WAIT');
    expect(variantStatusSchema.parse('BLOCKED')).toBe('BLOCKED');
    expect(exportStatusSchema.parse('QUALITY_FAILED')).toBe('QUALITY_FAILED');
  });

  it('validates highlight time ranges', () => {
    expect(
      highlightSchema.parse({
        startMs: 1_000,
        endMs: 8_500,
        score: 0.87,
        reason: '团战反转',
        evidenceIds: ['evidence_01'],
      }),
    ).toMatchObject({ startMs: 1_000, endMs: 8_500 });

    expect(() =>
      highlightSchema.parse({
        startMs: 8_500,
        endMs: 1_000,
        score: 1.1,
        reason: '非法范围',
        evidenceIds: [],
      }),
    ).toThrow();
  });

  it('exposes recoverable errors without internal details', () => {
    const error = pipelineErrorSchema.parse({
      code: 'MEDIA_INVALID',
      category: 'INPUT',
      message: '视频无法解码',
      recoverable: true,
      recoveryAction: 'REPLACE_MEDIA',
    });

    expect(error).not.toHaveProperty('stack');
    expect(error.recoveryAction).toBe('REPLACE_MEDIA');
  });
});
