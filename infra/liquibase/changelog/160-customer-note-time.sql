--liquibase formatted sql

-- A customer's history entry may have its time of day (the organization's, as its day `happened_on`): a mail a module
-- sent, a reply it read, a call someone noted with its time. Entries without one stay on their day only.

--changeset worktime:160-customer-note-time
ALTER TABLE customer_notes ADD COLUMN happened_time TIME;
--rollback ALTER TABLE customer_notes DROP COLUMN happened_time;
