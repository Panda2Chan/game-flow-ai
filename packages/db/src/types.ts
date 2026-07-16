export type JsonPrimitive = boolean | number | string | null;
export type JsonValue =
  JsonPrimitive | readonly JsonValue[] | { readonly [key: string]: JsonValue };

export type AssetRole = 'REFERENCE_VIDEO' | 'SOURCE_VIDEO';
export type RightsBasis = 'LICENSED' | 'OTHER_AUTHORIZED' | 'OWNED' | 'PUBLIC_DOMAIN';

export type ProjectRecord = {
  config: JsonValue;
  createdAt: Date;
  id: string;
  idempotencyKey: string;
  name: string;
  updatedAt: Date;
};

export type UploadSessionRecord = {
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
  role: AssetRole;
  status: 'CANCELLED' | 'COMPLETED' | 'EXPIRED' | 'FAILED' | 'PENDING' | 'UPLOADING' | 'WITHDRAWN';
};

export type AssetRecord = {
  checksumSha256: string;
  contentType: string;
  id: string;
  kind: string;
  objectKey: string;
  sizeBytes: bigint;
  status: 'DELETED' | 'QUARANTINED' | 'READY' | 'REJECTED' | 'VALIDATING';
  uploadSessionId: string | null;
};

export type CreateProjectParams = {
  config: JsonValue;
  idempotencyKey: string;
  name: string;
};

export type ProjectCursor = {
  createdAt: Date;
  id: string;
};

export type ProjectPage = {
  items: ProjectRecord[];
  nextCursor: ProjectCursor | null;
};

export type CreateUploadSessionParams = {
  bucket?: string;
  contentType: string;
  expectedBytes: bigint;
  expiresAt: Date;
  id?: string;
  multipartId?: string;
  objectKey: string;
  originalName: string;
  projectId: string;
  role: AssetRole;
};

export type ReferenceRightsRecord = {
  acknowledgedAt: Date;
  basis: RightsBasis;
  termsVersion: string;
  withdrawnAt: Date | null;
};

export type UploadControlSessionRecord = UploadSessionRecord & {
  asset: AssetRecord | null;
  rights: ReferenceRightsRecord | null;
};

export type CreateUploadControlSessionParams = {
  bucket: string;
  contentType: string;
  expectedBytes: bigint;
  expiresAt: Date;
  id: string;
  multipartId: string;
  objectKey: string;
  originalName: string;
  projectId: string;
  role: AssetRole;
};

export type CompleteUploadControlSessionParams = {
  checksumSha256: string;
  completionFingerprint: string;
  sizeBytes: bigint;
  uploadId: string;
};

export type CompleteUploadParams = {
  checksumSha256: string;
  contentType: string;
  kind: string;
  rights?: {
    acknowledgedAt: Date;
    basis: RightsBasis;
    termsVersion: string;
  };
  sizeBytes: bigint;
  uploadSessionId: string;
};

export type PipelineRunRecord = {
  configSnapshot: JsonValue;
  createdAt: Date;
  id: string;
  idempotencyKey: string;
  pipelineVersion: string;
  projectId: string;
  status: 'CANCELLED' | 'FAILED' | 'PARTIALLY_SUCCEEDED' | 'PENDING' | 'RUNNING' | 'SUCCEEDED';
};

export type StageRunRecord = {
  attempt: number;
  id: string;
  inputHash: string;
  pipelineRunId: string;
  scopeId: string;
  scopeType: string;
  stageKey: string;
  stageVersion: string;
  status:
    | 'CANCELLED'
    | 'FAILED'
    | 'PENDING'
    | 'QUEUED'
    | 'RETRY_WAIT'
    | 'RUNNING'
    | 'SKIPPED'
    | 'SUCCEEDED';
};

export type StageRunResultRecord = StageRunRecord & {
  completedAt: Date | null;
  createdAt: Date;
  error: JsonValue | null;
  result: JsonValue | null;
};

export type PipelineRunDetailRecord = {
  run: PipelineRunRecord;
  stages: StageRunResultRecord[];
};

export type CoordinatedStageRecord = StageRunResultRecord & {
  configSnapshot: JsonValue;
  projectId: string;
};

export type JobDispatchRecord = {
  availableAt: Date;
  attempt: number;
  claimExpiresAt: Date | null;
  claimOwner: string | null;
  dispatchAttempts: number;
  id: string;
  jobId: string;
  lastError: string | null;
  queueName: string;
  stageRunId: string;
  status: 'DISPATCHED' | 'FAILED' | 'PENDING';
};

export type CreatePipelineRunParams = {
  configSnapshot: JsonValue;
  idempotencyKey: string;
  pipelineVersion: string;
  projectId: string;
  referenceStyleProfileId?: string;
};

export type CreateStageRunParams = {
  attempt: number;
  inputHash: string;
  pipelineRunId: string;
  scopeId: string;
  scopeType: string;
  stageKey: string;
  stageVersion: string;
};

export type CreateStageRunDependencyParams = {
  dependsOnStageRunId: string;
  stageRunId: string;
};

export type StageRunWithDependenciesRecord = {
  dependencies: StageRunRecord[];
  stage: StageRunRecord;
};

export type QueueStageRunWithDispatchParams = {
  eventType: string;
  payload: JsonValue;
  queueName: string;
  stageRunId: string;
};

export type TransitionStageRunParams = {
  eventType: string;
  expectedStatus: StageRunRecord['status'];
  nextStatus: StageRunRecord['status'];
  occurredAt: Date;
  stageRunId: string;
};

