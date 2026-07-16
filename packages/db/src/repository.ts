import { createHash } from 'node:crypto';

import { Prisma, type PrismaClient } from '@prisma/client';

import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from './errors';
import type {
  AssetRecord,
  ClaimedJobDispatchRecord,
  ClaimPendingDispatchesParams,
  ClaimStageRunParams,
  CompleteUploadParams,
  CompleteUploadControlSessionParams,
  CompleteStageRunParams,
  CoordinatedStageRecord,
  CreateHighlightParams,
  CreateJobDispatchParams,
  CreateOriginalityAssessmentParams,
  CreatePipelineRunParams,
  CreateProjectParams,
  CreateReferenceStyleProfileParams,
  CreateStageRunParams,
  CreateStageRunDependencyParams,
  CreateStageWithDispatchParams,
  CreateUploadSessionParams,
  CreateUploadControlSessionParams,
  CreateVariantParams,
  FailStageRunParams,
  GenerationAuditRecord,
  HighlightRecord,
  HeartbeatStageRunParams,
  JobDispatchRecord,
  JsonValue,
  MarkDispatchFailedParams,
  MarkDispatchSucceededParams,
  OriginalityAssessmentRecord,
  PipelineRunRecord,
  PipelineRunDetailRecord,
  PromptTemplateRecord,
  PromptVersionRecord,
  QueueStageRunWithDispatchParams,
  ProjectCursor,
  ProjectPage,
  ProjectRecord,
  RecordGenerationParams,
  ReferenceStyleProfileRecord,
  ReferenceRightsRecord,
  StageRunRecord,
  StageRunResultRecord,
  StageRunWithDependenciesRecord,
  StageLeaseRecord,
  StageWithDispatchRecord,
  TransitionStageRunParams,
  UpdatePipelineRunStatusParams,
  UploadSessionRecord,
  UploadControlSessionRecord,
  VariantRecord,
  VariantStatus,
} from './types';

export type GameFlowRepository = {
  activatePromptVersion(promptVersionId: string): Promise<PromptVersionRecord>;
  claimPendingDispatches(input: ClaimPendingDispatchesParams): Promise<ClaimedJobDispatchRecord[]>;
  claimStageRun(input: ClaimStageRunParams): Promise<StageLeaseRecord | null>;
  completeStageRun(input: CompleteStageRunParams): Promise<boolean>;
  completeUpload(input: CompleteUploadParams): Promise<AssetRecord>;
  completeUploadControlSession(
    input: CompleteUploadControlSessionParams,
  ): Promise<UploadControlSessionRecord>;
  createHighlight(input: CreateHighlightParams): Promise<HighlightRecord>;
  createJobDispatch(input: CreateJobDispatchParams): Promise<JobDispatchRecord>;
  createOriginalityAssessment(
    input: CreateOriginalityAssessmentParams,
  ): Promise<OriginalityAssessmentRecord>;
  createPipelineRun(input: CreatePipelineRunParams): Promise<PipelineRunRecord>;
  createProject(input: CreateProjectParams): Promise<ProjectRecord>;
  createPromptVersion(templateKey: string, content: string): Promise<PromptVersionRecord>;
  createReferenceStyleProfile(
    input: CreateReferenceStyleProfileParams,
  ): Promise<ReferenceStyleProfileRecord>;
  createStageRun(input: CreateStageRunParams): Promise<StageRunRecord>;
  createStageRunDependency(input: CreateStageRunDependencyParams): Promise<void>;
  createStageWithDispatch(input: CreateStageWithDispatchParams): Promise<StageWithDispatchRecord>;
  createUploadSession(input: CreateUploadSessionParams): Promise<UploadSessionRecord>;
  createUploadControlSession(
    input: CreateUploadControlSessionParams,
  ): Promise<UploadControlSessionRecord>;
  createVariant(input: CreateVariantParams): Promise<VariantRecord>;
  failStageRun(input: FailStageRunParams): Promise<boolean>;
  getActivePromptVersion(templateKey: string): Promise<PromptVersionRecord | null>;
  getGeneration(generationId: string): Promise<GenerationAuditRecord | null>;
  getProject(projectId: string): Promise<ProjectRecord | null>;
  getPipelineRunDetail(pipelineRunId: string): Promise<PipelineRunDetailRecord | null>;
  getProjectReferenceUpload(projectId: string): Promise<UploadControlSessionRecord | null>;
  getProjectUploadByRole(
    projectId: string,
    role: CreateUploadControlSessionParams['role'],
  ): Promise<UploadControlSessionRecord | null>;
  getStageRunWithDependencies(stageRunId: string): Promise<StageRunWithDependenciesRecord | null>;
  getUploadSession(uploadId: string): Promise<UploadControlSessionRecord | null>;
  getVariant(variantId: string): Promise<VariantRecord | null>;
  heartbeatStageRun(input: HeartbeatStageRunParams): Promise<boolean>;
  isStageCancellationRequested(stageRunId: string): Promise<boolean>;
  listVariantStatuses(pipelineRunId: string): Promise<VariantStatus[]>;
  listProjects(input: { cursor?: ProjectCursor; limit: number }): Promise<ProjectPage>;
  listSucceededStagesForCoordination(
    stageKeys: readonly string[],
    limit: number,
  ): Promise<CoordinatedStageRecord[]>;
  markDispatchFailed(input: MarkDispatchFailedParams): Promise<JobDispatchRecord>;
  markDispatchSucceeded(input: MarkDispatchSucceededParams): Promise<JobDispatchRecord>;
  queueStageRunWithDispatch(
    input: QueueStageRunWithDispatchParams,
  ): Promise<StageWithDispatchRecord>;
  setUploadSessionStatus(
    uploadId: string,
    status: 'CANCELLED' | 'EXPIRED' | 'FAILED' | 'UPLOADING',
    changedAt: Date,
  ): Promise<UploadControlSessionRecord>;
  confirmUploadReferenceRights(
    uploadId: string,
    rights: Omit<ReferenceRightsRecord, 'withdrawnAt'>,
  ): Promise<UploadControlSessionRecord>;
  recordGeneration(input: RecordGenerationParams): Promise<GenerationAuditRecord>;
  updateVariantStatus(variantId: string, status: VariantStatus): Promise<VariantRecord>;
  transitionStageRun(input: TransitionStageRunParams): Promise<StageRunRecord>;
  updatePipelineRunStatus(input: UpdatePipelineRunStatusParams): Promise<PipelineRunRecord>;
  withdrawProjectReference(
    projectId: string,
    withdrawnAt: Date,
  ): Promise<UploadControlSessionRecord | null>;
  upsertPromptTemplate(input: {
    description: string;
    key: string;
    variableSchema: JsonValue;
  }): Promise<PromptTemplateRecord>;
};

const projectSelect = {
  configJson: true,
  createdAt: true,
  id: true,
  idempotencyKey: true,
  name: true,
  updatedAt: true,
} satisfies Prisma.ProjectSelect;

const uploadSessionSelect = {
  bucket: true,
  completionFingerprint: true,
  contentType: true,
  expectedBytes: true,
  expiresAt: true,
  id: true,
  multipartId: true,
  objectKey: true,
  originalName: true,
  projectId: true,
  role: true,
  status: true,
} satisfies Prisma.UploadSessionSelect;

const assetSelect = {
  checksumSha256: true,
  contentType: true,
  id: true,
  kind: true,
  objectKey: true,
  sizeBytes: true,
  status: true,
  uploadSessionId: true,
} satisfies Prisma.AssetSelect;

const pipelineRunSelect = {
  configSnapshotJson: true,
  createdAt: true,
  id: true,
  idempotencyKey: true,
  pipelineVersion: true,
  projectId: true,
  referenceStyleProfileId: true,
  status: true,
} satisfies Prisma.PipelineRunSelect;

const stageRunSelect = {
  attempt: true,
  id: true,
  inputHash: true,
  pipelineRunId: true,
  scopeId: true,
  scopeType: true,
  stageKey: true,
  stageVersion: true,
  status: true,
} satisfies Prisma.StageRunSelect;

