import type {
  GameFlowRepository,
  JsonValue,
  PipelineRunRecord,
  StageRunRecord,
  StageWithDispatchRecord,
} from '@gameflow/db';

import { computeStageInputHash } from './stage-input-hash';
import { PipelineStateMachine, type StageStatus } from './pipeline-state-machine';

export type PipelineRepositoryPort = Pick<
  GameFlowRepository,
  | 'createPipelineRun'
  | 'createStageWithDispatch'
  | 'getStageRunWithDependencies'
  | 'listVariantStatuses'
  | 'queueStageRunWithDispatch'
  | 'transitionStageRun'
  | 'updatePipelineRunStatus'
>;

export interface TransitionStageInput {
  expectedStatus: StageStatus;
  nextStatus: StageStatus;
  occurredAt: Date;
  stageRunId: string;
}

export type QueueStageOutcome =
  | { blockingStageRunIds: string[]; outcome: 'BLOCKED' | 'WAITING'; stageRunId: string }
  | { outcome: 'QUEUED'; queued: StageWithDispatchRecord; stageRunId: string };

const skippedDependenciesAcceptedByStage: Readonly<Record<string, ReadonlySet<string>>> = {
  'analyze-highlights': new Set(['transcribe-source']),
  'extract-reference-style-profile': new Set(['analyze-reference-rhythm', 'transcribe-reference']),
};

const mediaStageKeys = new Set([
  'asset-lineage-check',
  'compose',
  'cut-clip',
  'preprocess-reference',
  'preprocess-source',
  'probe-reference',
  'probe-source',
  'quality-check',
  'render-cover',
  'sample-reference-frames',
  'sample-source-frames',
]);

function baseStageKey(stageKey: string): string {
  return stageKey.split(':', 1)[0]!;
}

function queueNameFor(stageKey: string): 'ai' | 'media' {
  return mediaStageKeys.has(baseStageKey(stageKey)) ? 'media' : 'ai';
}

export interface StartPipelineInput {
  configSnapshot: JsonValue;
  idempotencyKey: string;
  pipelineVersion: string;
  projectId: string;
  sourceAsset: {
    bucket: string;
    checksum: string;
    contentType: string;
    id: string;
    objectKey: string;
    originalName: string;
  };
}

export interface StartedPipeline {
  initialStage: StageWithDispatchRecord;
  run: PipelineRunRecord;
}

export class PipelineService {
  private readonly stateMachine = new PipelineStateMachine();

  constructor(private readonly repository: PipelineRepositoryPort) {}

  async refreshRunStatus(
    pipelineRunId: string,
    occurredAt = new Date(),
  ): Promise<PipelineRunRecord> {
    const variants = await this.repository.listVariantStatuses(pipelineRunId);
    const status = this.stateMachine.aggregateRun(variants);
    return this.repository.updatePipelineRunStatus({ occurredAt, pipelineRunId, status });
  }

  async transitionStage(input: TransitionStageInput): Promise<StageRunRecord> {
    const state = await this.repository.getStageRunWithDependencies(input.stageRunId);
    if (state === null) {
      throw new Error(`Stage run does not exist: ${input.stageRunId}`);
    }
    if (state.stage.status !== input.expectedStatus) {
      throw new Error(
        `Stage status changed before transition: expected ${input.expectedStatus}, received ${state.stage.status}`,
      );
    }
    this.stateMachine.transitionStage(state.stage.status, input.nextStatus);

    return this.repository.transitionStageRun({
      eventType: `STAGE_${input.nextStatus}`,
      expectedStatus: input.expectedStatus,
      nextStatus: input.nextStatus,
      occurredAt: input.occurredAt,
      stageRunId: input.stageRunId,
    });
  }

  async queueStageWhenReady(stageRunId: string): Promise<QueueStageOutcome> {
    const state = await this.repository.getStageRunWithDependencies(stageRunId);
    if (state === null) {
      throw new Error(`Stage run does not exist: ${stageRunId}`);
    }
    if (state.stage.status !== 'PENDING') {
      throw new Error(`Only a pending stage can be queued: ${state.stage.status}`);
    }

    const acceptedSkippedDependencies =
      skippedDependenciesAcceptedByStage[baseStageKey(state.stage.stageKey)] ?? new Set<string>();
    const blockingStageRunIds = state.dependencies
      .filter(
        (dependency) =>
          dependency.status === 'FAILED' ||
          dependency.status === 'CANCELLED' ||
          (dependency.status === 'SKIPPED' &&
            !acceptedSkippedDependencies.has(baseStageKey(dependency.stageKey))),
      )
      .map((dependency) => dependency.id);
    if (blockingStageRunIds.length > 0) {
      return { blockingStageRunIds, outcome: 'BLOCKED', stageRunId };
    }

    const waitingStageRunIds = state.dependencies
      .filter((dependency) => dependency.status !== 'SUCCEEDED' && dependency.status !== 'SKIPPED')
      .map((dependency) => dependency.id);
    if (waitingStageRunIds.length > 0) {
      return { blockingStageRunIds: waitingStageRunIds, outcome: 'WAITING', stageRunId };
    }

    const queued = await this.repository.queueStageRunWithDispatch({
      eventType: 'STAGE_QUEUED',
      payload: {
        pipelineRunId: state.stage.pipelineRunId,
        scopeId: state.stage.scopeId,
        stageKey: state.stage.stageKey,
        stageRunId: state.stage.id,
      },
      queueName: queueNameFor(state.stage.stageKey),
      stageRunId,
    });
    return { outcome: 'QUEUED', queued, stageRunId };
  }

  async start(input: StartPipelineInput): Promise<StartedPipeline> {
    const run = await this.repository.createPipelineRun({
      configSnapshot: input.configSnapshot,
      idempotencyKey: input.idempotencyKey,
      pipelineVersion: input.pipelineVersion,
      projectId: input.projectId,
    });
    const inputHash = computeStageInputHash({
      assetChecksums: [input.sourceAsset.checksum],
      runParameters: { configSnapshot: input.configSnapshot },
      stageVersion: 'probe-and-validate@1',
    });
    const initialStage = await this.repository.createStageWithDispatch({
      eventType: 'STAGE_QUEUED',
      payload: {
        assetId: input.sourceAsset.id,
        inputHash,
        pipelineRunId: run.id,
        source: {
          bucket: input.sourceAsset.bucket,
          checksumSha256: input.sourceAsset.checksum,
          contentType: input.sourceAsset.contentType,
          objectKey: input.sourceAsset.objectKey,
          originalName: input.sourceAsset.originalName,
        },
        stageKey: 'probe-and-validate',
      },
      queueName: 'media',
      stage: {
        attempt: 1,
        inputHash,
        pipelineRunId: run.id,
        scopeId: input.sourceAsset.id,
        scopeType: 'ASSET',
        stageKey: 'probe-and-validate',
        stageVersion: '1',
      },
    });

    return { initialStage, run };
  }
}
