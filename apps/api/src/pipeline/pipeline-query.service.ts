import { NotFoundException } from '@nestjs/common';
import type { GameFlowRepository, JsonValue } from '@gameflow/db';
import type { StoragePort } from '@gameflow/storage';

type PipelineQueryRepository = Pick<GameFlowRepository, 'getPipelineRunDetail'>;

const object = (value: JsonValue | undefined): Record<string, JsonValue> | null =>
  value !== null && value !== undefined && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, JsonValue>)
    : null;

export class PipelineQueryService {
  constructor(
    private readonly repository: PipelineQueryRepository,
    private readonly storage: Pick<StoragePort, 'signDownload'>,
    private readonly signedUrlTtlSeconds: number,
  ) {}

  async get(projectId: string, pipelineRunId: string) {
    const detail = await this.repository.getPipelineRunDetail(pipelineRunId);
    if (detail === null || detail.run.projectId !== projectId) {
      throw new NotFoundException({ code: 'PIPELINE_RUN_NOT_FOUND' });
    }
    const render = detail.stages.find(
      (stage) => stage.stageKey === 'render-promotion-video' && stage.status === 'SUCCEEDED',
    );
    const renderResult = object(render?.result ?? undefined);
    const output = object(renderResult?.output);
    const cover = object(renderResult?.cover);
    const quality = object(renderResult?.quality);
    let signedOutput: Record<string, JsonValue> | null = null;
    let signedCover: Record<string, JsonValue> | null = null;
    if (
      renderResult?.downloadEligible === true &&
      quality?.passed === true &&
      typeof output?.bucket === 'string' &&
      typeof output.objectKey === 'string'
    ) {
      const signed = await this.storage.signDownload({
        bucket: output.bucket,
        key: output.objectKey,
        expiresInSeconds: this.signedUrlTtlSeconds,
      });
      signedOutput = {
        ...output,
        downloadUrl: signed.url,
        expiresAt: signed.expiresAt,
      };
      if (typeof cover?.bucket === 'string' && typeof cover.objectKey === 'string') {
        const signedCoverRequest = await this.storage.signDownload({
          bucket: cover.bucket,
          key: cover.objectKey,
          expiresInSeconds: this.signedUrlTtlSeconds,
        });
        signedCover = {
          ...cover,
          downloadUrl: signedCoverRequest.url,
          expiresAt: signedCoverRequest.expiresAt,
        };
      }
    }
    const contentStage = detail.stages.find(
      (stage) => stage.stageKey === 'generate-promotion-content' && stage.status === 'SUCCEEDED',
    );
    const contentResult = object(contentStage?.result ?? undefined);

    return {
      run: detail.run,
      stages: detail.stages.map((stage) => ({
        completedAt: stage.completedAt,
        error: stage.error,
        id: stage.id,
        stageKey: stage.stageKey,
        status: stage.status,
      })),
      content: contentResult?.content ?? null,
      composition: renderResult?.composition ?? null,
      cover: signedCover,
      output: signedOutput,
      quality: renderResult?.quality ?? null,
      subtitles: renderResult?.subtitles ?? null,
    };
  }
}
