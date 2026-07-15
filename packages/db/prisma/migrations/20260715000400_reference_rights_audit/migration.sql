CREATE TABLE "ReferenceRightsAttestation" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "assetId" UUID NOT NULL,
  "uploadSessionId" UUID NOT NULL,
  "basis" "RightsBasis" NOT NULL,
  "termsVersion" VARCHAR(32) NOT NULL,
  "acknowledgedAt" TIMESTAMP(3) NOT NULL,
  "withdrawnAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ReferenceRightsAttestation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ReferenceRightsAttestation_values_check"
    CHECK (
      btrim("termsVersion") <> ''
      AND ("withdrawnAt" IS NULL OR "withdrawnAt" >= "acknowledgedAt")
    )
);

CREATE UNIQUE INDEX "ReferenceRightsAttestation_uploadSessionId_key"
  ON "ReferenceRightsAttestation"("uploadSessionId");
CREATE INDEX "ReferenceRightsAttestation_projectId_withdrawnAt_idx"
  ON "ReferenceRightsAttestation"("projectId", "withdrawnAt");
CREATE INDEX "ReferenceRightsAttestation_assetId_idx"
  ON "ReferenceRightsAttestation"("assetId");

ALTER TABLE "ReferenceRightsAttestation"
  ADD CONSTRAINT "ReferenceRightsAttestation_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferenceRightsAttestation"
  ADD CONSTRAINT "ReferenceRightsAttestation_assetId_fkey"
  FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ReferenceRightsAttestation"
  ADD CONSTRAINT "ReferenceRightsAttestation_uploadSessionId_fkey"
  FOREIGN KEY ("uploadSessionId") REFERENCES "UploadSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION prevent_rights_attestation_rewrite() RETURNS trigger AS $$
DECLARE
  replacing_with_new_reference boolean;
BEGIN
  replacing_with_new_reference :=
    OLD."role" = 'REFERENCE_VIDEO'
    AND OLD."rightsWithdrawnAt" IS NOT NULL
    AND NEW."assetId" IS DISTINCT FROM OLD."assetId"
    AND NEW."rightsBasis" IS NULL
    AND NEW."rightsTermsVersion" IS NULL
    AND NEW."rightsAcknowledgedAt" IS NULL
    AND NEW."rightsWithdrawnAt" IS NULL;

  IF replacing_with_new_reference THEN
    RETURN NEW;
  END IF;

  IF NEW."projectId" IS DISTINCT FROM OLD."projectId"
    OR NEW."role" IS DISTINCT FROM OLD."role"
    OR NEW."assetId" IS DISTINCT FROM OLD."assetId"
  THEN
    RAISE EXCEPTION 'project asset identity cannot be rewritten' USING ERRCODE = '23514';
  END IF;
  IF OLD."rightsAcknowledgedAt" IS NOT NULL AND (
    NEW."rightsBasis" IS DISTINCT FROM OLD."rightsBasis"
    OR NEW."rightsTermsVersion" IS DISTINCT FROM OLD."rightsTermsVersion"
    OR NEW."rightsAcknowledgedAt" IS DISTINCT FROM OLD."rightsAcknowledgedAt"
  ) THEN
    RAISE EXCEPTION 'rights attestations cannot be rewritten' USING ERRCODE = '23514';
  END IF;
  IF OLD."rightsWithdrawnAt" IS NOT NULL
    AND NEW."rightsWithdrawnAt" IS DISTINCT FROM OLD."rightsWithdrawnAt"
  THEN
    RAISE EXCEPTION 'rights withdrawal cannot be reversed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION prevent_reference_rights_audit_rewrite() RETURNS trigger AS $$
BEGIN
  IF NEW."id" IS DISTINCT FROM OLD."id"
    OR NEW."projectId" IS DISTINCT FROM OLD."projectId"
    OR NEW."assetId" IS DISTINCT FROM OLD."assetId"
    OR NEW."uploadSessionId" IS DISTINCT FROM OLD."uploadSessionId"
    OR NEW."basis" IS DISTINCT FROM OLD."basis"
    OR NEW."termsVersion" IS DISTINCT FROM OLD."termsVersion"
    OR NEW."acknowledgedAt" IS DISTINCT FROM OLD."acknowledgedAt"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    OR (OLD."withdrawnAt" IS NOT NULL AND NEW."withdrawnAt" IS DISTINCT FROM OLD."withdrawnAt")
  THEN
    RAISE EXCEPTION 'reference rights audit rows are immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "ReferenceRightsAttestation_immutable_trigger"
  BEFORE UPDATE ON "ReferenceRightsAttestation"
  FOR EACH ROW EXECUTE FUNCTION prevent_reference_rights_audit_rewrite();