const stageLeaseSelect = {
  ...stageRunSelect,
  heartbeatAt: true,
  leaseExpiresAt: true,
  leaseOwner: true,
} satisfies Prisma.StageRunSelect;

const stageResultSelect = {
  ...stageRunSelect,
  completedAt: true,
  createdAt: true,
  errorJson: true,
  resultJson: true,
} satisfies Prisma.StageRunSelect;

const jobDispatchSelect = {
  availableAt: true,
  attempt: true,
  claimExpiresAt: true,
  claimOwner: true,
  dispatchAttempts: true,
  id: true,
  jobId: true,
  lastError: true,
  queueName: true,
  stageRunId: true,
  status: true,
} satisfies Prisma.JobDispatchSelect;

const highlightSelect = {
  endMs: true,
  id: true,
  pipelineRunId: true,
  rank: true,
  score: true,
  startMs: true,
} satisfies Prisma.HighlightSelect;

const variantSelect = {
  highlightId: true,
  id: true,
  pipelineRunId: true,
  scriptStyle: true,
  status: true,
  targetDurationSeconds: true,
} satisfies Prisma.VariantSelect;

const promptTemplateSelect = {
  activeVersionId: true,
  description: true,
  id: true,
  key: true,
  variableSchema: true,
} satisfies Prisma.PromptTemplateSelect;

const promptVersionSelect = {
  activatedAt: true,
  checksumSha256: true,
  content: true,
  createdAt: true,
  deactivatedAt: true,
  id: true,
  promptTemplateId: true,
  version: true,
} satisfies Prisma.PromptVersionSelect;

const referenceStyleProfileSelect = {
  analyzerVersion: true,
  id: true,
  inputHash: true,
  referenceAssetId: true,
  schemaVersion: true,
  version: true,
} satisfies Prisma.ReferenceStyleProfileSelect;

const originalityAssessmentSelect = {
  attempt: true,
  checkerVersion: true,
  decision: true,
  id: true,
  referenceAssetId: true,
  variantId: true,
} satisfies Prisma.OriginalityAssessmentSelect;

const generationAuditSelect = {
  id: true,
  inputHash: true,
  kind: true,
  modelId: true,
  pipelineRunId: true,
  promptVersion: { select: promptVersionSelect },
  provider: true,
} satisfies Prisma.GenerationSelect;

type ClaimedDispatchRow = {
  availableAt: Date;
  attempt: number;
  claimExpiresAt: Date;
  claimOwner: string;
  dispatchAttempts: number;
  id: string;
  jobId: string;
  jobName: string;
  lastError: string | null;
  payloadJson: Prisma.JsonValue;
  pipelineRunId: string;
  queueName: string;
  scopeId: string;
  scopeType: string;
  stageRunId: string;
  stageVersion: string;
  status: ClaimedJobDispatchRecord['status'];
};

function toInputJson(value: JsonValue): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

