-- Bank reconciliation & transfer fee tracking on TreasuryTransaction.
-- Idempotent / additive only. Safe to re-run.

ALTER TABLE "TreasuryTransaction" ADD COLUMN IF NOT EXISTS "feeAmount" DOUBLE PRECISION DEFAULT 0;
ALTER TABLE "TreasuryTransaction" ADD COLUMN IF NOT EXISTS "feeUsd" DOUBLE PRECISION DEFAULT 0;
ALTER TABLE "TreasuryTransaction" ADD COLUMN IF NOT EXISTS "reconciledAt" TIMESTAMP(3);
ALTER TABLE "TreasuryTransaction" ADD COLUMN IF NOT EXISTS "reconciledBy" TEXT;

CREATE INDEX IF NOT EXISTS "TreasuryTx_reconciled_idx" ON "TreasuryTransaction"("businessId", "reconciledAt");
