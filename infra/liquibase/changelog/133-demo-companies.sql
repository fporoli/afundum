--liquibase formatted sql

-- The demo instance's pool of demo companies (docs/dev/DEMO_DATA.md "Demo companies", apps/api/src/demo-pool.service.ts):
-- each visitor gets a company of their own (BlueBird9), built ahead through the API's services; a company unused for
-- three days is removed and a new one built. `building`: being built (no organization yet), `free`: ready to hand
-- out, `claimed`: a visitor's. The times are the pool's own bookkeeping (real time, never the business clock).

--changeset worktime:133-demo-companies
CREATE TABLE demo_companies (
    id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name            TEXT NOT NULL UNIQUE CHECK (name ~ '^[A-Za-z]+[0-9]$'),
    organization_id UUID UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
    status          TEXT NOT NULL CHECK (status IN ('building', 'free', 'claimed')),
    created_at      TIMESTAMPTZ NOT NULL,
    claimed_at      TIMESTAMPTZ,
    last_used_at    TIMESTAMPTZ
);
CREATE INDEX idx_demo_companies_status ON demo_companies (status, created_at);
--rollback DROP TABLE demo_companies;
