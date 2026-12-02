--liquibase formatted sql

-- An absence type may earn no overtime on its days (`noOvertime`, e.g. sickness): what is worked beyond the day's
-- target is forfeited, so a half day sick at 8 h with 6:30 worked counts 8 h, not 10:30 (packages/shared/src/worktime.ts
-- creditedAttendance). The property is described for Admin settings -> static data (static_data/properties, 101);
-- sickness and accident get it in the global absence types. Organizations with their own copy decide for themselves.

--changeset worktime:140-absence-no-overtime
UPDATE static_data
SET "values" = "values" || '{"absences.absence_type.noOvertime": {"type": "checkbox", "sort": "4"}}'::jsonb,
    translation = jsonb_build_object(
      'en', coalesce(translation->'en', '{}'::jsonb) || '{"absences.absence_type.noOvertime": "no overtime that day"}'::jsonb,
      'de', coalesce(translation->'de', '{}'::jsonb) || '{"absences.absence_type.noOvertime": "keine Überstunden an dem Tag"}'::jsonb,
      'fr', coalesce(translation->'fr', '{}'::jsonb) || '{"absences.absence_type.noOvertime": "pas d’heures supplémentaires ce jour-là"}'::jsonb,
      'it', coalesce(translation->'it', '{}'::jsonb) || '{"absences.absence_type.noOvertime": "nessuna ora supplementare quel giorno"}'::jsonb
    ) || (translation - 'en' - 'de' - 'fr' - 'it')
WHERE organization_id IS NULL AND entity = 'static_data' AND enum_name = 'properties';

UPDATE static_data
SET "values" = "values"
  || CASE WHEN jsonb_typeof("values"->'sickness') = 'object' AND NOT jsonb_exists("values"->'sickness', 'noOvertime')
       THEN jsonb_build_object('sickness', ("values"->'sickness') || '{"noOvertime": true}'::jsonb) ELSE '{}'::jsonb END
  || CASE WHEN jsonb_typeof("values"->'accident') = 'object' AND NOT jsonb_exists("values"->'accident', 'noOvertime')
       THEN jsonb_build_object('accident', ("values"->'accident') || '{"noOvertime": true}'::jsonb) ELSE '{}'::jsonb END
WHERE organization_id IS NULL AND entity = 'absences' AND enum_name = 'absence_type';
--rollback UPDATE static_data SET "values" = jsonb_set(jsonb_set("values", '{sickness}', ("values"->'sickness') - 'noOvertime'), '{accident}', ("values"->'accident') - 'noOvertime') WHERE organization_id IS NULL AND entity = 'absences' AND enum_name = 'absence_type';
--rollback UPDATE static_data SET "values" = "values" - 'absences.absence_type.noOvertime' WHERE organization_id IS NULL AND entity = 'static_data' AND enum_name = 'properties';
