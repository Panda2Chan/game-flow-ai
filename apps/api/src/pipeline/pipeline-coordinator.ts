import type { GameFlowRepository, JsonValue, PipelineRunRecord } from '@gameflow/db';

import { computeStageInputHash } from './stage-input-hash';

export type PipelineCoordinatorRepository = Pick<
  GameFlowRepository,
  'createStageWithDispatch' | 'listSucceededStagesForCoordination' | 'updatePipelineRunStatus'
>;

const coordinatedStageKeys = [
  'probe-and-validate',
  'generate-promotion-content',
  'render-promotion-video',
] as const;

const record = (value: JsonValue | undefined, label: string): Record<string, JsonValue> => {
  if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value as Record<string, JsonValue>;
};

const optionalRecord = (value: JsonValue | undefined): Record<string, JsonValue> | null =>
  value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, JsonValue>)
    : null;

const checksumFrom = (value: Record<string, JsonValue>): string => {
  const checksum = value.checksumSha256;
  if (typeof checksum !== 'string' || !/^[a-f0-9]{64}$/.test(checksum)) {
    throw new Error('Coordinated stage result is missing checksumSha256');
  }
  return checksum;
};

const isCompletePromotionRender = (value: Record<string, JsonValue>): boolean => {
  const output = optionalRecord(value.output);
  const cover = optionalRecord(value.cover);
  const quality = optionalRecord(value.quality);
  const composition = optionalRecord(value.composition);
  return (
    value.downloadEligible === true &&
    typeof output?.objectKey === 'string' &&
    typeof cover?.objectKey === 'string' &&
    quality?.passed === true &&
    composition?.voiceMixed === true &&
    composition.subtitleBurnedIn === true &&
    composition.hookVisible === true &&
    composition.ctaVisible === true &&
    composition.coverGenerated === true
  );
};

export class PipelineCoordinator {
  constructor(private readonly repository: PipelineCoordinatorRepository) {}

  async runOnce(): Promise<{ coordinated: number }> {
    const stages = await this.repository.listSucceededStagesForCoordination(
      coordinatedStageKeys,
      100,
    );
    let coordinated = 0;

    for (const stage of stages) {
      if (stage.stageKey === 'probe-and-validate') {
        const probe = record(stage.result ?? undefined, 'Probe result');
        const config = record(stage.configSnapshot, 'Run config snapshot');
        const projectConfig = record(config.project, 'Project config');
        const promotionBrief = record(projectConfig.promotionBrief, 'Promotion brief');
        const payload: JsonValue = { probe, projectConfig, promotionBrief };
        await this.repository.createStageWithDispatch({
          eventType: 'STAGE_QUEUED',
          payload,
          queueName: 'ai',
          stage: {
            attempt: 1,
            inputHash: computeStageInputHash({
              assetChecksums: [checksumFrom(probe)],
              runParameters: payload,
              stageVersion: 'generate-promotion-content@2',
            }),
            pipelineRunId: stage.pipelineRunId,
            scopeId: stage.pipelineRunId,
            scopeType: 'RUN',
            stageKey: 'generate-promotion-content',
            stageVersion: '2',
          },
        });
        await this.setRunStatus(stage.pipelineRunId, 'RUNNING');
        coordinated += 1;
      }

      if (stage.stageKey === 'generate-promotion-content') {
        const payload = record(stage.result ?? undefined, 'Promotion content result');
        const probe = record(payload.probe, 'Promotion content probe');
        await this.repository.createStageWithDispatch({
          eventType: 'STAGE_QUEUED',
          payload,
          queueName: 'media',
          stage: {
            attempt: 1,
            inputHash: computeStageInputHash({
              assetChecksums: [checksumFrom(probe)],
              runParameters: payload,
              stageVersion: 'render-promotion-video@2',
            }),
            pipelineRunId: stage.pipelineRunId,
            scopeId: stage.pipelineRunId,
            scopeType: 'RUN',
            stageKey: 'render-promotion-video',
            stageVersion: '2',
          },
        });
        coordinated += 1;
      }

      if (stage.stageKey === 'render-promotion-video') {
        const result = record(stage.result ?? undefined, 'Render promotion result');
        await this.setRunStatus(
          stage.pipelineRunId,
          isCompletePromotionRender(result) ? 'SUCCEEDED' : 'FAILED',
        );
        coordinated += 1;
      }
    }

    return { coordinated };
  }

  private async setRunStatus(
    pipelineRunId: string,
    status: PipelineRunRecord['status'],
  ): Promise<void> {
    await this.repository.updatePipelineRunStatus({
      occurredAt: new Date(),
      pipelineRunId,
      status,
    });
  }
}
