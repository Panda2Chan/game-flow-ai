ALTER TYPE "UploadSessionStatus" ADD VALUE 'WITHDRAWN';

ALTER TABLE "UploadSession"
  ADD COLUMN "bucket" VARCHAR(63) NOT NULL DEFAULT 'gameflow-private',
  ADD COLUMN "completionFingerprint" CHAR(64);

ALTER TABLE "UploadSession" ALTER COLUMN "bucket" DROP DEFAULT;

CREATE UNIQUE INDEX "UploadSession_one_active_role_per_project_key"
  ON "UploadSession"("projectId", "role")
  WHERE "status" IN ('PENDING', 'UPLOADING', 'COMPLETED');

ALTER TABLE "UploadSession"
  ADD CONSTRAINT "UploadSession_persistence_values_check"
  CHECK (
    "bucket" ~ '^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$'
    AND ("completionFingerprint" IS NULL OR "completionFingerprint" ~ '^[0-9a-f]{64}$')
    AND ("status" <> 'COMPLETED' OR "completionFingerprint" IS NOT NULL)
  );