function canonicalJson(value: JsonValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }

  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, child]) => `${JSON.stringify(key)}:${canonicalJson(child)}`)
    .join(',')}}`;
}

function toProjectRecord(project: {
  configJson: Prisma.JsonValue;
  createdAt: Date;
  id: string;
  idempotencyKey: string;
  name: string;
  updatedAt: Date;
}): ProjectRecord {
  return {
    config: project.configJson as JsonValue,
    createdAt: project.createdAt,
    id: project.id,
    idempotencyKey: project.idempotencyKey,
    name: project.name,
    updatedAt: project.updatedAt,
  };
}

function toUploadSessionRecord(session: {
  bucket: string;
  completionFingerprint: string | null;
  contentType: string;
  expectedBytes: bigint;
  expiresAt: Date;
  id: string;
  multipartId: string | null;
  objectKey: string;
  originalName: string;
  projectId: string;
  role: UploadSessionRecord['role'];
  status: UploadSessionRecord['status'];
}): UploadSessionRecord {
  return session;
}

function toPipelineRunRecord(run: {
  configSnapshotJson: Prisma.JsonValue;
  createdAt: Date;
  id: string;
  idempotencyKey: string;
  pipelineVersion: string;
  projectId: string;
  referenceStyleProfileId: string | null;
  status: PipelineRunRecord['status'];
}): PipelineRunRecord {
  return {
    configSnapshot: run.configSnapshotJson as JsonValue,
    createdAt: run.createdAt,
    id: run.id,
    idempotencyKey: run.idempotencyKey,
    pipelineVersion: run.pipelineVersion,
    projectId: run.projectId,
    status: run.status,
  };
}

function toStageRunResultRecord(stage: {
  attempt: number;
  completedAt: Date | null;
  createdAt: Date;
  errorJson: Prisma.JsonValue | null;
  id: string;
  inputHash: string;
  pipelineRunId: string;
  resultJson: Prisma.JsonValue | null;
  scopeId: string;
  scopeType: string;
  stageKey: string;
  stageVersion: string;
  status: StageRunResultRecord['status'];
}): StageRunResultRecord {
  const { errorJson, resultJson, ...record } = stage;
  return {
    ...record,
    error: errorJson as JsonValue | null,
    result: resultJson as JsonValue | null,
  };
}

function toPromptVersionRecord(version: {
  activatedAt: Date | null;
  checksumSha256: string;
  content: string;
  createdAt: Date;
  deactivatedAt: Date | null;
  id: string;
  promptTemplateId: string;
  version: number;
}): PromptVersionRecord {
  return version;
}

function toGenerationAuditRecord(generation: {
  id: string;
  inputHash: string;
  kind: GenerationAuditRecord['kind'];
  modelId: string;
  pipelineRunId: string;
  promptVersion: Parameters<typeof toPromptVersionRecord>[0] | null;
  provider: string;
}): GenerationAuditRecord {
  return {
    ...generation,
    promptVersion: generation.promptVersion
      ? toPromptVersionRecord(generation.promptVersion)
      : null,
  };
}

const allowedStyleProfileKeys = new Set([
  'audioMix',
  'copyStyle',
  'narration',
  'opening',
  'pacing',
  'scriptStructure',
  'visualStyle',
]);

function assertSafeStyleProfile(profile: JsonValue): void {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new RepositoryValidationError('Reference style profile must be a JSON object');
  }

  const keys = Object.keys(profile);
  const missing = [...allowedStyleProfileKeys].filter((key) => !(key in profile));
  const unsupported = keys.filter((key) => !allowedStyleProfileKeys.has(key));
  if (missing.length > 0 || unsupported.length > 0) {
    throw new RepositoryValidationError(
      `Reference style profile keys are restricted; missing=${missing.join(',') || 'none'}; unsupported=${unsupported.join(',') || 'none'}`,
    );
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

function validateChecksum(checksum: string): void {
  if (!/^[a-f0-9]{64}$/u.test(checksum)) {
    throw new RepositoryValidationError('checksumSha256 must contain 64 lowercase hex characters');
  }
}

function assertDispatchClaimInput(input: ClaimPendingDispatchesParams): void {
  if (!input.claimOwner.trim()) {
    throw new RepositoryValidationError('Dispatch claim owner is required');
  }
  if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) {
    throw new RepositoryValidationError('Dispatch claim limit must be between 1 and 100');
  }
  if (
    !Number.isInteger(input.leaseDurationMs) ||
    input.leaseDurationMs < 1_000 ||
    input.leaseDurationMs > 300_000
  ) {
    throw new RepositoryValidationError('Dispatch lease must be between 1 and 300 seconds');
  }
}

function assertStageLeaseInput(input: ClaimStageRunParams | HeartbeatStageRunParams): void {
  if (!input.workerId.trim()) {
    throw new RepositoryValidationError('Worker ID is required');
  }
  if (!Number.isSafeInteger(input.leaseDurationMs) || input.leaseDurationMs < 1_000) {
    throw new RepositoryValidationError('Stage lease duration must be at least one second');
  }
}

export class PrismaGameFlowRepository implements GameFlowRepository {
  constructor(private readonly client: PrismaClient) {}

  async createProject(input: CreateProjectParams): Promise<ProjectRecord> {
    if (!input.idempotencyKey.trim() || !input.name.trim()) {
      throw new RepositoryValidationError('Project name and idempotency key are required');
    }

    const existing = await this.client.project.findUnique({
      select: projectSelect,
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (
        existing.name !== input.name ||
        canonicalJson(existing.configJson as JsonValue) !== canonicalJson(input.config)
      ) {
        throw new RepositoryConflictError(
          'Project idempotency key was reused with different input',
        );
      }
      return toProjectRecord(existing);
    }

    try {
      const project = await this.client.project.create({
        data: {
          configJson: toInputJson(input.config),
          idempotencyKey: input.idempotencyKey,
          name: input.name,
        },
        select: projectSelect,
      });
      return toProjectRecord(project);
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const concurrent = await this.client.project.findUnique({
        select: projectSelect,
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (!concurrent) {
        throw error;
      }
      return toProjectRecord(concurrent);
    }
  }

  async getProject(projectId: string): Promise<ProjectRecord | null> {
    const project = await this.client.project.findUnique({
      select: projectSelect,
      where: { id: projectId },
    });
    return project ? toProjectRecord(project) : null;
  }

  async getPipelineRunDetail(pipelineRunId: string): Promise<PipelineRunDetailRecord | null> {
    const record = await this.client.pipelineRun.findUnique({
      select: {
        ...pipelineRunSelect,
        stageRuns: {
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: stageResultSelect,
        },
      },
      where: { id: pipelineRunId },
    });
    if (record === null) return null;
    const { stageRuns, ...run } = record;
    return {
      run: toPipelineRunRecord(run),
      stages: stageRuns.map(toStageRunResultRecord),
    };
  }

  async listSucceededStagesForCoordination(
    stageKeys: readonly string[],
    limit: number,
  ): Promise<CoordinatedStageRecord[]> {
    if (stageKeys.length === 0 || !Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RepositoryValidationError('Coordination stage keys and bounded limit are required');
    }
    const records = await this.client.stageRun.findMany({
      orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
      select: {
        ...stageResultSelect,
        pipelineRun: {
          select: { configSnapshotJson: true, projectId: true },
        },
      },
      take: limit,
      where: {
        stageKey: { in: [...stageKeys] },
        status: 'SUCCEEDED',
      },
    });
    return records.map(({ pipelineRun, ...stage }) => ({
      ...toStageRunResultRecord(stage),
      configSnapshot: pipelineRun.configSnapshotJson as JsonValue,
      projectId: pipelineRun.projectId,
    }));
  }

  async listProjects(input: { cursor?: ProjectCursor; limit: number }): Promise<ProjectPage> {
    if (!Number.isInteger(input.limit) || input.limit < 1 || input.limit > 100) {
      throw new RepositoryValidationError('Project page limit must be between 1 and 100');
    }

    const rows = await this.client.project.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: projectSelect,
      take: input.limit + 1,
      where: {
        deletedAt: null,
        ...(input.cursor
          ? {
              OR: [
                { createdAt: { lt: input.cursor.createdAt } },
                { createdAt: input.cursor.createdAt, id: { lt: input.cursor.id } },
              ],
            }
          : {}),
      },
    });
    const hasNextPage = rows.length > input.limit;
    const items = rows.slice(0, input.limit).map(toProjectRecord);
    const last = items.at(-1);

    return {
      items,
      nextCursor: hasNextPage && last ? { createdAt: last.createdAt, id: last.id } : null,
    };
  }

  async createPipelineRun(input: CreatePipelineRunParams): Promise<PipelineRunRecord> {
    if (!input.idempotencyKey.trim() || !input.pipelineVersion.trim()) {
      throw new RepositoryValidationError('Pipeline version and idempotency key are required');
    }

    const existing = await this.client.pipelineRun.findUnique({
      select: pipelineRunSelect,
      where: {
        projectId_idempotencyKey: {
          idempotencyKey: input.idempotencyKey,
          projectId: input.projectId,
        },
      },
    });
    if (existing) {
      if (
        existing.pipelineVersion !== input.pipelineVersion ||
        existing.referenceStyleProfileId !== (input.referenceStyleProfileId ?? null) ||
        canonicalJson(existing.configSnapshotJson as JsonValue) !==
          canonicalJson(input.configSnapshot)
      ) {
        throw new RepositoryConflictError(
          'Pipeline run idempotency key was reused with different input',
        );
      }
      return toPipelineRunRecord(existing);
    }

    try {
      const run = await this.client.pipelineRun.create({
        data: {
          configSnapshotJson: toInputJson(input.configSnapshot),
          idempotencyKey: input.idempotencyKey,
          pipelineVersion: input.pipelineVersion,
          projectId: input.projectId,
          ...(input.referenceStyleProfileId
            ? { referenceStyleProfileId: input.referenceStyleProfileId }
            : {}),
        },
        select: pipelineRunSelect,
      });
      return toPipelineRunRecord(run);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Pipeline run already exists', { cause: error });
      }
      throw error;
    }
  }

  async createStageRun(input: CreateStageRunParams): Promise<StageRunRecord> {
    validateChecksum(input.inputHash);
    if (!Number.isInteger(input.attempt) || input.attempt < 1) {
      throw new RepositoryValidationError('Stage attempt must be a positive integer');
    }

    try {
      return await this.client.stageRun.create({
        data: input,
        select: stageRunSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Stage attempt already exists', { cause: error });
      }
      throw error;
    }
  }

  async createStageRunDependency(input: CreateStageRunDependencyParams): Promise<void> {
    if (input.stageRunId === input.dependsOnStageRunId) {
      throw new RepositoryValidationError('A stage cannot depend on itself');
    }

    await this.client.$transaction(async (transaction) => {
      const stages = await transaction.stageRun.findMany({
        select: { id: true, pipelineRunId: true },
        where: { id: { in: [input.stageRunId, input.dependsOnStageRunId] } },
      });
      if (stages.length !== 2) {
        throw new RepositoryNotFoundError('Stage dependency references a missing stage');
      }
      if (stages[0]!.pipelineRunId !== stages[1]!.pipelineRunId) {
        throw new RepositoryValidationError('Stage dependencies must belong to the same run');
      }
      await transaction.stageRunDependency.upsert({
        create: input,
        update: {},
        where: {
          stageRunId_dependsOnStageRunId: input,
        },
      });
    });
  }

  async getStageRunWithDependencies(
    stageRunId: string,
  ): Promise<StageRunWithDependenciesRecord | null> {
    const record = await this.client.stageRun.findUnique({
      select: {
        ...stageRunSelect,
        dependencies: {
          select: { dependsOnStageRun: { select: stageRunSelect } },
        },
      },
      where: { id: stageRunId },
    });
    if (!record) return null;

    const { dependencies, ...stage } = record;
    return {
      dependencies: dependencies.map(({ dependsOnStageRun }) => dependsOnStageRun),
      stage,
    };
  }

  async transitionStageRun(input: TransitionStageRunParams): Promise<StageRunRecord> {
    if (!input.eventType.trim()) {
      throw new RepositoryValidationError('Stage transition event type is required');
    }

    return this.client.$transaction(async (transaction) => {
      const terminal = ['CANCELLED', 'FAILED', 'SKIPPED', 'SUCCEEDED'].includes(input.nextStatus);
      const updated = await transaction.stageRun.updateMany({
        data: {
          ...(terminal ? { completedAt: input.occurredAt } : {}),
          ...(input.nextStatus === 'QUEUED' ? { queuedAt: input.occurredAt } : {}),
          ...(input.nextStatus === 'RUNNING' ? { startedAt: input.occurredAt } : {}),
          status: input.nextStatus,
        },
        where: { id: input.stageRunId, status: input.expectedStatus },
      });
      if (updated.count !== 1) {
        const exists = await transaction.stageRun.findUnique({
          select: { id: true },
          where: { id: input.stageRunId },
        });
        if (!exists) throw new RepositoryNotFoundError('Stage run does not exist');
        throw new RepositoryConflictError('Stage status changed before transition');
      }

      const stage = await transaction.stageRun.findUnique({
        select: stageRunSelect,
        where: { id: input.stageRunId },
      });
      if (!stage) throw new RepositoryConflictError('Transitioned stage run could not be read');
      await transaction.pipelineEvent.create({
        data: {
          payloadJson: toInputJson({
            from: input.expectedStatus,
            status: input.nextStatus,
          }),
          pipelineRunId: stage.pipelineRunId,
          stageRunId: stage.id,
          type: input.eventType,
        },
      });
      return stage;
    });
  }

  async queueStageRunWithDispatch(
    input: QueueStageRunWithDispatchParams,
  ): Promise<StageWithDispatchRecord> {
    if (!input.queueName.trim() || !input.eventType.trim()) {
      throw new RepositoryValidationError('Queue name and dispatch event type are required');
    }

    return this.client.$transaction(async (transaction) => {
      const queuedAt = new Date();
      const updated = await transaction.stageRun.updateMany({
        data: { queuedAt, status: 'QUEUED' },
        where: {
          id: input.stageRunId,
          pipelineRun: { cancelRequestedAt: null },
          status: 'PENDING',
        },
      });
      const stage = await transaction.stageRun.findUnique({
        select: stageRunSelect,
        where: { id: input.stageRunId },
      });
      if (!stage) throw new RepositoryNotFoundError('Stage run does not exist');

      if (updated.count !== 1) {
        const existing = await transaction.jobDispatch.findUnique({
          select: { ...jobDispatchSelect, payloadJson: true },
          where: { stageRunId_attempt: { attempt: stage.attempt, stageRunId: stage.id } },
        });
        if (
          stage.status !== 'QUEUED' ||
          !existing ||
          existing.queueName !== input.queueName ||
          canonicalJson(existing.payloadJson as JsonValue) !== canonicalJson(input.payload)
        ) {
          throw new RepositoryConflictError('Stage cannot be queued from its current state');
        }
        const { payloadJson: _payloadJson, ...dispatch } = existing;
        return { dispatch, stage };
      }

      const dispatch = await transaction.jobDispatch.create({
        data: {
          attempt: stage.attempt,
          jobId: `${stage.id}:${stage.attempt}`,
          payloadJson: toInputJson(input.payload),
          queueName: input.queueName,
          stageRunId: stage.id,
        },
        select: jobDispatchSelect,
      });
      await transaction.pipelineEvent.create({
        data: {
          payloadJson: toInputJson({
            jobId: dispatch.jobId,
            queueName: dispatch.queueName,
            status: dispatch.status,
          }),
          pipelineRunId: stage.pipelineRunId,
          stageRunId: stage.id,
          type: input.eventType,
        },
      });
      return { dispatch, stage };
    });
  }

  async listVariantStatuses(pipelineRunId: string): Promise<VariantStatus[]> {
    const variants = await this.client.variant.findMany({
      orderBy: { id: 'asc' },
      select: { status: true },
      where: { pipelineRunId },
    });
    return variants.map(({ status }) => status);
  }

  async updatePipelineRunStatus(input: UpdatePipelineRunStatusParams): Promise<PipelineRunRecord> {
    return this.client.$transaction(async (transaction) => {
      const existing = await transaction.pipelineRun.findUnique({
        select: { createdAt: true, startedAt: true },
        where: { id: input.pipelineRunId },
      });
      if (!existing) throw new RepositoryNotFoundError('Pipeline run does not exist');
      if (input.occurredAt < existing.createdAt) {
        throw new RepositoryValidationError('Pipeline status time cannot precede run creation');
      }

      const terminal = ['CANCELLED', 'FAILED', 'PARTIALLY_SUCCEEDED', 'SUCCEEDED'].includes(
        input.status,
      );
      const run = await transaction.pipelineRun.update({
        data: {
          ...(terminal ? { completedAt: input.occurredAt } : {}),
          ...(input.status === 'RUNNING' && existing.startedAt === null
            ? { startedAt: input.occurredAt }
            : {}),
          status: input.status,
        },
        select: pipelineRunSelect,
        where: { id: input.pipelineRunId },
      });
      await transaction.pipelineEvent.create({
        data: {
          payloadJson: toInputJson({ status: input.status }),
          pipelineRunId: input.pipelineRunId,
          type: `PIPELINE_${input.status}`,
        },
      });
      return toPipelineRunRecord(run);
    });
  }

  async createJobDispatch(input: CreateJobDispatchParams): Promise<JobDispatchRecord> {
    if (!Number.isInteger(input.attempt) || input.attempt < 1) {
      throw new RepositoryValidationError('Dispatch attempt must be a positive integer');
    }
    if (!input.queueName.trim()) {
      throw new RepositoryValidationError('Queue name is required');
    }

    try {
      return await this.client.jobDispatch.create({
        data: {
          attempt: input.attempt,
          jobId: `${input.stageRunId}:${input.attempt}`,
          payloadJson: toInputJson(input.payload),
          queueName: input.queueName,
          stageRunId: input.stageRunId,
        },
        select: jobDispatchSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Dispatch record already exists', { cause: error });
      }
      throw error;
    }
  }

  async createStageWithDispatch(
    input: CreateStageWithDispatchParams,
  ): Promise<StageWithDispatchRecord> {
    validateChecksum(input.stage.inputHash);
    if (!Number.isInteger(input.stage.attempt) || input.stage.attempt < 1) {
      throw new RepositoryValidationError('Stage attempt must be a positive integer');
    }
    if (!input.queueName.trim() || !input.eventType.trim()) {
      throw new RepositoryValidationError('Queue name and dispatch event type are required');
    }

    const availableAt = input.availableAt ?? new Date();
    try {
      return await this.client.$transaction(async (transaction) => {
        const queuedAt = new Date();
        const stage = await transaction.stageRun.create({
          data: {
            ...input.stage,
            createdAt: queuedAt,
            queuedAt,
            status: 'QUEUED',
          },
          select: stageRunSelect,
        });
        const dispatch = await transaction.jobDispatch.create({
          data: {
            attempt: stage.attempt,
            availableAt,
            jobId: `${stage.id}:${stage.attempt}`,
            payloadJson: toInputJson(input.payload),
            queueName: input.queueName,
            stageRunId: stage.id,
          },
          select: jobDispatchSelect,
        });
        await transaction.pipelineEvent.create({
          data: {
            payloadJson: toInputJson({
              jobId: dispatch.jobId,
              queueName: dispatch.queueName,
              status: dispatch.status,
            }),
            pipelineRunId: stage.pipelineRunId,
            stageRunId: stage.id,
            type: input.eventType,
          },
        });
        return { dispatch, stage };
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }

      const stage = await this.client.stageRun.findUnique({
        select: stageRunSelect,
        where: {
          pipelineRunId_stageKey_stageVersion_scopeType_scopeId_inputHash_attempt: {
            attempt: input.stage.attempt,
            inputHash: input.stage.inputHash,
            pipelineRunId: input.stage.pipelineRunId,
            scopeId: input.stage.scopeId,
            scopeType: input.stage.scopeType,
            stageKey: input.stage.stageKey,
            stageVersion: input.stage.stageVersion,
          },
        },
      });
      if (!stage) {
        throw new RepositoryConflictError('Stage dispatch conflicts with existing data', {
          cause: error,
        });
      }
      const dispatch = await this.client.jobDispatch.findUnique({
        select: { ...jobDispatchSelect, payloadJson: true },
        where: { stageRunId_attempt: { attempt: stage.attempt, stageRunId: stage.id } },
      });
      if (
        !dispatch ||
        dispatch.queueName !== input.queueName ||
        canonicalJson(dispatch.payloadJson as JsonValue) !== canonicalJson(input.payload)
      ) {
        throw new RepositoryConflictError('Stage dispatch was retried with different input', {
          cause: error,
        });
      }
      const { payloadJson: _payloadJson, ...dispatchRecord } = dispatch;
      return { dispatch: dispatchRecord, stage };
    }
  }

  async claimStageRun(input: ClaimStageRunParams): Promise<StageLeaseRecord | null> {
    assertStageLeaseInput(input);
    const leaseExpiresAt = new Date(input.now.getTime() + input.leaseDurationMs);
    const claimed = await this.client.stageRun.updateMany({
      data: {
        heartbeatAt: input.now,
        leaseExpiresAt,
        leaseOwner: input.workerId,
        startedAt: input.now,
        status: 'RUNNING',
      },
      where: {
        id: input.stageRunId,
        pipelineRun: { cancelRequestedAt: null },
        OR: [
          { status: 'QUEUED' },
          {
            leaseExpiresAt: { lte: input.now },
            status: 'RUNNING',
          },
        ],
      },
    });
    if (claimed.count !== 1) return null;

    const stage = await this.client.stageRun.findUnique({
      select: stageLeaseSelect,
      where: { id: input.stageRunId },
    });
    if (
      !stage ||
      stage.heartbeatAt === null ||
      stage.leaseExpiresAt === null ||
      stage.leaseOwner === null
    ) {
      throw new RepositoryConflictError('Claimed stage lease could not be read');
    }
    return {
      ...stage,
      heartbeatAt: stage.heartbeatAt,
      leaseExpiresAt: stage.leaseExpiresAt,
      leaseOwner: stage.leaseOwner,
    };
  }

  async heartbeatStageRun(input: HeartbeatStageRunParams): Promise<boolean> {
    assertStageLeaseInput(input);
    const result = await this.client.stageRun.updateMany({
      data: {
        heartbeatAt: input.now,
        leaseExpiresAt: new Date(input.now.getTime() + input.leaseDurationMs),
      },
      where: {
        id: input.stageRunId,
        leaseExpiresAt: { gt: input.now },
        leaseOwner: input.workerId,
        pipelineRun: { cancelRequestedAt: null },
        status: 'RUNNING',
      },
    });
    return result.count === 1;
  }

  async isStageCancellationRequested(stageRunId: string): Promise<boolean> {
    const stage = await this.client.stageRun.findUnique({
      select: { pipelineRun: { select: { cancelRequestedAt: true } }, status: true },
      where: { id: stageRunId },
    });
    if (!stage) {
      throw new RepositoryNotFoundError('Stage run does not exist');
    }
    return stage.pipelineRun.cancelRequestedAt !== null || stage.status === 'CANCELLED';
  }

  async completeStageRun(input: CompleteStageRunParams): Promise<boolean> {
    return this.finishStageRun({
      eventType: 'STAGE_SUCCEEDED',
      input,
      status: 'SUCCEEDED',
      value: input.result,
    });
  }

  async failStageRun(input: FailStageRunParams): Promise<boolean> {
    return this.finishStageRun({
      eventType: 'STAGE_FAILED',
      input,
      status: 'FAILED',
      value: input.error,
    });
  }

  private async finishStageRun(input: {
    eventType: 'STAGE_FAILED' | 'STAGE_SUCCEEDED';
    input: CompleteStageRunParams | FailStageRunParams;
    status: 'FAILED' | 'SUCCEEDED';
    value: JsonValue;
  }): Promise<boolean> {
    return this.client.$transaction(async (transaction) => {
      const updated = await transaction.stageRun.updateMany({
        data: {
          completedAt: input.input.now,
          ...(input.status === 'SUCCEEDED'
            ? { resultJson: toInputJson(input.value) }
            : { errorJson: toInputJson(input.value) }),
          heartbeatAt: null,
          leaseExpiresAt: null,
          leaseOwner: null,
          status: input.status,
        },
        where: {
          id: input.input.stageRunId,
          leaseExpiresAt: { gt: input.input.now },
          leaseOwner: input.input.workerId,
          pipelineRun: { cancelRequestedAt: null },
          status: 'RUNNING',
        },
      });
      if (updated.count !== 1) return false;

      const stage = await transaction.stageRun.findUnique({
        select: { pipelineRunId: true },
        where: { id: input.input.stageRunId },
      });
      if (!stage) {
        throw new RepositoryConflictError('Completed stage run could not be read');
      }
      await transaction.pipelineEvent.create({
        data: {
          payloadJson: toInputJson({ status: input.status }),
          pipelineRunId: stage.pipelineRunId,
          stageRunId: input.input.stageRunId,
          type: input.eventType,
        },
      });
      return true;
    });
  }

  async claimPendingDispatches(
    input: ClaimPendingDispatchesParams,
  ): Promise<ClaimedJobDispatchRecord[]> {
    assertDispatchClaimInput(input);
    const claimExpiresAt = new Date(input.now.getTime() + input.leaseDurationMs);
    const rows = await this.client.$queryRaw<ClaimedDispatchRow[]>`
      WITH candidates AS (
        SELECT dispatch."id"
        FROM "JobDispatch" dispatch
        WHERE dispatch."status" IN ('PENDING'::"DispatchStatus", 'FAILED'::"DispatchStatus")
          AND dispatch."availableAt" <= ${input.now}
          AND (dispatch."claimExpiresAt" IS NULL OR dispatch."claimExpiresAt" <= ${input.now})
        ORDER BY dispatch."availableAt" ASC, dispatch."id" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${input.limit}
      ), claimed AS (
        UPDATE "JobDispatch" dispatch
        SET "claimOwner" = ${input.claimOwner},
            "claimExpiresAt" = ${claimExpiresAt},
            "dispatchAttempts" = dispatch."dispatchAttempts" + 1,
            "updatedAt" = ${input.now}
        FROM candidates
        WHERE dispatch."id" = candidates."id"
        RETURNING dispatch.*
      )
      SELECT claimed."id",
             claimed."stageRunId",
             claimed."attempt",
             claimed."queueName",
             claimed."jobId",
             claimed."payloadJson",
             claimed."status",
             claimed."availableAt",
             claimed."dispatchAttempts",
             claimed."claimOwner",
             claimed."claimExpiresAt",
             claimed."lastError",
             stage."stageKey" AS "jobName",
             stage."pipelineRunId",
             stage."stageVersion",
             stage."scopeType",
             stage."scopeId"
      FROM claimed
      JOIN "StageRun" stage ON stage."id" = claimed."stageRunId"
      ORDER BY claimed."availableAt" ASC, claimed."id" ASC
    `;

    return rows.map(({ payloadJson, ...row }) => ({
      ...row,
      payload: payloadJson as JsonValue,
    }));
  }

  async markDispatchSucceeded(input: MarkDispatchSucceededParams): Promise<JobDispatchRecord> {
    const result = await this.client.jobDispatch.updateMany({
      data: {
        claimExpiresAt: null,
        claimOwner: null,
        dispatchedAt: input.dispatchedAt,
        lastError: null,
        status: 'DISPATCHED',
      },
      where: {
        claimOwner: input.claimOwner,
        id: input.dispatchId,
        status: { in: ['PENDING', 'FAILED'] },
      },
    });
    if (result.count !== 1) {
      throw new RepositoryConflictError('Dispatch claim is no longer owned by this dispatcher');
    }

    const dispatch = await this.client.jobDispatch.findUnique({
      select: jobDispatchSelect,
      where: { id: input.dispatchId },
    });
    if (!dispatch) {
      throw new RepositoryNotFoundError('Dispatch record does not exist');
    }
    return dispatch;
  }

  async markDispatchFailed(input: MarkDispatchFailedParams): Promise<JobDispatchRecord> {
    const result = await this.client.jobDispatch.updateMany({
      data: {
        availableAt: input.nextAttemptAt,
        claimExpiresAt: null,
        claimOwner: null,
        lastError: input.error.slice(0, 500),
        status: 'FAILED',
      },
      where: {
        claimOwner: input.claimOwner,
        id: input.dispatchId,
        status: { in: ['PENDING', 'FAILED'] },
      },
    });
    if (result.count !== 1) {
      throw new RepositoryConflictError('Dispatch claim is no longer owned by this dispatcher');
    }

    const dispatch = await this.client.jobDispatch.findUnique({
      select: jobDispatchSelect,
      where: { id: input.dispatchId },
    });
    if (!dispatch) {
      throw new RepositoryNotFoundError('Dispatch record does not exist');
    }
    return dispatch;
  }

  async createHighlight(input: CreateHighlightParams): Promise<HighlightRecord> {
    if (
      !Number.isInteger(input.startMs) ||
      !Number.isInteger(input.endMs) ||
      input.startMs < 0 ||
      input.endMs <= input.startMs
    ) {
      throw new RepositoryValidationError('Highlight range must be a positive increasing interval');
    }
    if (!Number.isFinite(input.score) || input.score < 0 || input.score > 1) {
      throw new RepositoryValidationError('Highlight score must be between 0 and 1');
    }
    if (!Number.isInteger(input.rank) || input.rank < 1) {
      throw new RepositoryValidationError('Highlight rank must be a positive integer');
    }

    try {
      return await this.client.highlight.create({
        data: {
          endMs: input.endMs,
          evidenceJson: toInputJson(input.evidence),
          pipelineRunId: input.pipelineRunId,
          rank: input.rank,
          reason: input.reason,
          score: input.score,
          startMs: input.startMs,
        },
        select: highlightSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Highlight rank already exists', { cause: error });
      }
      throw error;
    }
  }

  async createVariant(input: CreateVariantParams): Promise<VariantRecord> {
    if (![15, 30, 45, 60].includes(input.targetDurationSeconds)) {
      throw new RepositoryValidationError('Variant target duration is not supported');
    }
    if (!input.scriptStyle.trim()) {
      throw new RepositoryValidationError('Variant script style is required');
    }

    try {
      return await this.client.variant.create({
        data: input,
        select: variantSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Variant already exists', { cause: error });
      }
      throw error;
    }
  }

  async getVariant(variantId: string): Promise<VariantRecord | null> {
    return this.client.variant.findUnique({ select: variantSelect, where: { id: variantId } });
  }

  async updateVariantStatus(variantId: string, status: VariantStatus): Promise<VariantRecord> {
    try {
      return await this.client.variant.update({
        data: { status },
        select: variantSelect,
        where: { id: variantId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new RepositoryNotFoundError('Variant does not exist', { cause: error });
      }
      throw error;
    }
  }

  async upsertPromptTemplate(input: {
    description: string;
    key: string;
    variableSchema: JsonValue;
  }): Promise<PromptTemplateRecord> {
    const template = await this.client.promptTemplate.upsert({
      create: {
        description: input.description,
        key: input.key,
        variableSchema: toInputJson(input.variableSchema),
      },
      select: promptTemplateSelect,
      update: {
        description: input.description,
        variableSchema: toInputJson(input.variableSchema),
      },
      where: { key: input.key },
    });
    return { ...template, variableSchema: template.variableSchema as JsonValue };
  }

  async createPromptVersion(templateKey: string, content: string): Promise<PromptVersionRecord> {
    if (!content.trim()) {
      throw new RepositoryValidationError('Prompt content is required');
    }
    const checksumSha256 = createHash('sha256').update(content).digest('hex');

    try {
      const version = await this.client.$transaction(
        async (transaction) => {
          const template = await transaction.promptTemplate.findUnique({
            select: { id: true },
            where: { key: templateKey },
          });
          if (!template) {
            throw new RepositoryNotFoundError('Prompt template does not exist');
          }
          const latest = await transaction.promptVersion.aggregate({
            _max: { version: true },
            where: { promptTemplateId: template.id },
          });

          return transaction.promptVersion.create({
            data: {
              checksumSha256,
              content,
              promptTemplateId: template.id,
              version: (latest._max.version ?? 0) + 1,
            },
            select: promptVersionSelect,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
      return toPromptVersionRecord(version);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Prompt version was created concurrently', {
          cause: error,
        });
      }
      throw error;
    }
  }

  async activatePromptVersion(promptVersionId: string): Promise<PromptVersionRecord> {
    return this.client.$transaction(async (transaction) => {
      const target = await transaction.promptVersion.findUnique({
        select: promptVersionSelect,
        where: { id: promptVersionId },
      });
      if (!target) {
        throw new RepositoryNotFoundError('Prompt version does not exist');
      }

      const now = new Date();
      await transaction.promptVersion.updateMany({
        data: { deactivatedAt: now },
        where: {
          activatedAt: { not: null },
          deactivatedAt: null,
          promptTemplateId: target.promptTemplateId,
        },
      });
      const activated = await transaction.promptVersion.update({
        data: { activatedAt: target.activatedAt ?? now, deactivatedAt: null },
        select: promptVersionSelect,
        where: { id: target.id },
      });
      await transaction.promptTemplate.update({
        data: { activeVersionId: target.id },
        where: { id: target.promptTemplateId },
      });
      return toPromptVersionRecord(activated);
    });
  }

  async getActivePromptVersion(templateKey: string): Promise<PromptVersionRecord | null> {
    const template = await this.client.promptTemplate.findUnique({
      select: { activeVersion: { select: promptVersionSelect } },
      where: { key: templateKey },
    });
    return template?.activeVersion ? toPromptVersionRecord(template.activeVersion) : null;
  }

  async recordGeneration(input: RecordGenerationParams): Promise<GenerationAuditRecord> {
    validateChecksum(input.inputHash);
    const generation = await this.client.generation.create({
      data: {
        inputHash: input.inputHash,
        kind: input.kind,
        modelId: input.modelId,
        pipelineRunId: input.pipelineRunId,
        provider: input.provider,
        requestMetadataJson: toInputJson(input.requestMetadata),
        responseMetadataJson: toInputJson(input.responseMetadata),
        ...(input.promptVersionId ? { promptVersionId: input.promptVersionId } : {}),
        ...(input.stageRunId ? { stageRunId: input.stageRunId } : {}),
        ...(input.usage ? { usageJson: toInputJson(input.usage) } : {}),
      },
      select: generationAuditSelect,
    });
    return toGenerationAuditRecord(generation);
  }

  async getGeneration(generationId: string): Promise<GenerationAuditRecord | null> {
    const generation = await this.client.generation.findUnique({
      select: generationAuditSelect,
      where: { id: generationId },
    });
    return generation ? toGenerationAuditRecord(generation) : null;
  }

  async createReferenceStyleProfile(
    input: CreateReferenceStyleProfileParams,
  ): Promise<ReferenceStyleProfileRecord> {
    validateChecksum(input.inputHash);
    assertSafeStyleProfile(input.profile);
    if (!Number.isInteger(input.version) || input.version < 1) {
      throw new RepositoryValidationError('Style profile version must be a positive integer');
    }
    for (const evidence of input.evidence) {
      if (
        !Number.isInteger(evidence.startMs) ||
        !Number.isInteger(evidence.endMs) ||
        evidence.startMs < 0 ||
        evidence.endMs <= evidence.startMs ||
        evidence.confidence < 0 ||
        evidence.confidence > 1
      ) {
        throw new RepositoryValidationError('Style evidence range or confidence is invalid');
      }
      if (evidence.sourceFingerprint) {
        validateChecksum(evidence.sourceFingerprint);
      }
    }

    const authorization = await this.client.projectAsset.findFirst({
      select: { id: true },
      where: {
        assetId: input.referenceAssetId,
        rightsAcknowledgedAt: { not: null },
        rightsBasis: { not: null },
        rightsTermsVersion: { not: null },
        rightsWithdrawnAt: null,
        role: 'REFERENCE_VIDEO',
      },
    });
    if (!authorization) {
      throw new RepositoryConflictError('Reference asset rights are not active');
    }

    try {
      return await this.client.referenceStyleProfile.create({
        data: {
          analyzerVersion: input.analyzerVersion,
          confidenceJson: toInputJson(input.confidence),
          evidence: {
            create: input.evidence.map((evidence) => ({
              category: evidence.category,
              confidence: evidence.confidence,
              descriptor: evidence.descriptor,
              endMs: evidence.endMs,
              ...(evidence.sourceFingerprint
                ? { sourceFingerprint: evidence.sourceFingerprint }
                : {}),
              startMs: evidence.startMs,
            })),
          },
          ignoredTraitsJson: toInputJson(input.ignoredTraits),
          inputHash: input.inputHash,
          profileJson: toInputJson(input.profile),
          ...(input.generationId ? { generationId: input.generationId } : {}),
          ...(input.promptVersionId ? { promptVersionId: input.promptVersionId } : {}),
          referenceAssetId: input.referenceAssetId,
          schemaVersion: input.schemaVersion,
          supportedTraitsJson: toInputJson(input.supportedTraits),
          version: input.version,
        },
        select: referenceStyleProfileSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Reference style profile already exists', {
          cause: error,
        });
      }
      throw error;
    }
  }

  async createOriginalityAssessment(
    input: CreateOriginalityAssessmentParams,
  ): Promise<OriginalityAssessmentRecord> {
    validateChecksum(input.inputHash);
    if (!Number.isInteger(input.attempt) || input.attempt < 1) {
      throw new RepositoryValidationError('Originality attempt must be a positive integer');
    }

    try {
      return await this.client.originalityAssessment.create({
        data: {
          attempt: input.attempt,
          checkerVersion: input.checkerVersion,
          decision: input.decision,
          inputHash: input.inputHash,
          provenanceRiskJson: toInputJson(input.provenanceRisk),
          reasonsJson: toInputJson(input.reasons),
          referenceAssetId: input.referenceAssetId,
          semanticRiskJson: toInputJson(input.semanticRisk),
          textOverlapJson: toInputJson(input.textOverlap),
          variantId: input.variantId,
          voiceRiskJson: toInputJson(input.voiceRisk),
        },
        select: originalityAssessmentSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Originality assessment already exists', {
          cause: error,
        });
      }
      throw error;
    }
  }

  async getUploadSession(uploadId: string): Promise<UploadControlSessionRecord | null> {
    return this.loadUploadControlSession(uploadId);
  }

  async getProjectUploadByRole(
    projectId: string,
    role: CreateUploadControlSessionParams['role'],
  ): Promise<UploadControlSessionRecord | null> {
    const session = await this.client.uploadSession.findFirst({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
      where: {
        projectId,
        role,
        status: { notIn: ['CANCELLED', 'EXPIRED', 'FAILED'] },
      },
    });
    return session ? this.loadUploadControlSession(session.id) : null;
  }

  getProjectReferenceUpload(projectId: string): Promise<UploadControlSessionRecord | null> {
    return this.getProjectUploadByRole(projectId, 'REFERENCE_VIDEO');
  }

  async createUploadControlSession(
    input: CreateUploadControlSessionParams,
  ): Promise<UploadControlSessionRecord> {
    if (input.expectedBytes <= 0n) {
      throw new RepositoryValidationError('expectedBytes must be positive');
    }

    try {
      await this.client.uploadSession.create({
        data: {
          bucket: input.bucket,
          contentType: input.contentType,
          expectedBytes: input.expectedBytes,
          expiresAt: input.expiresAt,
          id: input.id,
          multipartId: input.multipartId,
          objectKey: input.objectKey,
          originalName: input.originalName,
          projectId: input.projectId,
          role: input.role,
        },
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('An active upload already occupies this project role', {
          cause: error,
        });
      }
      throw error;
    }

    const session = await this.loadUploadControlSession(input.id);
    if (!session) {
      throw new RepositoryNotFoundError('Created upload session cannot be read');
    }
    return session;
  }

  async setUploadSessionStatus(
    uploadId: string,
    status: 'CANCELLED' | 'EXPIRED' | 'FAILED' | 'UPLOADING',
    changedAt: Date,
  ): Promise<UploadControlSessionRecord> {
    try {
      await this.client.uploadSession.update({
        data: {
          status,
          ...(status === 'CANCELLED' ? { cancelledAt: changedAt } : {}),
        },
        where: { id: uploadId },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new RepositoryNotFoundError('Upload session does not exist', { cause: error });
      }
      throw error;
    }

    const session = await this.loadUploadControlSession(uploadId);
    if (!session) {
      throw new RepositoryNotFoundError('Upload session does not exist');
    }
    return session;
  }

  async completeUploadControlSession(
    input: CompleteUploadControlSessionParams,
  ): Promise<UploadControlSessionRecord> {
    validateChecksum(input.checksumSha256);
    validateChecksum(input.completionFingerprint);
    if (input.sizeBytes <= 0n) {
      throw new RepositoryValidationError('sizeBytes must be positive');
    }

    await this.client.$transaction(async (transaction) => {
      const locked = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "UploadSession"
        WHERE "id" = ${input.uploadId}::uuid
        FOR UPDATE
      `;
      if (locked.length === 0) {
        throw new RepositoryNotFoundError('Upload session does not exist');
      }

      const upload = await transaction.uploadSession.findUnique({
        include: { asset: { select: assetSelect } },
        where: { id: input.uploadId },
      });
      if (!upload) {
        throw new RepositoryNotFoundError('Upload session does not exist');
      }
      if (upload.status === 'COMPLETED') {
        if (
          !upload.asset ||
          upload.completionFingerprint !== input.completionFingerprint ||
          upload.asset.checksumSha256 !== input.checksumSha256 ||
          upload.asset.sizeBytes !== input.sizeBytes
        ) {
          throw new RepositoryConflictError('Repeated upload completion has different input');
        }
        return;
      }
      if (!['PENDING', 'UPLOADING'].includes(upload.status)) {
        throw new RepositoryConflictError(`Cannot complete an upload in ${upload.status} state`);
      }
      if (upload.expectedBytes !== input.sizeBytes) {
        throw new RepositoryConflictError('Completed object size differs from upload declaration');
      }

      const asset = await transaction.asset.create({
        data: {
          checksumSha256: input.checksumSha256,
          contentType: upload.contentType,
          kind: upload.role,
          objectKey: upload.objectKey,
          sizeBytes: input.sizeBytes,
          uploadSessionId: upload.id,
        },
        select: assetSelect,
      });
      const currentRole = await transaction.projectAsset.findUnique({
        where: { projectId_role: { projectId: upload.projectId, role: upload.role } },
      });
      if (!currentRole) {
        await transaction.projectAsset.create({
          data: { assetId: asset.id, projectId: upload.projectId, role: upload.role },
        });
      } else if (upload.role === 'REFERENCE_VIDEO' && currentRole.rightsWithdrawnAt !== null) {
        await transaction.projectAsset.update({
          data: {
            assetId: asset.id,
            rightsAcknowledgedAt: null,
            rightsBasis: null,
            rightsTermsVersion: null,
            rightsWithdrawnAt: null,
          },
          where: { id: currentRole.id },
        });
      } else {
        throw new RepositoryConflictError(`${upload.role} is already assigned for this project`);
      }

      await transaction.uploadSession.update({
        data: {
          completedAt: new Date(),
          completionFingerprint: input.completionFingerprint,
          status: 'COMPLETED',
        },
        where: { id: upload.id },
      });
    });

    const completed = await this.loadUploadControlSession(input.uploadId);
    if (!completed) {
      throw new RepositoryNotFoundError('Completed upload session cannot be read');
    }
    return completed;
  }

  async confirmUploadReferenceRights(
    uploadId: string,
    rights: Omit<ReferenceRightsRecord, 'withdrawnAt'>,
  ): Promise<UploadControlSessionRecord> {
    const current = await this.loadUploadControlSession(uploadId);
    if (!current || !current.asset) {
      throw new RepositoryNotFoundError('Completed reference upload does not exist');
    }
    if (current.role !== 'REFERENCE_VIDEO' || current.status !== 'COMPLETED') {
      throw new RepositoryConflictError('Rights can only be confirmed for a completed reference');
    }
    if (current.rights) {
      if (
        current.rights.basis === rights.basis &&
        current.rights.termsVersion === rights.termsVersion &&
        current.rights.withdrawnAt === null
      ) {
        return current;
      }
      throw new RepositoryConflictError('Reference rights conflict with the existing attestation');
    }

    try {
      await this.client.$transaction(async (transaction) => {
        await transaction.referenceRightsAttestation.create({
          data: {
            acknowledgedAt: rights.acknowledgedAt,
            assetId: current.asset!.id,
            basis: rights.basis,
            projectId: current.projectId,
            termsVersion: rights.termsVersion,
            uploadSessionId: current.id,
          },
        });
        const update = await transaction.projectAsset.updateMany({
          data: {
            rightsAcknowledgedAt: rights.acknowledgedAt,
            rightsBasis: rights.basis,
            rightsTermsVersion: rights.termsVersion,
          },
          where: {
            assetId: current.asset!.id,
            projectId: current.projectId,
            rightsAcknowledgedAt: null,
            role: 'REFERENCE_VIDEO',
          },
        });
        if (update.count !== 1) {
          throw new RepositoryConflictError('Reference role changed before rights confirmation');
        }
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) {
        throw error;
      }
      const repeated = await this.loadUploadControlSession(uploadId);
      if (
        repeated?.rights?.basis === rights.basis &&
        repeated.rights.termsVersion === rights.termsVersion &&
        repeated.rights.withdrawnAt === null
      ) {
        return repeated;
      }
      throw new RepositoryConflictError('Reference rights confirmation conflicts', {
        cause: error,
      });
    }

    const confirmed = await this.loadUploadControlSession(uploadId);
    if (!confirmed) {
      throw new RepositoryNotFoundError('Confirmed reference upload cannot be read');
    }
    return confirmed;
  }

  async withdrawProjectReference(
    projectId: string,
    withdrawnAt: Date,
  ): Promise<UploadControlSessionRecord | null> {
    const current = await this.getProjectReferenceUpload(projectId);
    if (!current?.asset) {
      return null;
    }

    await this.client.$transaction(async (transaction) => {
      if (current.rights && current.rights.withdrawnAt === null) {
        await transaction.projectAsset.updateMany({
          data: { rightsWithdrawnAt: withdrawnAt },
          where: {
            assetId: current.asset!.id,
            projectId,
            rightsWithdrawnAt: null,
            role: 'REFERENCE_VIDEO',
          },
        });
        await transaction.referenceRightsAttestation.updateMany({
          data: { withdrawnAt },
          where: { uploadSessionId: current.id, withdrawnAt: null },
        });
      } else if (current.rights === null) {
        await transaction.projectAsset.deleteMany({
          where: {
            assetId: current.asset!.id,
            projectId,
            role: 'REFERENCE_VIDEO',
          },
        });
      }
      await transaction.uploadSession.update({
        data: { status: 'WITHDRAWN' },
        where: { id: current.id },
      });
    });

    return this.loadUploadControlSession(current.id);
  }

  async createUploadSession(input: CreateUploadSessionParams): Promise<UploadSessionRecord> {
    if (input.expectedBytes <= 0n) {
      throw new RepositoryValidationError('expectedBytes must be positive');
    }

    const existing = await this.client.uploadSession.findUnique({
      select: uploadSessionSelect,
      where: { objectKey: input.objectKey },
    });
    if (existing) {
      if (existing.projectId !== input.projectId || existing.role !== input.role) {
        throw new RepositoryConflictError('Object key is already owned by another upload');
      }
      return existing;
    }

    try {
      return await this.client.uploadSession.create({
        data: {
          bucket: input.bucket ?? 'gameflow-private',
          contentType: input.contentType,
          expectedBytes: input.expectedBytes,
          expiresAt: input.expiresAt,
          ...(input.id ? { id: input.id } : {}),
          ...(input.multipartId ? { multipartId: input.multipartId } : {}),
          objectKey: input.objectKey,
          originalName: input.originalName,
          projectId: input.projectId,
          role: input.role,
        },
        select: uploadSessionSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Upload session already exists', { cause: error });
      }
      throw error;
    }
  }

  async completeUpload(input: CompleteUploadParams): Promise<AssetRecord> {
    validateChecksum(input.checksumSha256);
    if (input.sizeBytes <= 0n) {
      throw new RepositoryValidationError('sizeBytes must be positive');
    }

    try {
      return await this.client.$transaction(async (transaction) => {
        const upload = await transaction.uploadSession.findUnique({
          include: { asset: { select: assetSelect } },
          where: { id: input.uploadSessionId },
        });
        if (!upload) {
          throw new RepositoryNotFoundError('Upload session does not exist');
        }
        if (upload.asset) {
          return upload.asset;
        }
        if (upload.status === 'CANCELLED' || upload.status === 'EXPIRED') {
          throw new RepositoryConflictError(`Cannot complete an upload in ${upload.status} state`);
        }
        if (upload.role === 'SOURCE_VIDEO' && input.rights) {
          throw new RepositoryValidationError(
            'Rights attestation is only valid for reference video',
          );
        }

        const occupiedRole = await transaction.projectAsset.findUnique({
          where: { projectId_role: { projectId: upload.projectId, role: upload.role } },
        });
        if (occupiedRole) {
          throw new RepositoryConflictError(`${upload.role} is already assigned for this project`);
        }

        const asset = await transaction.asset.create({
          data: {
            checksumSha256: input.checksumSha256,
            contentType: input.contentType,
            kind: input.kind,
            objectKey: upload.objectKey,
            sizeBytes: input.sizeBytes,
            uploadSessionId: upload.id,
          },
          select: assetSelect,
        });
        await transaction.projectAsset.create({
          data: {
            assetId: asset.id,
            projectId: upload.projectId,
            role: upload.role,
            ...(input.rights
              ? {
                  rightsAcknowledgedAt: input.rights.acknowledgedAt,
                  rightsBasis: input.rights.basis,
                  rightsTermsVersion: input.rights.termsVersion,
                }
              : {}),
          },
        });
        await transaction.uploadSession.update({
          data: {
            completedAt: new Date(),
            completionFingerprint: input.checksumSha256,
            status: 'COMPLETED',
          },
          where: { id: upload.id },
        });
        return asset;
      });
    } catch (error) {
      if (error instanceof RepositoryConflictError || error instanceof RepositoryNotFoundError) {
        throw error;
      }
      if (isUniqueConstraintError(error)) {
        throw new RepositoryConflictError('Upload completion conflicts with existing data', {
          cause: error,
        });
      }
      throw error;
    }
  }

  private async loadUploadControlSession(
    uploadId: string,
  ): Promise<UploadControlSessionRecord | null> {
    const session = await this.client.uploadSession.findUnique({
      select: uploadSessionSelect,
      where: { id: uploadId },
    });
    if (!session) {
      return null;
    }
    const asset = await this.client.asset.findUnique({
      select: assetSelect,
      where: { uploadSessionId: uploadId },
    });
    const projectAsset = asset
      ? await this.client.projectAsset.findUnique({
          where: { projectId_assetId: { assetId: asset.id, projectId: session.projectId } },
        })
      : null;
    const rights =
      projectAsset?.rightsBasis &&
      projectAsset.rightsTermsVersion &&
      projectAsset.rightsAcknowledgedAt
        ? {
            acknowledgedAt: projectAsset.rightsAcknowledgedAt,
            basis: projectAsset.rightsBasis,
            termsVersion: projectAsset.rightsTermsVersion,
            withdrawnAt: projectAsset.rightsWithdrawnAt,
          }
        : null;

    return {
      ...toUploadSessionRecord(session),
      asset,
      rights,
    };
  }
}
