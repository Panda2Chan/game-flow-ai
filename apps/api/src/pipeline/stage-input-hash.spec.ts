import { computeStageInputHash } from './stage-input-hash';

const baseInput = {
  assetChecksums: ['b'.repeat(64), 'a'.repeat(64)],
  stageVersion: 'script@1',
  promptVersionId: 'prompt-v1',
  modelId: 'model-a',
  runParameters: { targetSeconds: 30, style: 'ENERGETIC' },
  reference: {
    assetChecksum: 'c'.repeat(64),
    styleProfileVersionId: 'profile-v1',
    dimensions: ['OPENING', 'PACING'],
  },
  originalityRuleVersion: 'originality@1',
};

describe('computeStageInputHash', () => {
  it('is deterministic across object key and set-like array order', () => {
    const reordered = {
      ...baseInput,
      assetChecksums: [...baseInput.assetChecksums].reverse(),
      runParameters: { style: 'ENERGETIC', targetSeconds: 30 },
      reference: {
        ...baseInput.reference,
        dimensions: [...baseInput.reference.dimensions].reverse(),
      },
    };

    expect(computeStageInputHash(reordered)).toBe(computeStageInputHash(baseInput));
  });

  it.each([
    ['asset checksum', { assetChecksums: ['d'.repeat(64)] }],
    ['stage version', { stageVersion: 'script@2' }],
    ['prompt version', { promptVersionId: 'prompt-v2' }],
    ['model', { modelId: 'model-b' }],
    ['run parameter', { runParameters: { targetSeconds: 45, style: 'ENERGETIC' } }],
    [
      'style profile',
      { reference: { ...baseInput.reference, styleProfileVersionId: 'profile-v2' } },
    ],
    ['originality rules', { originalityRuleVersion: 'originality@2' }],
  ])('changes when %s changes', (_label, change) => {
    expect(computeStageInputHash({ ...baseInput, ...change })).not.toBe(
      computeStageInputHash(baseInput),
    );
  });

  it('returns a lowercase SHA-256 digest', () => {
    expect(computeStageInputHash(baseInput)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('changes when the frozen promotion audience changes', () => {
    const promotionBrief = {
      schemaVersion: '1',
      gameName: '合成大作战',
      gameCategory: 'H5_MINI_GAME',
      conversionObjective: 'OPEN_H5_GAME',
      targetAudience: '喜欢轻量合成玩法的休闲玩家',
      targetPlatforms: ['DOUYIN'],
    };
    const withPromotionBrief = {
      ...baseInput,
      runParameters: { configSnapshot: { project: { promotionBrief } } },
    };
    const withChangedAudience = {
      ...withPromotionBrief,
      runParameters: {
        configSnapshot: {
          project: {
            promotionBrief: { ...promotionBrief, targetAudience: '喜欢策略挑战的核心玩家' },
          },
        },
      },
    };

    expect(computeStageInputHash(withChangedAudience)).not.toBe(
      computeStageInputHash(withPromotionBrief),
    );
  });
});
