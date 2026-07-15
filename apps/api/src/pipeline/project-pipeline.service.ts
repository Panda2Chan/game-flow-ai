import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { GameFlowRepository, JsonValue } from '@gameflow/db';

import { PipelineService } from './pipeline.service';

export type ProjectPipelineRepositoryPort = Pick<
  GameFlowRepository,
  'getProject' | 'getProjectUploadByRole'
>;

export const PROJECT_PIPELINE_REPOSITORY = Symbol('PROJECT_PIPELINE_REPOSITORY');

@Injectable()
export class ProjectPipelineService {
  constructor(
    @Inject(PROJECT_PIPELINE_REPOSITORY)
    private readonly projects: ProjectPipelineRepositoryPort,
    @Inject(PipelineService)
    private readonly pipeline: PipelineService,
  ) {}

  async start(projectId: string, idempotencyKey: string | undefined) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException({
        code: 'IDEMPOTENCY_KEY_REQUIRED',
        message: '启动流水线必须提供 Idempotency-Key。',
      });
    }
    const project = await this.projects.getProject(projectId);
    if (project === null) {
      throw new NotFoundException({ code: 'PROJECT_NOT_FOUND' });
    }
    const source = await this.projects.getProjectUploadByRole(projectId, 'SOURCE_VIDEO');
    if (source?.status !== 'COMPLETED' || source.asset === null) {
      throw new ConflictException({
        code: 'SOURCE_ASSET_NOT_READY',
        message: '源视频完成上传后才能启动流水线。',
      });
    }
    const reference = await this.projects.getProjectUploadByRole(projectId, 'REFERENCE_VIDEO');
    if (
      reference !== null &&
      reference.status === 'COMPLETED' &&
      (reference.rights === null || reference.rights.withdrawnAt !== null)
    ) {
      throw new ConflictException({
        code: 'REFERENCE_RIGHTS_NOT_ACTIVE',
        message: '借鉴视频必须确认有效权利依据后才能启动分析。',
      });
    }
    const configSnapshot: JsonValue = {
      project: project.config,
      referenceGuidance: reference?.asset
        ? {
            assetId: reference.asset.id,
            rightsBasis: reference.rights?.basis ?? null,
            rightsTermsVersion: reference.rights?.termsVersion ?? null,
          }
        : null,
    };
    return this.pipeline.start({
      configSnapshot,
      idempotencyKey: idempotencyKey.trim(),
      pipelineVersion: 'v1',
      projectId,
      sourceAsset: {
        bucket: source.bucket,
        checksum: source.asset.checksumSha256,
        contentType: source.asset.contentType,
        id: source.asset.id,
        objectKey: source.asset.objectKey,
        originalName: source.originalName,
      },
    });
  }
}
