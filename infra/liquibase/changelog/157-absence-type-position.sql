--liquibase formatted sql

-- Absence types get a position (static_data/properties "absences.absence_type.sort", Admin settings -> static data):
-- the absence page's picker lists them by it, those without one after them, then by label (`orderedKeys` in
-- packages/shared/src/staticData.ts). The key is added to the global row; what operators added stays.

--changeset worktime:157-absence-type-position
UPDATE static_data
SET "values" = "values" || '{"absences.absence_type.sort": {"type": "text", "pattern": "[0-9]{1,3}", "sort": "9"}}'::jsonb,
    translation = COALESCE(translation, '{}'::jsonb)
      || jsonb_build_object(
        'en', COALESCE(translation->'en', '{}'::jsonb) || '{"absences.absence_type.sort": "Position"}'::jsonb,
        'de', COALESCE(translation->'de', '{}'::jsonb) || '{"absences.absence_type.sort": "Position"}'::jsonb,
        'fr', COALESCE(translation->'fr', '{}'::jsonb) || '{"absences.absence_type.sort": "Position"}'::jsonb,
        'it', COALESCE(translation->'it', '{}'::jsonb) || '{"absences.absence_type.sort": "Posizione"}'::jsonb)
WHERE organization_id IS NULL AND entity = 'static_data' AND enum_name = 'properties';
