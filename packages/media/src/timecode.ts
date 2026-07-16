export interface ClipWindow {
  readonly endMs: number;
  readonly startMs: number;
}

export interface ReferenceSample {
  readonly reason: 'OPENING' | 'SCENE' | 'UNIFORM';
  readonly timestampMs: number;
}

function assertPositiveInteger(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive integer.`);
  }
}

function selectEvenly<T>(values: readonly T[], limit: number): T[] {
  if (values.length <= limit) return [...values];
  if (limit === 1) return [values[0] as T];

  return Array.from({ length: limit }, (_, index) => {
    const sourceIndex = Math.round((index * (values.length - 1)) / (limit - 1));
    return values[sourceIndex] as T;
  });
}

export function normalizeTimestampMs(timestampMs: number, durationMs: number): number {
  assertPositiveInteger(durationMs, 'durationMs');
  if (!Number.isFinite(timestampMs)) {
    throw new RangeError('timestampMs must be finite.');
  }
  return Math.min(durationMs - 1, Math.max(0, Math.round(timestampMs)));
}

export function planPeriodicFrameTimestamps(input: {
  readonly durationMs: number;
  readonly intervalMs: number;
  readonly maxFrames: number;
}): number[] {
  assertPositiveInteger(input.durationMs, 'durationMs');
  assertPositiveInteger(input.intervalMs, 'intervalMs');
  assertPositiveInteger(input.maxFrames, 'maxFrames');

  const timestamps: number[] = [];
  for (let timestampMs = 0; timestampMs < input.durationMs; timestampMs += input.intervalMs) {
    timestamps.push(timestampMs);
  }
  return selectEvenly(timestamps, input.maxFrames);
}

export function planClipWindow(input: {
  readonly centerMs: number;
  readonly sourceDurationMs: number;
  readonly targetDurationMs: number;
}): ClipWindow {
  assertPositiveInteger(input.sourceDurationMs, 'sourceDurationMs');
  assertPositiveInteger(input.targetDurationMs, 'targetDurationMs');

  const durationMs = Math.min(input.sourceDurationMs, input.targetDurationMs);
  const centerMs = normalizeTimestampMs(input.centerMs, input.sourceDurationMs);
  const proposedStartMs = Math.round(centerMs - durationMs / 2);
  const startMs = Math.min(input.sourceDurationMs - durationMs, Math.max(0, proposedStartMs));
  return { endMs: startMs + durationMs, startMs };
}

export function planReferenceSamples(input: {
  readonly durationMs: number;
  readonly maxFrames: number;
  readonly sceneTimestampsMs: readonly number[];
}): ReferenceSample[] {
  assertPositiveInteger(input.durationMs, 'durationMs');
  assertPositiveInteger(input.maxFrames, 'maxFrames');

  const uniqueScenes = [
    ...new Set(
      input.sceneTimestampsMs
        .filter(
          (timestampMs) =>
            Number.isFinite(timestampMs) && timestampMs > 0 && timestampMs < input.durationMs,
        )
        .map((timestampMs) => Math.round(timestampMs)),
    ),
  ].sort((left, right) => left - right);
  const sceneBudget = Math.max(0, input.maxFrames - 1);
  const selectedScenes = selectEvenly(uniqueScenes, sceneBudget);
  const samples: ReferenceSample[] = [
    { reason: 'OPENING', timestampMs: 0 },
    ...selectedScenes.map((timestampMs): ReferenceSample => ({ reason: 'SCENE', timestampMs })),
  ];
  const occupied = new Set(samples.map((sample) => sample.timestampMs));

  for (
    let index = 1;
    samples.length < input.maxFrames && index <= input.maxFrames * 4;
    index += 1
  ) {
    const timestampMs = Math.round(((input.durationMs - 1) * index) / (input.maxFrames * 4 + 1));
    if (!occupied.has(timestampMs)) {
      occupied.add(timestampMs);
      samples.push({ reason: 'UNIFORM', timestampMs });
    }
  }

  return samples.sort((left, right) => left.timestampMs - right.timestampMs);
}
