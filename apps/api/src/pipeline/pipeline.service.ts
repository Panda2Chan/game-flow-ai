import type {
  GameFlowRepository,
  JsonValue,
  PipelineRunRecord,
  StageWithDispatchRecord,
} from '@gameflow/db';

import { computeStageInputHash } from './stage-input-hash';

export type PipelineRepositoryPort = Pick<
  GameFlowRepository,
  'createPipelineRun' | 'createStageWithDispatch'
>;

export interface StartPipelineInput {
  configSnapshot: JsonValue;
  idempotencyKey: string;
  pipelineVersion: string;
  projectId: string;
  sourceAsset: {
    checksum: string;
    id: string;
  };
}

export interface StartedPipeline {
  initialStage: StageWithDispatchRecord;
  run: PipelineRunRecord;
}

export class PipelineService {
  constructor(private readonly repository: PipelineRepositoryPort) {}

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
