import {
  normalizeTimestampMs,
  planClipWindow,
  planPeriodicFrameTimestamps,
  planReferenceSamples,
} from '../src';

describe('media timecode planning', () => {
  it('normalizes fractional and out-of-range timestamps to source milliseconds', () => {
    expect(normalizeTimestampMs(-10, 1_000)).toBe(0);
    expect(normalizeTimestampMs(333.6, 1_000)).toBe(334);
    expect(normalizeTimestampMs(5_000, 1_000)).toBe(999);
  });

  it('keeps periodic frame plans deterministic and within budget', () => {
    expect(
      planPeriodicFrameTimestamps({
        durationMs: 200,
        intervalMs: 1_000,
        maxFrames: 5,
      }),
    ).toEqual([0]);
    expect(
      planPeriodicFrameTimestamps({
        durationMs: 1_200,
        intervalMs: 500,
        maxFrames: 5,
      }),
    ).toEqual([0, 500, 1_000]);

    const bounded = planPeriodicFrameTimestamps({
      durationMs: 10_000,
      intervalMs: 100,
      maxFrames: 3,
    });
    expect(bounded).toHaveLength(3);
    expect(bounded[0]).toBe(0);
    expect(bounded[2]).toBe(9_900);
  });

  it('moves or shortens clip windows without leaving source bounds', () => {
    expect(
      planClipWindow({ centerMs: 50, sourceDurationMs: 1_000, targetDurationMs: 300 }),
    ).toEqual({ endMs: 300, startMs: 0 });
    expect(
      planClipWindow({ centerMs: 950, sourceDurationMs: 1_000, targetDurationMs: 300 }),
    ).toEqual({ endMs: 1_000, startMs: 700 });
    expect(
      planClipWindow({ centerMs: 100, sourceDurationMs: 200, targetDurationMs: 1_000 }),
    ).toEqual({ endMs: 200, startMs: 0 });
  });

  it('always samples the reference opening, scene points, and uniform coverage within budget', () => {
    const samples = planReferenceSamples({
      durationMs: 10_000,
      maxFrames: 5,
      sceneTimestampsMs: [7_300, 1_200, 1_200, 20_000],
    });

    expect(samples).toHaveLength(5);
    expect(samples[0]).toEqual({ reason: 'OPENING', timestampMs: 0 });
    expect(samples).toEqual(
      expect.arrayContaining([
        { reason: 'SCENE', timestampMs: 1_200 },
        { reason: 'SCENE', timestampMs: 7_300 },
      ]),
    );
    expect(samples.some((sample) => sample.reason === 'UNIFORM')).toBe(true);
    expect(samples.every((sample) => sample.timestampMs < 10_000)).toBe(true);
  });
});
