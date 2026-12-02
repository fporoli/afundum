--liquibase formatted sql

-- The global absence types (every organization without its own copy, Acme and the demo companies among them) as the
-- operator set them up for a demo company: special leave with its usual days (death, marriage, moving, recruitment),
-- "other" as time off taken from overtime (a doctor's visit), and the four languages. Merged into the row, so values
-- an operator added under Super Admin -> Default lists stay; organizations with their own copy keep theirs.
-- Paternity leave is two weeks (Art. 329g CO, EO since 2021).

--changeset worktime:139-absence-types-template
UPDATE static_data
SET "values" = "values" || '{
      "vacation": {}, "sickness": {"approval": false}, "accident": {"approval": false}, "compensation": {"fromOvertime": true},
      "other": {"fromOvertime": true}, "other_paid": {}, "military_service": {}, "school": {}, "maternity": {}, "paternity": {},
      "marriage": {}, "death": {}, "moving": {}, "unpaid_leave": {"unpaid": true}}'::jsonb,
    translation = jsonb_build_object(
      'de', COALESCE(translation -> 'de', '{}'::jsonb) || '{
        "vacation": "Ferien", "sickness": "Krankheit", "accident": "Unfall", "compensation": "Kompensation",
        "other": "Sonstiges (Arztbesuch …) aus Überstunden", "other_paid": "Andere bezahlt (Rekrutierung: 3 Tage)",
        "military_service": "Militärdienst", "school": "Schule / Ausbildung", "maternity": "Mutterschaftsurlaub (14 Wochen)",
        "paternity": "Vaterschaftsurlaub (2 Wochen)", "marriage": "Hochzeit (1–3 Tage)", "death": "Todesfall (1–3 Tage)",
        "moving": "Umzug (1–2 Tage)", "unpaid_leave": "Unbezahlter Urlaub"}'::jsonb,
      'en', COALESCE(translation -> 'en', '{}'::jsonb) || '{
        "vacation": "Vacation", "sickness": "Sickness", "accident": "Accident", "compensation": "Compensation",
        "other": "Other (doctor …) from overtime", "other_paid": "Other paid (recruitment: 3 days)",
        "military_service": "Military service", "school": "School / education", "maternity": "Maternity leave (14 weeks)",
        "paternity": "Paternity leave (2 weeks)", "marriage": "Marriage (1–3 days)", "death": "Death in the family (1–3 days)",
        "moving": "Moving (1–2 days)", "unpaid_leave": "Unpaid leave"}'::jsonb,
      'fr', COALESCE(translation -> 'fr', '{}'::jsonb) || '{
        "vacation": "Vacances", "sickness": "Maladie", "accident": "Accident", "compensation": "Compensation",
        "other": "Autre (médecin …) sur les heures supplémentaires", "other_paid": "Autre payé (recrutement : 3 jours)",
        "military_service": "Service militaire", "school": "École / formation", "maternity": "Congé de maternité (14 semaines)",
        "paternity": "Congé de paternité (2 semaines)", "marriage": "Mariage (1–3 jours)", "death": "Décès (1–3 jours)",
        "moving": "Déménagement (1–2 jours)", "unpaid_leave": "Congé non payé"}'::jsonb,
      'it', COALESCE(translation -> 'it', '{}'::jsonb) || '{
        "vacation": "Vacanza", "sickness": "Malattia", "accident": "Infortunio", "compensation": "Compensazione",
        "other": "Altro (medico …) dalle ore straordinarie", "other_paid": "Altro retribuito (reclutamento: 3 giorni)",
        "military_service": "Servizio militare", "school": "Scuola / formazione", "maternity": "Congedo di maternità (14 settimane)",
        "paternity": "Congedo di paternità (2 settimane)", "marriage": "Matrimonio (1–3 giorni)", "death": "Decesso (1–3 giorni)",
        "moving": "Trasloco (1–2 giorni)", "unpaid_leave": "Congedo non retribuito"}'::jsonb)
WHERE organization_id IS NULL AND entity = 'absences' AND enum_name = 'absence_type';
