--liquibase formatted sql

-- A customer's history knows a chat too (a message by WhatsApp, Teams or the like), beside note, call, meeting and mail
-- (docs/dev/FEATURES.md "Customers"; the sales module's "Record contact").

--changeset worktime:188-customer-note-chat
ALTER TABLE customer_notes DROP CONSTRAINT customer_notes_kind_check;
ALTER TABLE customer_notes ADD CONSTRAINT customer_notes_kind_check CHECK (kind IN ('note', 'call', 'meeting', 'mail', 'chat'));
--rollback ALTER TABLE customer_notes DROP CONSTRAINT customer_notes_kind_check; ALTER TABLE customer_notes ADD CONSTRAINT customer_notes_kind_check CHECK (kind IN ('note', 'call', 'meeting', 'mail'));
