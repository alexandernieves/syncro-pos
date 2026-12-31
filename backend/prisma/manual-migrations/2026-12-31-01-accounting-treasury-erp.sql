-- Operational Accounting Overhaul: Treasury accounts/transactions, Monthly Period Close,
-- and fiscal metadata on AccountingEntry, FinanceMovement, SupplierInvoice & SupplierPayment.
-- Idempotent / additive only. Safe to re-run.

ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "businessId" TEXT;
ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "currency" TEXT DEFAULT 'USD';
ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "amountCurrency" DOUBLE PRECISION;
ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "exchangeRate" DOUBLE PRECISION DEFAULT 1;
ALTER TABLE "AccountingEntry" ADD COLUMN IF NOT EXISTS "nature" TEXT;

ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "treasuryAccountId" TEXT;
ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "supplierId" TEXT;
ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "invoiceNumber" TEXT;
ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "controlNumber" TEXT;
ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "taxBaseUsd" DOUBLE PRECISION;
ALTER TABLE "FinanceMovement" ADD COLUMN IF NOT EXISTS "taxAmountUsd" DOUBLE PRECISION;

ALTER TABLE "SupplierInvoice" ADD COLUMN IF NOT EXISTS "invoiceNumber" TEXT;
ALTER TABLE "SupplierInvoice" ADD COLUMN IF NOT EXISTS "controlNumber" TEXT;
ALTER TABLE "SupplierInvoice" ADD COLUMN IF NOT EXISTS "receiptUrl" TEXT;
ALTER TABLE "SupplierInvoice" ADD COLUMN IF NOT EXISTS "notes" TEXT;

ALTER TABLE "SupplierPayment" ADD COLUMN IF NOT EXISTS "treasuryAccountId" TEXT;
ALTER TABLE "SupplierPayment" ADD COLUMN IF NOT EXISTS "branchId" TEXT;
ALTER TABLE "SupplierPayment" ADD COLUMN IF NOT EXISTS "currency" TEXT DEFAULT 'USD';
ALTER TABLE "SupplierPayment" ADD COLUMN IF NOT EXISTS "amountCurrency" DOUBLE PRECISION;
ALTER TABLE "SupplierPayment" ADD COLUMN IF NOT EXISTS "exchangeRate" DOUBLE PRECISION DEFAULT 1;

CREATE TABLE IF NOT EXISTS "TreasuryAccount" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'BANK',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "openingBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "currentBalance" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "defaultForMethod" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TreasuryAccount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TreasuryAccount_business_idx" ON "TreasuryAccount"("businessId", "isActive");

DO $$ BEGIN
  ALTER TABLE "TreasuryAccount" ADD CONSTRAINT "TreasuryAccount_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "TreasuryAccount" ADD CONSTRAINT "TreasuryAccount_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "TreasuryTransaction" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "accountId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "amountUsd" DOUBLE PRECISION NOT NULL,
    "amountCurrency" DOUBLE PRECISION NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "exchangeRate" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "category" TEXT,
    "referenceId" TEXT,
    "transferGroupId" TEXT,
    "description" TEXT NOT NULL,
    "userId" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TreasuryTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "TreasuryTx_business_date_idx" ON "TreasuryTransaction"("businessId", "occurredAt");
CREATE INDEX IF NOT EXISTS "TreasuryTx_account_date_idx" ON "TreasuryTransaction"("accountId", "occurredAt");
CREATE INDEX IF NOT EXISTS "TreasuryTx_transfer_idx" ON "TreasuryTransaction"("transferGroupId");

DO $$ BEGIN
  ALTER TABLE "TreasuryTransaction" ADD CONSTRAINT "TreasuryTx_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "TreasuryTransaction" ADD CONSTRAINT "TreasuryTx_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "TreasuryTransaction" ADD CONSTRAINT "TreasuryTx_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "TreasuryAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "AccountingPeriodClose" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "branchId" TEXT,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "periodKey" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'CLOSED',
    "closedById" TEXT NOT NULL,
    "closedByName" TEXT,
    "notes" TEXT,
    "reopenedBy" TEXT,
    "reopenReason" TEXT,
    "reopenedAt" TIMESTAMP(3),
    "snapshot" JSONB,
    "closedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AccountingPeriodClose_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "AccountingPeriodClose_biz_key" ON "AccountingPeriodClose"("businessId", "periodKey");

DO $$ BEGIN
  ALTER TABLE "AccountingPeriodClose" ADD CONSTRAINT "AccountingPeriodClose_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
