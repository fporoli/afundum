--liquibase formatted sql

-- KI-Clients (MCP), step 1: the OAuth 2.1 authorization server through which a person connects their own AI client
-- (Claude, ChatGPT, Copilot, ...) to one organization (docs/dev/AI.md "MCP"; mcp-oauth.controller.ts).
-- - mcp_clients: a client as it registered itself (RFC 7591, public clients with PKCE): its name and the addresses it
--   may be sent back to; a registration nobody connected expires (`expires_at`, null once someone did).
-- - mcp_requests: an authorization request waiting for the person's consent in the app (10 minutes).
-- - mcp_grants: a person's consent for one client and one organization, reading or also writing; `last_used_at` for
--   the lists in Security and Organization settings.
-- - mcp_codes, mcp_tokens: the authorization codes and the access and refresh tokens, only their SHA-256; a token
--   carries the password stamp it was issued for (`pv`), so a new password ends it like a session.
-- The organization's own switch is `organizations.settings.mcp` ('read' | 'write'; missing: off).
-- Only additions.

--changeset worktime:218-mcp-oauth
CREATE TABLE mcp_clients (
    id             UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    name           VARCHAR(100)  NOT NULL,
    redirect_uris  TEXT[]        NOT NULL,
    expires_at     TIMESTAMPTZ
);

CREATE TABLE mcp_requests (
    id              VARCHAR(64)   PRIMARY KEY,
    client_id       UUID          NOT NULL REFERENCES mcp_clients(id) ON DELETE CASCADE,
    redirect_uri    TEXT          NOT NULL,
    code_challenge  VARCHAR(128)  NOT NULL,
    state           VARCHAR(500),
    expires_at      TIMESTAMPTZ   NOT NULL
);

CREATE TABLE mcp_grants (
    id               UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id        UUID         NOT NULL REFERENCES mcp_clients(id) ON DELETE CASCADE,
    user_id          UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id  UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    write            BOOLEAN      NOT NULL DEFAULT false,
    last_used_at     TIMESTAMPTZ,
    UNIQUE (client_id, user_id, organization_id)
);
CREATE INDEX idx_mcp_grants_user ON mcp_grants (user_id);
CREATE INDEX idx_mcp_grants_org ON mcp_grants (organization_id);

CREATE TABLE mcp_codes (
    hash            VARCHAR(64)   PRIMARY KEY,
    grant_id        UUID          NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    redirect_uri    TEXT          NOT NULL,
    code_challenge  VARCHAR(128)  NOT NULL,
    expires_at      TIMESTAMPTZ   NOT NULL
);

CREATE TABLE mcp_tokens (
    hash        VARCHAR(64)  PRIMARY KEY,
    grant_id    UUID         NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    kind        VARCHAR(10)  NOT NULL CHECK (kind IN ('access', 'refresh')),
    pv          VARCHAR(64)  NOT NULL,
    used        BOOLEAN      NOT NULL DEFAULT false,
    expires_at  TIMESTAMPTZ  NOT NULL
);
CREATE INDEX idx_mcp_tokens_grant ON mcp_tokens (grant_id);

SELECT org_isolation('mcp_grants');
SELECT org_isolation_via('mcp_codes', 'grant_id', 'mcp_grants');
SELECT org_isolation_via('mcp_tokens', 'grant_id', 'mcp_grants');
--rollback DROP TABLE IF EXISTS mcp_tokens; DROP TABLE IF EXISTS mcp_codes; DROP TABLE IF EXISTS mcp_grants; DROP TABLE IF EXISTS mcp_requests; DROP TABLE IF EXISTS mcp_clients;
