UPDATE "MascotProfile"
SET "settings" = jsonb_set(
  jsonb_set(COALESCE("settings"::jsonb, '{}'::jsonb), '{armVoice}', '"custom_nubi"'::jsonb, true),
  '{armVoiceDc0746Migrated}',
  'true'::jsonb,
  true
)
WHERE NOT (COALESCE("settings"::jsonb, '{}'::jsonb) ? 'armVoiceDc0746Migrated');
