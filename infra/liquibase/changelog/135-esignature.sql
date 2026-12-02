--liquibase formatted sql

-- Swiss E-Signature (BYOK: Skribble / DeepSign) organization configuration and signing request tracking.
-- API secrets are encrypted at rest with DOCUMENTS_KEY (organization_esign_keys.sealed_secret).

--changeset worktime:135-esignature
CREATE TABLE organization_esign_keys (
    organization_id   UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
    provider          VARCHAR(32) NOT NULL CHECK (provider IN ('skribble', 'deepsign')),
    api_user          VARCHAR(200),
    base_url          VARCHAR(500),
    signature_quality VARCHAR(16) NOT NULL DEFAULT 'FES' CHECK (signature_quality IN ('FES', 'QES')),
    webhook_secret    VARCHAR(128) NOT NULL,
    sealed_secret     TEXT NOT NULL,
    key_id            VARCHAR(64) NOT NULL,
    key_hint          VARCHAR(16),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_by        UUID REFERENCES users(id) ON DELETE SET NULL
);

CREATE TABLE esign_requests (
    id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id      UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    source_table         VARCHAR(64) NOT NULL CHECK (source_table IN ('personnel_documents', 'cases.assessments')),
    source_id            UUID NOT NULL,
    provider             VARCHAR(32) NOT NULL CHECK (provider IN ('skribble', 'deepsign')),
    quality              VARCHAR(16) NOT NULL CHECK (quality IN ('FES', 'QES')),
    external_id          VARCHAR(200),
    signing_url          TEXT,
    signer_email         VARCHAR(320) NOT NULL,
    signer_name          VARCHAR(200) NOT NULL,
    title                VARCHAR(300) NOT NULL,
    status               VARCHAR(32) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'signed', 'declined', 'cancelled', 'expired')),
    signed_document_id   UUID REFERENCES documents(id) ON DELETE SET NULL,
    requested_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at         TIMESTAMPTZ
);

CREATE INDEX idx_esign_requests_source
    ON esign_requests (organization_id, source_table, source_id, created_at DESC);
CREATE INDEX idx_esign_requests_external
    ON esign_requests (external_id) WHERE external_id IS NOT NULL;
--rollback DROP TABLE esign_requests;
--rollback DROP TABLE organization_esign_keys;
