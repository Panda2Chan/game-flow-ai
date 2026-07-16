ALTER TABLE "JobDispatch"
  ADD COLUMN "dispatchAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "claimOwner" VARCHAR(128),
  ADD COLUMN "claimExpiresAt" TIMESTAMP(3);

DROP INDEX "JobDispatch_status_availableAt_idx";

CREATE INDEX "JobDispatch_status_availableAt_claimExpiresAt_idx"
  ON "JobDispatch"("status", "availableAt", "claimExpiresAt");

ALTER TABLE "JobDispatch"
  ADD CONSTRAINT "JobDispatch_claim_check"
  CHECK (
    "dispatchAttempts" >= 0
    AND (("claimOwner" IS NULL AND "claimExpiresAt" IS NULL)
      OR ("claimOwner" IS NOT NULL AND "claimExpiresAt" IS NOT NULL))
    AND ("status" <> 'DISPATCHED' OR ("dispatchedAt" IS NOT NULL AND "claimOwner" IS NULL))
  );
