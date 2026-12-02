--liquibase formatted sql

-- A customer's details as a CRM keeps them (docs/dev/FEATURES.md "Customers"): its number in the organization (assigned
-- on creation, the next free one; existing customers numbered in alphabetical order), its category (a customer, a
-- prospect, a supplier or a partner), website, VAT number (UID) and commercial register number, whom of the
-- organization it deals with (`owner_user_id`) and remarks. Its history (`customer_notes`): notes, calls, meetings
-- and mails, each on a day, optionally about one of its projects, written by someone of the organization.

--changeset worktime:143-customer-details
ALTER TABLE customers
    ADD COLUMN number          INTEGER CHECK (number IS NULL OR number > 0),
    ADD COLUMN category        TEXT NOT NULL DEFAULT 'customer' CHECK (category IN ('customer', 'prospect', 'supplier', 'partner')),
    ADD COLUMN website         TEXT CHECK (website IS NULL OR char_length(website) <= 200),
    ADD COLUMN vat_number      TEXT CHECK (vat_number IS NULL OR char_length(vat_number) <= 40),
    ADD COLUMN register_number TEXT CHECK (register_number IS NULL OR char_length(register_number) <= 40),
    ADD COLUMN owner_user_id   UUID REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN notes           TEXT CHECK (notes IS NULL OR char_length(notes) <= 2000);

UPDATE customers c SET number = n.rn
FROM (SELECT id, row_number() OVER (PARTITION BY organization_id ORDER BY lower(name), id) AS rn FROM customers) n
WHERE n.id = c.id;

CREATE UNIQUE INDEX uq_customers_org_number ON customers (organization_id, number) WHERE number IS NOT NULL;

CREATE TABLE customer_notes (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id     UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    project_id      UUID REFERENCES projects(id) ON DELETE SET NULL,
    kind            TEXT NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'call', 'meeting', 'mail')),
    happened_on     DATE NOT NULL,
    subject         TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 200),
    body            TEXT CHECK (body IS NULL OR char_length(body) <= 5000),
    author_user_id  UUID REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_customer_notes_customer ON customer_notes (customer_id, happened_on DESC);
CREATE INDEX idx_customer_notes_org ON customer_notes (organization_id);
--rollback DROP TABLE customer_notes; DROP INDEX uq_customers_org_number; ALTER TABLE customers DROP COLUMN notes, DROP COLUMN owner_user_id, DROP COLUMN register_number, DROP COLUMN vat_number, DROP COLUMN website, DROP COLUMN category, DROP COLUMN number;