export type UpdatePipelineRunStatusParams = {
  occurredAt: Date;
  pipelineRunId: string;
  status: PipelineRunRecord['status'];
};

export type CreateJobDispatchParams = {
  attempt: number;
  payload: JsonValue;
  queueName: string;
  stageRunId: string;
};

export type CreateStageWithDispatchParams = {
  availableAt?: Date;
  eventType: string;
  payload: JsonValue;
  queueName: string;
  stage: CreateStageRunParams;
};

export type StageWithDispatchRecord = {
  dispatch: JobDispatchRecord;
  stage: StageRunRecord;
};

export type StageLeaseRecord = StageRunRecord & {
  heartbeatAt: Date;
  leaseExpiresAt: Date;
  leaseOwner: string;
};

export type ClaimStageRunParams = {
  leaseDurationMs: number;
  now: Date;
  stageRunId: string;
  workerId: string;
};

export type HeartbeatStageRunParams = ClaimStageRunParams;

export type CompleteStageRunParams = {
  now: Date;
  result: JsonValue;
  stageRunId: string;
  workerId: string;
};

export type FailStageRunParams = {
  error: JsonValue;
  now: Date;
  stageRunId: string;
  workerId: string;
};

export type ClaimedJobDispatchRecord = JobDispatchRecord & {
  claimExpiresAt: Date;
  claimOwner: string;
  jobName: string;
  payload: JsonValue;
  pipelineRunId: string;
  scopeId: string;
  scopeType: string;
  stageVersion: string;
};

export type ClaimPendingDispatchesParams = {
  claimOwner: string;
  leaseDurationMs: number;
  limit: number;
  now: Date;
};

export type MarkDispatchSucceededParams = {
  claimOwner: string;
  dispatchId: string;
  dispatchedAt: Date;
};

export type MarkDispatchFailedParams = {
  claimOwner: string;
  dispatchId: string;
  error: string;
  nextAttemptAt: Date;
};

export type VariantStatus =
  'BLOCKED' | 'CANCELLED' | 'FAILED' | 'PENDING' | 'RUNNING' | 'SUCCEEDED';

export type HighlightRecord = {
  endMs: number;
  id: string;
  pipelineRunId: string;
  rank: number;
  score: number;
  startMs: number;
};

export type VariantRecord = {
  highlightId: string;
  id: string;
  pipelineRunId: string;
  scriptStyle: string;
  status: VariantStatus;
  targetDurationSeconds: number;
};

export type CreateHighlightParams = {
  endMs: number;
  evidence: JsonValue;
  pipelineRunId: string;
  rank: number;
  reason: string;
  score: number;
  startMs: number;
};

export type CreateVariantParams = {
  highlightId: string;
  pipelineRunId: string;
  scriptStyle: string;
  targetDurationSeconds: 15 | 30 | 45 | 60;
};

export type PromptTemplateRecord = {
  activeVersionId: string | null;
  description: string;
  id: string;
  key: string;
  variableSchema: JsonValue;
};

export type PromptVersionRecord = {
  activatedAt: Date | null;
  checksumSha256: string;
  content: string;
  createdAt: Date;
  deactivatedAt: Date | null;
  id: string;
  promptTemplateId: string;
  version: number;
};

export type GenerationKind =
  | 'COVER_BACKGROUND'
  | 'HIGHLIGHT_ANALYSIS'
  | 'ORIGINALITY_REWRITE'
  | 'REFERENCE_STYLE'
  | 'SCRIPT'
  | 'SPEECH'
  | 'SUBTITLE_ALIGNMENT'
  | 'TITLE'
  | 'TRANSCRIPTION';

export type GenerationAuditRecord = {
  id: string;
  inputHash: string;
  kind: GenerationKind;
  modelId: string;
  pipelineRunId: string;
  promptVersion: PromptVersionRecord | null;
  provider: string;
};

export type RecordGenerationParams = {
  inputHash: string;
  kind: GenerationKind;
  modelId: string;
  pipelineRunId: string;
  promptVersionId?: string;
  provider: string;
  requestMetadata: JsonValue;
  responseMetadata: JsonValue;
  stageRunId?: string;
  usage?: JsonValue;
};

export type ReferenceStyleEvidenceInput = {
  category: string;
  confidence: number;
  descriptor: string;
  endMs: number;
  sourceFingerprint?: string;
  startMs: number;
};

export type ReferenceStyleProfileRecord = {
  analyzerVersion: string;
  id: string;
  inputHash: string;
  referenceAssetId: string;
  schemaVersion: string;
  version: number;
};

export type CreateReferenceStyleProfileParams = {
  analyzerVersion: string;
  confidence: JsonValue;
  evidence: ReferenceStyleEvidenceInput[];
  generationId?: string;
  ignoredTraits: JsonValue;
  inputHash: string;
  profile: JsonValue;
  promptVersionId?: string;
  referenceAssetId: string;
  schemaVersion: string;
  supportedTraits: JsonValue;
  version: number;
};

export type OriginalityAssessmentRecord = {
  attempt: number;
  checkerVersion: string;
  decision: 'BLOCKED' | 'PASS' | 'REWRITE_REQUIRED';
  id: string;
  referenceAssetId: string;
  variantId: string;
};

export type CreateOriginalityAssessmentParams = {
  attempt: number;
  checkerVersion: string;
  decision: OriginalityAssessmentRecord['decision'];
  inputHash: string;
  provenanceRisk: JsonValue;
  reasons: JsonValue;
  referenceAssetId: string;
  semanticRisk: JsonValue;
  textOverlap: JsonValue;
  variantId: string;
  voiceRisk: JsonValue;
};
