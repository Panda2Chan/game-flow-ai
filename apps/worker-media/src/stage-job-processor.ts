import { stageJobEnvelopeSchema, type StageJobEnvelope } from '@gameflow/contracts';
import type { JsonValue } from '@gameflow/db';
import type { WorkerRunResult, WorkerStageContext } from '@gameflow/worker-runtime';

export type MediaStageHandler = (
  envelope: StageJobEnvelope,
  context: WorkerStageContext,
) => Promise<JsonValue>;

export interface MediaStageRunner {
  run(
    stageRunId: string,
    handler: (context: WorkerStageContext) => Promise<JsonValue>,
  ): Promise<WorkerRunResult>;
}

export interface StageQueueJob {
  readonly data: unknown;
  readonly name: string;
}

export function createStageJobProcessor(input: {
  handlers: Readonly<Record<string, MediaStageHandler>>;
  runner: MediaStageRunner;
}) {
  return async (job: StageQueueJob): Promise<WorkerRunResult> => {
    const envelope = stageJobEnvelopeSchema.parse(job.data);
    if (job.name !== envelope.stageKey) {
      throw new Error('Queue job name does not match the stage key');
    }
    const handler = input.handlers[envelope.stageKey];
    if (handler === undefined) {
      throw new Error(`Unsupported media stage key: ${envelope.stageKey}`);
    }
    return input.runner.run(envelope.stageRunId, (context) => handler(envelope, context));
  };
}
