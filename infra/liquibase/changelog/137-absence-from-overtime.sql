--liquibase formatted sql

-- An absence type may be taken from the overtime balance (`fromOvertime`, e.g. compensation): the day's target stays,
-- so the day off uses up overtime instead of being credited like vacation (packages/shared/src/worktime.ts dayTarget).
-- The property is described for Admin settings -> static data (global list static_data/properties, changeset 101),
-- and compensation gets it in the global absence types and in every organization's copy that has not set it.

--changeset worktime:137-absence-from-overtime
UPDATE static_data
SET "values" = "values" || '{"absences.absence_type.fromOvertime": {"type": "checkbox", "sort": "3"}}'::jsonb,
    translation = jsonb_build_object(
      'en', coalesce(translation->'en', '{}'::jsonb) || '{"absences.absence_type.fromOvertime": "taken from overtime"}'::jsonb,
      'de', coalesce(translation->'de', '{}'::jsonb) || '{"absences.absence_type.fromOvertime": "von den Überstunden"}'::jsonb,
      'fr', coalesce(translation->'fr', '{}'::jsonb) || '{"absences.absence_type.fromOvertime": "sur les heures supplémentaires"}'::jsonb,
      'it', coalesce(translation->'it', '{}'::jsonb) || '{"absences.absence_type.fromOvertime": "dalle ore supplementari"}'::jsonb
    ) || (translation - 'en' - 'de' - 'fr' - 'it')
WHERE organization_id IS NULL AND entity = 'static_data' AND enum_name = 'properties';

UPDATE static_data
SET "values" = jsonb_set("values", '{compensation,fromOvertime}', 'true'::jsonb)
WHERE entity = 'absences' AND enum_name = 'absence_type'
  AND jsonb_typeof("values"->'compensation') = 'object'
  AND NOT jsonb_exists("values"->'compensation', 'fromOvertime');
--rollback UPDATE static_data SET "values" = jsonb_set("values", '{compensation}', ("values"->'compensation') - 'fromOvertime') WHERE entity = 'absences' AND enum_name = 'absence_type' AND jsonb_typeof("values"->'compensation') = 'object';
--rollback UPDATE static_data SET "values" = "values" - 'absences.absence_type.fromOvertime' WHERE organization_id IS NULL AND entity = 'static_data' AND enum_name = 'properties';
