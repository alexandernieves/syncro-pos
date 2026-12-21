CREATE TABLE IF NOT EXISTS "VoiceProfile" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "userId" TEXT,
  "label" TEXT NOT NULL,
  "samples" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "centroid" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "sampleCount" INTEGER NOT NULL DEFAULT 0,
  "enabled" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VoiceProfile_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "VoiceProfile_businessId_enabled_idx"
  ON "VoiceProfile"("businessId", "enabled");

CREATE INDEX IF NOT EXISTS "VoiceProfile_userId_idx"
  ON "VoiceProfile"("userId");
