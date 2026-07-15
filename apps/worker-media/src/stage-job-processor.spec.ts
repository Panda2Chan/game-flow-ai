import type { WorkerStageContext } from '@gameflow/worker-runtime';

import { createStageJobProcessor } from './stage-job-processor';

const envelope = {
  schemaVersion: '1',
  logicalJobId: '11111111-1111-4111-8111-111111111111:1',
  stageRunId: '11111111-1111-4111-8111-111111111111',
  attempt: 1,
  pipelineRunId: '22222222-2222-4222-8222-222222222222',
  stageKey: 'probe-and-validate',
  stageVersion: '1',
  scopeType: 'ASSET',
  scopeId: '33333333-3333-4333-8333-333333333333',
  payload: { assetId: '33333333-3333-4333-8333-333333333333' },
} as const;

describe('createStageJobProcessor', () => {
  it('validates the queue envelope before running the persisted stage lease', async () => {
    const context = { signal: new AbortController().signal } as WorkerStageContext;
    const run = jest.fn(async (_stageRunId, handler) => {
      await handler(context);
      return { status: 'SUCCEEDED' as const };
    });
    const handler = jest.fn(async () => ({ checksum: 'a'.repeat(64) }));
    const process = createStageJobProcessor({
      handlers: { 'probe-and-validate': handler },
      runner: { run },
    });

    await expect(process({ data: envelope, name: 'probe-and-validate' })).resolves.toEqual({
      status: 'SUCCEEDED',
    });
    expect(run).toHaveBeenCalledWith(envelope.stageRunId, expect.any(Function));
    expect(handler).toHaveBeenCalledWith(envelope, context);
  });

  it('rejects malformed and mismatched jobs before claiming a stage', async () => {
    const run = jest.fn();
    const process = createStageJobProcessor({
      handlers: { 'probe-and-validate': jest.fn() },
      runner: { run },
    });

    await expect(
      process({ data: { ...envelope, attempt: 0 }, name: 'probe-and-validate' }),
    ).rejects.toThrow();
    await expect(process({ data: envelope, name: 'compose' })).rejects.toThrow(/stage key/i);
    expect(run).not.toHaveBeenCalled();
  });
});
