-- CreateEnum
CREATE TYPE "AssetRole" AS ENUM ('SOURCE_VIDEO', 'REFERENCE_VIDEO');

-- CreateEnum
CREATE TYPE "RightsBasis" AS ENUM ('OWNED', 'LICENSED', 'PUBLIC_DOMAIN', 'OTHER_AUTHORIZED');

-- CreateEnum
CREATE TYPE "UploadSessionStatus" AS ENUM ('PENDING', 'UPLOADING', 'COMPLETED', 'CANCELLED', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('QUARANTINED', 'VALIDATING', 'READY', 'REJECTED', 'DELETED');

-- CreateEnum
CREATE TYPE "PipelineRunStatus" AS ENUM ('PENDING', 'RUNNING', 'PARTIALLY_SUCCEEDED', 'SUCCEEDED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "StageRunStatus" AS ENUM ('PENDING', 'QUEUED', 'RUNNING', 'RETRY_WAIT', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "DispatchStatus" AS ENUM ('PENDING', 'DISPATCHED', 'FAILED');

-- CreateEnum
CREATE TYPE "VariantStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED', 'BLOCKED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExportStatus" AS ENUM ('PENDING', 'RENDERING', 'QUALITY_CHECKING', 'READY', 'QUALITY_FAILED', 'BLOCKED', 'FAILED');

-- CreateEnum
CREATE TYPE "OriginalityDecision" AS ENUM ('PASS', 'REWRITE_REQUIRED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "Platform" AS ENUM ('DOUYIN', 'KUAISHOU', 'BILIBILI', 'XIAOHONGSHU', 'WECHAT_CHANNELS');

-- CreateEnum
CREATE TYPE "GenerationKind" AS ENUM ('TRANSCRIPTION', 'HIGHLIGHT_ANALYSIS', 'REFERENCE_STYLE', 'SCRIPT', 'ORIGINALITY_REWRITE', 'SPEECH', 'SUBTITLE_ALIGNMENT', 'TITLE', 'COVER_BACKGROUND');

-- CreateTable
CREATE TABLE "Project" (
    "id" UUID NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "configJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UploadSession" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "role" "AssetRole" NOT NULL,
    "status" "UploadSessionStatus" NOT NULL DEFAULT 'PENDING',
    "originalName" VARCHAR(255) NOT NULL,
    "contentType" VARCHAR(100) NOT NULL,
    "expectedBytes" BIGINT NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "multipartId" VARCHAR(512),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UploadSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" UUID NOT NULL,
    "uploadSessionId" UUID,
    "status" "AssetStatus" NOT NULL DEFAULT 'QUARANTINED',
    "kind" VARCHAR(64) NOT NULL,
    "objectKey" VARCHAR(512) NOT NULL,
    "contentType" VARCHAR(100) NOT NULL,
    "sizeBytes" BIGINT NOT NULL,
    "checksumSha256" CHAR(64) NOT NULL,
    "durationMs" INTEGER,
    "width" INTEGER,
    "height" INTEGER,
    "frameRateNumerator" INTEGER,
    "frameRateDenominator" INTEGER,
    "videoCodec" VARCHAR(64),
    "audioCodec" VARCHAR(64),
    "pixelFormat" VARCHAR(64),
    "toolVersion" VARCHAR(128),
    "metadataJson" JSONB,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectAsset" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "role" "AssetRole" NOT NULL,
    "rightsBasis" "RightsBasis",
    "rightsTermsVersion" VARCHAR(32),
    "rightsAcknowledgedAt" TIMESTAMP(3),
    "rightsWithdrawnAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetDependency" (
    "parentAssetId" UUID NOT NULL,
    "childAssetId" UUID NOT NULL,
    "purpose" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AssetDependency_pkey" PRIMARY KEY ("parentAssetId","childAssetId","purpose")
);

-- CreateTable
CREATE TABLE "PipelineRun" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "status" "PipelineRunStatus" NOT NULL DEFAULT 'PENDING',
    "pipelineVersion" VARCHAR(32) NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "configSnapshotJson" JSONB NOT NULL,
    "referenceStyleProfileId" UUID,
    "cancelRequestedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PipelineRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageRun" (
    "id" UUID NOT NULL,
    "pipelineRunId" UUID NOT NULL,
    "stageKey" VARCHAR(96) NOT NULL,
    "stageVersion" VARCHAR(32) NOT NULL,
    "scopeType" VARCHAR(32) NOT NULL,
    "scopeId" VARCHAR(128) NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "status" "StageRunStatus" NOT NULL DEFAULT 'PENDING',
    "resultJson" JSONB,
    "errorJson" JSONB,
    "leaseOwner" VARCHAR(128),
    "leaseExpiresAt" TIMESTAMP(3),
    "heartbeatAt" TIMESTAMP(3),
    "queuedAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StageRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StageRunDependency" (
    "stageRunId" UUID NOT NULL,
    "dependsOnStageRunId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StageRunDependency_pkey" PRIMARY KEY ("stageRunId","dependsOnStageRunId")
);

-- CreateTable
CREATE TABLE "JobDispatch" (
    "id" UUID NOT NULL,
    "stageRunId" UUID NOT NULL,
    "attempt" INTEGER NOT NULL,
    "queueName" VARCHAR(64) NOT NULL,
    "jobId" VARCHAR(256) NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "status" "DispatchStatus" NOT NULL DEFAULT 'PENDING',
    "availableAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "dispatchedAt" TIMESTAMP(3),
    "lastError" VARCHAR(500),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JobDispatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PipelineEvent" (
    "id" BIGSERIAL NOT NULL,
    "pipelineRunId" UUID NOT NULL,
    "stageRunId" UUID,
    "type" VARCHAR(96) NOT NULL,
    "payloadJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PipelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Highlight" (
    "id" UUID NOT NULL,
    "pipelineRunId" UUID NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "evidenceJson" JSONB NOT NULL,
    "rank" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Highlight_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Clip" (
    "id" UUID NOT NULL,
    "assetId" UUID NOT NULL,
    "sourceAssetId" UUID NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Clip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Variant" (
    "id" UUID NOT NULL,
    "pipelineRunId" UUID NOT NULL,
    "highlightId" UUID NOT NULL,
    "clipId" UUID,
    "targetDurationSeconds" INTEGER NOT NULL,
    "scriptStyle" VARCHAR(32) NOT NULL,
    "status" "VariantStatus" NOT NULL DEFAULT 'PENDING',
    "scriptJson" JSONB,
    "voiceAssetId" UUID,
    "subtitleAssetId" UUID,
    "coverAssetId" UUID,
    "failureJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Variant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlatformPackage" (
    "id" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "platform" "Platform" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlatformPackage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Generation" (
    "id" UUID NOT NULL,
    "pipelineRunId" UUID NOT NULL,
    "stageRunId" UUID,
    "kind" "GenerationKind" NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "modelId" VARCHAR(128) NOT NULL,
    "promptVersionId" UUID,
    "inputHash" CHAR(64) NOT NULL,
    "requestMetadataJson" JSONB NOT NULL,
    "responseMetadataJson" JSONB NOT NULL,
    "usageJson" JSONB,
    "costUsd" DECIMAL(12,6),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Generation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Export" (
    "id" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "assetId" UUID,
    "status" "ExportStatus" NOT NULL DEFAULT 'PENDING',
    "qualityReportJson" JSONB,
    "lineageReportJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Export_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptTemplate" (
    "id" UUID NOT NULL,
    "key" VARCHAR(96) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "variableSchema" JSONB NOT NULL,
    "activeVersionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PromptTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PromptVersion" (
    "id" UUID NOT NULL,
    "promptTemplateId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "checksumSha256" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "activatedAt" TIMESTAMP(3),
    "deactivatedAt" TIMESTAMP(3),

    CONSTRAINT "PromptVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceStyleProfile" (
    "id" UUID NOT NULL,
    "referenceAssetId" UUID NOT NULL,
    "schemaVersion" VARCHAR(32) NOT NULL,
    "analyzerVersion" VARCHAR(32) NOT NULL,
    "version" INTEGER NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "profileJson" JSONB NOT NULL,
    "confidenceJson" JSONB NOT NULL,
    "supportedTraitsJson" JSONB NOT NULL,
    "ignoredTraitsJson" JSONB NOT NULL,
    "promptVersionId" UUID,
    "generationId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "ReferenceStyleProfile_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReferenceStyleEvidence" (
    "id" UUID NOT NULL,
    "profileId" UUID NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "startMs" INTEGER NOT NULL,
    "endMs" INTEGER NOT NULL,
    "descriptor" VARCHAR(500) NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "sourceFingerprint" CHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReferenceStyleEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OriginalityAssessment" (
    "id" UUID NOT NULL,
    "variantId" UUID NOT NULL,
    "referenceAssetId" UUID NOT NULL,
    "inputHash" CHAR(64) NOT NULL,
    "checkerVersion" VARCHAR(32) NOT NULL,
    "decision" "OriginalityDecision" NOT NULL,
    "textOverlapJson" JSONB NOT NULL,
    "semanticRiskJson" JSONB NOT NULL,
    "provenanceRiskJson" JSONB NOT NULL,
    "voiceRiskJson" JSONB NOT NULL,
    "reasonsJson" JSONB NOT NULL,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OriginalityAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Project_idempotencyKey_key" ON "Project"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Project_createdAt_idx" ON "Project"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "UploadSession_objectKey_key" ON "UploadSession"("objectKey");

-- CreateIndex
CREATE UNIQUE INDEX "UploadSession_multipartId_key" ON "UploadSession"("multipartId");

-- CreateIndex
CREATE INDEX "UploadSession_projectId_role_status_idx" ON "UploadSession"("projectId", "role", "status");

-- CreateIndex
CREATE INDEX "UploadSession_expiresAt_status_idx" ON "UploadSession"("expiresAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_uploadSessionId_key" ON "Asset"("uploadSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_objectKey_key" ON "Asset"("objectKey");

-- CreateIndex
CREATE INDEX "Asset_checksumSha256_idx" ON "Asset"("checksumSha256");

-- CreateIndex
CREATE INDEX "Asset_expiresAt_deletedAt_idx" ON "Asset"("expiresAt", "deletedAt");

-- CreateIndex
CREATE INDEX "ProjectAsset_assetId_idx" ON "ProjectAsset"("assetId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectAsset_projectId_role_key" ON "ProjectAsset"("projectId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectAsset_projectId_assetId_key" ON "ProjectAsset"("projectId", "assetId");

-- CreateIndex
CREATE INDEX "AssetDependency_childAssetId_idx" ON "AssetDependency"("childAssetId");

-- CreateIndex
CREATE INDEX "PipelineRun_status_updatedAt_idx" ON "PipelineRun"("status", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PipelineRun_projectId_idempotencyKey_key" ON "PipelineRun"("projectId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "StageRun_status_nextAttemptAt_idx" ON "StageRun"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "StageRun_leaseExpiresAt_status_idx" ON "StageRun"("leaseExpiresAt", "status");

-- CreateIndex
CREATE UNIQUE INDEX "StageRun_pipelineRunId_stageKey_stageVersion_scopeType_scop_key" ON "StageRun"("pipelineRunId", "stageKey", "stageVersion", "scopeType", "scopeId", "inputHash", "attempt");

-- CreateIndex
CREATE INDEX "StageRunDependency_dependsOnStageRunId_idx" ON "StageRunDependency"("dependsOnStageRunId");

-- CreateIndex
CREATE UNIQUE INDEX "JobDispatch_jobId_key" ON "JobDispatch"("jobId");

-- CreateIndex
CREATE INDEX "JobDispatch_status_availableAt_idx" ON "JobDispatch"("status", "availableAt");

-- CreateIndex
CREATE UNIQUE INDEX "JobDispatch_stageRunId_attempt_key" ON "JobDispatch"("stageRunId", "attempt");

-- CreateIndex
CREATE INDEX "PipelineEvent_pipelineRunId_id_idx" ON "PipelineEvent"("pipelineRunId", "id");

-- CreateIndex
CREATE INDEX "Highlight_pipelineRunId_score_idx" ON "Highlight"("pipelineRunId", "score");

-- CreateIndex
CREATE UNIQUE INDEX "Highlight_pipelineRunId_rank_key" ON "Highlight"("pipelineRunId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "Clip_assetId_key" ON "Clip"("assetId");

-- CreateIndex
CREATE INDEX "Clip_sourceAssetId_idx" ON "Clip"("sourceAssetId");

-- CreateIndex
CREATE UNIQUE INDEX "Clip_sourceAssetId_startMs_endMs_key" ON "Clip"("sourceAssetId", "startMs", "endMs");

-- CreateIndex
CREATE INDEX "Variant_pipelineRunId_status_idx" ON "Variant"("pipelineRunId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Variant_pipelineRunId_highlightId_targetDurationSeconds_scr_key" ON "Variant"("pipelineRunId", "highlightId", "targetDurationSeconds", "scriptStyle");

-- CreateIndex
CREATE UNIQUE INDEX "PlatformPackage_variantId_platform_key" ON "PlatformPackage"("variantId", "platform");

-- CreateIndex
CREATE INDEX "Generation_pipelineRunId_kind_idx" ON "Generation"("pipelineRunId", "kind");

-- CreateIndex
CREATE INDEX "Generation_inputHash_idx" ON "Generation"("inputHash");

-- CreateIndex
CREATE UNIQUE INDEX "Export_assetId_key" ON "Export"("assetId");

-- CreateIndex
CREATE INDEX "Export_status_idx" ON "Export"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Export_variantId_key" ON "Export"("variantId");

-- CreateIndex
CREATE UNIQUE INDEX "PromptTemplate_key_key" ON "PromptTemplate"("key");

-- CreateIndex
CREATE UNIQUE INDEX "PromptTemplate_activeVersionId_key" ON "PromptTemplate"("activeVersionId");

-- CreateIndex
CREATE INDEX "PromptVersion_promptTemplateId_activatedAt_idx" ON "PromptVersion"("promptTemplateId", "activatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "PromptVersion_promptTemplateId_version_key" ON "PromptVersion"("promptTemplateId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceStyleProfile_generationId_key" ON "ReferenceStyleProfile"("generationId");

-- CreateIndex
CREATE INDEX "ReferenceStyleProfile_deletedAt_idx" ON "ReferenceStyleProfile"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceStyleProfile_referenceAssetId_inputHash_key" ON "ReferenceStyleProfile"("referenceAssetId", "inputHash");

-- CreateIndex
CREATE UNIQUE INDEX "ReferenceStyleProfile_referenceAssetId_version_key" ON "ReferenceStyleProfile"("referenceAssetId", "version");

-- CreateIndex
CREATE INDEX "ReferenceStyleEvidence_profileId_category_idx" ON "ReferenceStyleEvidence"("profileId", "category");

-- CreateIndex
CREATE INDEX "OriginalityAssessment_referenceAssetId_createdAt_idx" ON "OriginalityAssessment"("referenceAssetId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OriginalityAssessment_variantId_inputHash_attempt_key" ON "OriginalityAssessment"("variantId", "inputHash", "attempt");

-- AddForeignKey
ALTER TABLE "UploadSession" ADD CONSTRAINT "UploadSession_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_uploadSessionId_fkey" FOREIGN KEY ("uploadSessionId") REFERENCES "UploadSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAsset" ADD CONSTRAINT "ProjectAsset_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectAsset" ADD CONSTRAINT "ProjectAsset_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDependency" ADD CONSTRAINT "AssetDependency_parentAssetId_fkey" FOREIGN KEY ("parentAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetDependency" ADD CONSTRAINT "AssetDependency_childAssetId_fkey" FOREIGN KEY ("childAssetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineRun" ADD CONSTRAINT "PipelineRun_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineRun" ADD CONSTRAINT "PipelineRun_referenceStyleProfileId_fkey" FOREIGN KEY ("referenceStyleProfileId") REFERENCES "ReferenceStyleProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRun" ADD CONSTRAINT "StageRun_pipelineRunId_fkey" FOREIGN KEY ("pipelineRunId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRunDependency" ADD CONSTRAINT "StageRunDependency_stageRunId_fkey" FOREIGN KEY ("stageRunId") REFERENCES "StageRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StageRunDependency" ADD CONSTRAINT "StageRunDependency_dependsOnStageRunId_fkey" FOREIGN KEY ("dependsOnStageRunId") REFERENCES "StageRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobDispatch" ADD CONSTRAINT "JobDispatch_stageRunId_fkey" FOREIGN KEY ("stageRunId") REFERENCES "StageRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineEvent" ADD CONSTRAINT "PipelineEvent_pipelineRunId_fkey" FOREIGN KEY ("pipelineRunId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PipelineEvent" ADD CONSTRAINT "PipelineEvent_stageRunId_fkey" FOREIGN KEY ("stageRunId") REFERENCES "StageRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Highlight" ADD CONSTRAINT "Highlight_pipelineRunId_fkey" FOREIGN KEY ("pipelineRunId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Clip" ADD CONSTRAINT "Clip_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Clip" ADD CONSTRAINT "Clip_sourceAssetId_fkey" FOREIGN KEY ("sourceAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_pipelineRunId_fkey" FOREIGN KEY ("pipelineRunId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_highlightId_fkey" FOREIGN KEY ("highlightId") REFERENCES "Highlight"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_clipId_fkey" FOREIGN KEY ("clipId") REFERENCES "Clip"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_voiceAssetId_fkey" FOREIGN KEY ("voiceAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_subtitleAssetId_fkey" FOREIGN KEY ("subtitleAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Variant" ADD CONSTRAINT "Variant_coverAssetId_fkey" FOREIGN KEY ("coverAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlatformPackage" ADD CONSTRAINT "PlatformPackage_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Generation" ADD CONSTRAINT "Generation_pipelineRunId_fkey" FOREIGN KEY ("pipelineRunId") REFERENCES "PipelineRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Generation" ADD CONSTRAINT "Generation_stageRunId_fkey" FOREIGN KEY ("stageRunId") REFERENCES "StageRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Generation" ADD CONSTRAINT "Generation_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "PromptVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Export" ADD CONSTRAINT "Export_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptTemplate" ADD CONSTRAINT "PromptTemplate_activeVersionId_fkey" FOREIGN KEY ("activeVersionId") REFERENCES "PromptVersion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PromptVersion" ADD CONSTRAINT "PromptVersion_promptTemplateId_fkey" FOREIGN KEY ("promptTemplateId") REFERENCES "PromptTemplate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceStyleProfile" ADD CONSTRAINT "ReferenceStyleProfile_referenceAssetId_fkey" FOREIGN KEY ("referenceAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceStyleProfile" ADD CONSTRAINT "ReferenceStyleProfile_promptVersionId_fkey" FOREIGN KEY ("promptVersionId") REFERENCES "PromptVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceStyleProfile" ADD CONSTRAINT "ReferenceStyleProfile_generationId_fkey" FOREIGN KEY ("generationId") REFERENCES "Generation"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReferenceStyleEvidence" ADD CONSTRAINT "ReferenceStyleEvidence_profileId_fkey" FOREIGN KEY ("profileId") REFERENCES "ReferenceStyleProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OriginalityAssessment" ADD CONSTRAINT "OriginalityAssessment_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "Variant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OriginalityAssessment" ADD CONSTRAINT "OriginalityAssessment_referenceAssetId_fkey" FOREIGN KEY ("referenceAssetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Domain checks that Prisma schema syntax cannot express.
ALTER TABLE "Project"
  ADD CONSTRAINT "Project_nonempty_fields_check"
  CHECK (btrim("name") <> '' AND btrim("idempotencyKey") <> '' AND jsonb_typeof("configJson") = 'object');

ALTER TABLE "UploadSession"
  ADD CONSTRAINT "UploadSession_size_and_time_check"
  CHECK (
    "expectedBytes" > 0
    AND "expiresAt" > "createdAt"
    AND ("completedAt" IS NULL OR "completedAt" >= "createdAt")
    AND ("cancelledAt" IS NULL OR "cancelledAt" >= "createdAt")
    AND NOT ("completedAt" IS NOT NULL AND "cancelledAt" IS NOT NULL)
    AND ("status" <> 'COMPLETED' OR "completedAt" IS NOT NULL)
    AND ("status" <> 'CANCELLED' OR "cancelledAt" IS NOT NULL)
  );

ALTER TABLE "Asset"
  ADD CONSTRAINT "Asset_media_values_check"
  CHECK (
    "sizeBytes" > 0
    AND "checksumSha256" ~ '^[0-9a-f]{64}$'
    AND ("durationMs" IS NULL OR "durationMs" >= 0)
    AND ("width" IS NULL OR "width" > 0)
    AND ("height" IS NULL OR "height" > 0)
    AND ("frameRateNumerator" IS NULL OR "frameRateNumerator" > 0)
    AND ("frameRateDenominator" IS NULL OR "frameRateDenominator" > 0)
  );

ALTER TABLE "ProjectAsset"
  ADD CONSTRAINT "ProjectAsset_rights_check"
  CHECK (
    (
      "role" = 'SOURCE_VIDEO'
      AND "rightsBasis" IS NULL
      AND "rightsTermsVersion" IS NULL
      AND "rightsAcknowledgedAt" IS NULL
      AND "rightsWithdrawnAt" IS NULL
    )
    OR
    (
      "role" = 'REFERENCE_VIDEO'
      AND (
        (
          "rightsBasis" IS NULL
          AND "rightsTermsVersion" IS NULL
          AND "rightsAcknowledgedAt" IS NULL
          AND "rightsWithdrawnAt" IS NULL
        )
        OR
        (
          "rightsBasis" IS NOT NULL
          AND "rightsTermsVersion" IS NOT NULL
          AND btrim("rightsTermsVersion") <> ''
          AND "rightsAcknowledgedAt" IS NOT NULL
          AND ("rightsWithdrawnAt" IS NULL OR "rightsWithdrawnAt" >= "rightsAcknowledgedAt")
        )
      )
    )
  );

ALTER TABLE "AssetDependency"
  ADD CONSTRAINT "AssetDependency_not_self_check"
  CHECK ("parentAssetId" <> "childAssetId");

ALTER TABLE "PipelineRun"
  ADD CONSTRAINT "PipelineRun_values_check"
  CHECK (
    btrim("pipelineVersion") <> ''
    AND btrim("idempotencyKey") <> ''
    AND jsonb_typeof("configSnapshotJson") = 'object'
    AND ("startedAt" IS NULL OR "startedAt" >= "createdAt")
    AND ("completedAt" IS NULL OR "completedAt" >= COALESCE("startedAt", "createdAt"))
    AND ("cancelRequestedAt" IS NULL OR "cancelRequestedAt" >= "createdAt")
  );

ALTER TABLE "StageRun"
  ADD CONSTRAINT "StageRun_attempt_and_hash_check"
  CHECK (
    "attempt" >= 1
    AND "inputHash" ~ '^[0-9a-f]{64}$'
    AND ("queuedAt" IS NULL OR "queuedAt" >= "createdAt")
    AND ("startedAt" IS NULL OR "startedAt" >= "createdAt")
    AND ("completedAt" IS NULL OR "completedAt" >= COALESCE("startedAt", "createdAt"))
    AND ("heartbeatAt" IS NULL OR "startedAt" IS NOT NULL)
    AND ("leaseExpiresAt" IS NULL OR "leaseOwner" IS NOT NULL)
  );

ALTER TABLE "StageRunDependency"
  ADD CONSTRAINT "StageRunDependency_not_self_check"
  CHECK ("stageRunId" <> "dependsOnStageRunId");

ALTER TABLE "JobDispatch"
  ADD CONSTRAINT "JobDispatch_attempt_and_job_id_check"
  CHECK (
    "attempt" >= 1
    AND "jobId" = "stageRunId"::text || ':' || "attempt"::text
    AND ("status" <> 'DISPATCHED' OR "dispatchedAt" IS NOT NULL)
  );

ALTER TABLE "Highlight"
  ADD CONSTRAINT "Highlight_range_score_rank_check"
  CHECK ("startMs" >= 0 AND "endMs" > "startMs" AND "score" >= 0 AND "score" <= 1 AND "rank" >= 1);

ALTER TABLE "Clip"
  ADD CONSTRAINT "Clip_range_check"
  CHECK ("startMs" >= 0 AND "endMs" > "startMs" AND "assetId" <> "sourceAssetId");

ALTER TABLE "Variant"
  ADD CONSTRAINT "Variant_duration_check"
  CHECK ("targetDurationSeconds" IN (15, 30, 45, 60) AND btrim("scriptStyle") <> '');

ALTER TABLE "PlatformPackage"
  ADD CONSTRAINT "PlatformPackage_title_check"
  CHECK (btrim("title") <> '');

ALTER TABLE "Generation"
  ADD CONSTRAINT "Generation_audit_values_check"
  CHECK (
    "inputHash" ~ '^[0-9a-f]{64}$'
    AND btrim("provider") <> ''
    AND btrim("modelId") <> ''
    AND jsonb_typeof("requestMetadataJson") = 'object'
    AND jsonb_typeof("responseMetadataJson") = 'object'
    AND ("costUsd" IS NULL OR "costUsd" >= 0)
  );

ALTER TABLE "PromptTemplate"
  ADD CONSTRAINT "PromptTemplate_values_check"
  CHECK (btrim("key") <> '' AND jsonb_typeof("variableSchema") = 'object');

ALTER TABLE "PromptVersion"
  ADD CONSTRAINT "PromptVersion_values_check"
  CHECK (
    "version" >= 1
    AND btrim("content") <> ''
    AND "checksumSha256" ~ '^[0-9a-f]{64}$'
    AND ("deactivatedAt" IS NULL OR "activatedAt" IS NOT NULL)
    AND ("deactivatedAt" IS NULL OR "deactivatedAt" >= "activatedAt")
  );

CREATE UNIQUE INDEX "PromptVersion_one_active_per_template_key"
  ON "PromptVersion"("promptTemplateId")
  WHERE "activatedAt" IS NOT NULL AND "deactivatedAt" IS NULL;

ALTER TABLE "ReferenceStyleProfile"
  ADD CONSTRAINT "ReferenceStyleProfile_values_check"
  CHECK (
    "version" >= 1
    AND "inputHash" ~ '^[0-9a-f]{64}$'
    AND jsonb_typeof("profileJson") = 'object'
    AND jsonb_typeof("confidenceJson") = 'object'
  );

ALTER TABLE "ReferenceStyleEvidence"
  ADD CONSTRAINT "ReferenceStyleEvidence_values_check"
  CHECK (
    "startMs" >= 0
    AND "endMs" > "startMs"
    AND "confidence" >= 0
    AND "confidence" <= 1
    AND btrim("descriptor") <> ''
    AND ("sourceFingerprint" IS NULL OR "sourceFingerprint" ~ '^[0-9a-f]{64}$')
  );

ALTER TABLE "OriginalityAssessment"
  ADD CONSTRAINT "OriginalityAssessment_values_check"
  CHECK ("attempt" >= 1 AND "inputHash" ~ '^[0-9a-f]{64}$' AND btrim("checkerVersion") <> '');

-- The active prompt pointer must reference a version owned by the same template.
CREATE FUNCTION enforce_active_prompt_version_owner() RETURNS trigger AS $$
BEGIN
  IF NEW."activeVersionId" IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM "PromptVersion"
    WHERE "id" = NEW."activeVersionId"
      AND "promptTemplateId" = NEW."id"
  ) THEN
    RAISE EXCEPTION 'active prompt version must belong to its template' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PromptTemplate_active_version_owner_trigger"
  BEFORE INSERT OR UPDATE OF "activeVersionId" ON "PromptTemplate"
  FOR EACH ROW EXECUTE FUNCTION enforce_active_prompt_version_owner();

-- Immutable audit/version rows can only be superseded, never rewritten.
CREATE FUNCTION prevent_prompt_version_rewrite() RETURNS trigger AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."promptTemplateId" IS DISTINCT FROM OLD."promptTemplateId"
    OR NEW."version" IS DISTINCT FROM OLD."version"
    OR NEW."content" IS DISTINCT FROM OLD."content"
    OR NEW."checksumSha256" IS DISTINCT FROM OLD."checksumSha256"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION 'prompt versions are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PromptVersion_immutable_trigger"
  BEFORE UPDATE ON "PromptVersion"
  FOR EACH ROW EXECUTE FUNCTION prevent_prompt_version_rewrite();

CREATE FUNCTION prevent_pipeline_snapshot_rewrite() RETURNS trigger AS $$
BEGIN
  IF NEW."projectId" IS DISTINCT FROM OLD."projectId"
    OR NEW."pipelineVersion" IS DISTINCT FROM OLD."pipelineVersion"
    OR NEW."idempotencyKey" IS DISTINCT FROM OLD."idempotencyKey"
    OR NEW."configSnapshotJson" IS DISTINCT FROM OLD."configSnapshotJson"
    OR NEW."referenceStyleProfileId" IS DISTINCT FROM OLD."referenceStyleProfileId"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION 'pipeline configuration snapshots are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "PipelineRun_snapshot_immutable_trigger"
  BEFORE UPDATE ON "PipelineRun"
  FOR EACH ROW EXECUTE FUNCTION prevent_pipeline_snapshot_rewrite();

CREATE FUNCTION prevent_reference_profile_rewrite() RETURNS trigger AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."referenceAssetId" IS DISTINCT FROM OLD."referenceAssetId"
    OR NEW."schemaVersion" IS DISTINCT FROM OLD."schemaVersion"
    OR NEW."analyzerVersion" IS DISTINCT FROM OLD."analyzerVersion"
    OR NEW."version" IS DISTINCT FROM OLD."version"
    OR NEW."inputHash" IS DISTINCT FROM OLD."inputHash"
    OR NEW."profileJson" IS DISTINCT FROM OLD."profileJson"
    OR NEW."confidenceJson" IS DISTINCT FROM OLD."confidenceJson"
    OR NEW."supportedTraitsJson" IS DISTINCT FROM OLD."supportedTraitsJson"
    OR NEW."ignoredTraitsJson" IS DISTINCT FROM OLD."ignoredTraitsJson"
    OR NEW."promptVersionId" IS DISTINCT FROM OLD."promptVersionId"
    OR NEW."generationId" IS DISTINCT FROM OLD."generationId"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION 'reference style profiles are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReferenceStyleProfile_immutable_trigger"
  BEFORE UPDATE ON "ReferenceStyleProfile"
  FOR EACH ROW EXECUTE FUNCTION prevent_reference_profile_rewrite();

CREATE FUNCTION prevent_immutable_audit_update() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME USING ERRCODE = '23514';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReferenceStyleEvidence_immutable_trigger"
  BEFORE UPDATE ON "ReferenceStyleEvidence"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_update();

CREATE TRIGGER "Generation_immutable_trigger"
  BEFORE UPDATE ON "Generation"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_update();

CREATE TRIGGER "OriginalityAssessment_immutable_trigger"
  BEFORE UPDATE ON "OriginalityAssessment"
  FOR EACH ROW EXECUTE FUNCTION prevent_immutable_audit_update();

CREATE FUNCTION prevent_rights_attestation_rewrite() RETURNS trigger AS $$
BEGIN
  IF OLD."rightsAcknowledgedAt" IS NOT NULL AND (
    NEW."rightsBasis" IS DISTINCT FROM OLD."rightsBasis"
    OR NEW."rightsTermsVersion" IS DISTINCT FROM OLD."rightsTermsVersion"
    OR NEW."rightsAcknowledgedAt" IS DISTINCT FROM OLD."rightsAcknowledgedAt"
  ) THEN
    RAISE EXCEPTION 'rights attestations cannot be rewritten' USING ERRCODE = '23514';
  END IF;
  IF OLD."rightsWithdrawnAt" IS NOT NULL AND NEW."rightsWithdrawnAt" IS DISTINCT FROM OLD."rightsWithdrawnAt" THEN
    RAISE EXCEPTION 'rights withdrawal cannot be reversed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ProjectAsset_rights_immutable_trigger"
  BEFORE UPDATE ON "ProjectAsset"
  FOR EACH ROW EXECUTE FUNCTION prevent_rights_attestation_rewrite();
