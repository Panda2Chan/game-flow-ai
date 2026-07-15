import { Queue, type ConnectionOptions } from 'bullmq';
import { stageJobEnvelopeSchema, type StageJobEnvelope } from '@gameflow/contracts';

import type { DispatchQueue, EnqueueDispatchInput } from './reliable-dispatcher';

type BullMqDispatchEnvelope = StageJobEnvelope;

export type BullMqDispatchQueueOptions = {
  connection: ConnectionOptions;
  prefix?: string;
};

// BullMQ 5 禁止自定义 ID 包含冒号，因此持久化逻辑 ID 保留在 job.data 中。
export function toBullMqJobId(logicalJobId: string): string {
  const separatorIndex = logicalJobId.lastIndexOf(':');
  if (separatorIndex <= 0 || separatorIndex === logicalJobId.length - 1) {
    throw new Error('Logical dispatch job id must use stageRunId:attempt format');
  }
  return `${logicalJobId.slice(0, separatorIndex)}-attempt-${logicalJobId.slice(separatorIndex + 1)}`;
}

export class BullMqDispatchQueue implements DispatchQueue {
  private readonly queues = new Map<string, Queue<BullMqDispatchEnvelope>>();

  constructor(private readonly options: BullMqDispatchQueueOptions) {}

  async enqueue(input: EnqueueDispatchInput): Promise<void> {
    const queue = this.getQueue(input.queueName);
    const { queueName: _queueName, ...candidate } = input;
    const envelope = stageJobEnvelopeSchema.parse(candidate);
    await queue.add(envelope.stageKey, envelope, {
      jobId: toBullMqJobId(envelope.logicalJobId),
      removeOnComplete: false,
      removeOnFail: false,
    });
  }

  async close(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    this.queues.clear();
  }

  private getQueue(queueName: string): Queue<BullMqDispatchEnvelope> {
    const existing = this.queues.get(queueName);
    if (existing) {
      return existing;
    }

    const queue = new Queue<BullMqDispatchEnvelope>(queueName, {
      connection: this.options.connection,
      ...(this.options.prefix ? { prefix: this.options.prefix } : {}),
    });
    this.queues.set(queueName, queue);
    return queue;
  }
}
