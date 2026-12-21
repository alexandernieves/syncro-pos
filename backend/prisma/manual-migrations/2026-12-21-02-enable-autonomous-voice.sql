UPDATE "MascotProfile"
SET "settings" = jsonb_set(
  jsonb_set(COALESCE("settings"::jsonb, '{}'::jsonb), '{armVoiceGuard}', 'true'::jsonb, true),
  '{armVoiceGuardMigrated}',
  'true'::jsonb,
  true
)
WHERE NOT (COALESCE("settings"::jsonb, '{}'::jsonb) ? 'armVoiceGuardMigrated');
