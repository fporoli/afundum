--liquibase formatted sql

-- Private notes, end to end (the core's vault, docs/VAULT.md): `private` notes keep their text only in `sealed`, an
-- envelope made in the author's browser with a key only the author holds (object `notes.note`); `text` stays ''.
-- A private note is never shared or mailed.

--changeset notes:004-private
ALTER TABLE notes.notes ADD COLUMN private BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE notes.notes ADD COLUMN sealed JSONB;
ALTER TABLE notes.notes ADD CONSTRAINT notes_private_unshared CHECK (NOT private OR (shared_with = '{}' AND text = ''));
--rollback ALTER TABLE notes.notes DROP CONSTRAINT notes_private_unshared; ALTER TABLE notes.notes DROP COLUMN sealed; ALTER TABLE notes.notes DROP COLUMN private;

--changeset notes:004-drop-note-keys-trigger splitStatements:false
-- A private note deleted takes its key along (the core table has no foreign key to a module's table).
CREATE FUNCTION notes.drop_note_keys() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.private THEN
    DELETE FROM public.vault_object_keys WHERE object_kind = 'notes.note' AND object_id = OLD.id;
  END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER trg_notes_drop_keys AFTER DELETE ON notes.notes FOR EACH ROW EXECUTE FUNCTION notes.drop_note_keys();
--rollback DROP TRIGGER trg_notes_drop_keys ON notes.notes; DROP FUNCTION notes.drop_note_keys();
