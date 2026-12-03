--liquibase formatted sql

-- A list's edit dialog can have its own width (Admin settings -> static data, the field "Dialog width" under the
-- description): static_data.dialog_width in pixels, 320 to 1600 (`cleanDialogWidth` in
-- packages/shared/src/staticData.ts); NULL keeps the dialog's own width. Absence types start at 800; an
-- organization's copy of a list keeps the width it copied and can change it.

--changeset worktime:156-static-data-dialog-width
ALTER TABLE static_data ADD COLUMN dialog_width INTEGER
  CONSTRAINT static_data_dialog_width_check CHECK (dialog_width BETWEEN 320 AND 1600);

UPDATE static_data SET dialog_width = 800
WHERE organization_id IS NULL AND entity = 'absences' AND enum_name = 'absence_type' AND dialog_width IS NULL;
