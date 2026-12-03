--liquibase formatted sql

-- A customer's own files (docs/dev/FEATURES.md "Customers", the Files tab of its overview): a contract, an offer, a
-- letter, uploaded by whoever sees customers. The file itself is a `documents` row (encrypted at rest, read through
-- DocumentsService); this table says whose it is. When was it added: the document's `created_at`. Deleting the
-- customer deletes its files (customers.controller.ts removes the documents first).

--changeset worktime:158-customer-documents
CREATE TABLE customer_documents (
    id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id     UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    customer_id         UUID NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    document_id         UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    title               TEXT CHECK (title IS NULL OR char_length(title) <= 200),
    uploaded_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX idx_customer_documents_customer ON customer_documents (customer_id);
CREATE INDEX idx_customer_documents_org ON customer_documents (organization_id);
--rollback DROP TABLE customer_documents;
