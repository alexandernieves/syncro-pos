CREATE TABLE IF NOT EXISTS "ExchangeRateHistory" (
  "id" TEXT NOT NULL,
  "rateUsd" DOUBLE PRECISION NOT NULL,
  "rateEur" DOUBLE PRECISION NOT NULL DEFAULT 1,
  "rateCop" DOUBLE PRECISION,
  "bcvDate" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'BCV',
  "trigger" TEXT NOT NULL DEFAULT 'AUTO',
  "businessId" TEXT,
  "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ExchangeRateHistory_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ExchangeRateHistory_detectedAt_idx"
  ON "ExchangeRateHistory"("detectedAt" DESC);
