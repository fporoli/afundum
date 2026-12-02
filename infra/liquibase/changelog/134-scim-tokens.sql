--liquibase formatted sql

-- Organization-scoped SCIM 2.0 bearer tokens (RFC 7643/7644 provisioning from Microsoft Entra ID / Okta).
-- Only SHA-256 token hashes are stored; plaintext bearer tokens are shown once at creation.

--changeset worktime:134-scim-tokens
CREATE TABLE scim_tokens (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id    UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name               VARCHAR(100) NOT NULL,
    token_hash         VARCHAR(128) NOT NULL UNIQUE,
    token_prefix       VARCHAR(24) NOT NULL,
    created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_used_at       TIMESTAMPTZ,
    revoked_at         TIMESTAMPTZ
);
CREATE INDEX idx_scim_tokens_org ON scim_tokens (organization_id, created_at DESC);
--rollback DROP TABLE scim_tokens;
