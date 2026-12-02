--liquibase formatted sql

-- Organization settings -> Modules (docs/dev/FEATURES.md "Licenses"): whoever edits the organization's settings starts
-- a 30-day trial of a licensed module once (`organization_module_trials`: when, by whom, until when), which writes the
-- license itself (organization_licenses, valid through `trial_until`); an operator's grant replaces it as before. And
-- "Bestellen" asks the operators for a license as a support conversation of its own channel `order` (138): the person
-- signed in, their organization, answered on Super Admin -> Support and shown in their assistant. Real time throughout.

--changeset worktime:141-module-trials
CREATE TABLE organization_module_trials (
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    module_id       TEXT NOT NULL,
    started_at      TIMESTAMPTZ NOT NULL,
    started_by      UUID REFERENCES users(id) ON DELETE SET NULL,
    trial_until     DATE NOT NULL,
    PRIMARY KEY (organization_id, module_id)
);
COMMENT ON TABLE organization_licenses IS 'Which organization may use which licensed module, through valid_until (inclusive, NULL = open-ended). The operator (CLI, Super Admin -> Licenses), or a trial (organization_module_trials).';

ALTER TABLE support_conversations DROP CONSTRAINT support_conversations_channel_check;
ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_channel_check CHECK (channel IN ('website', 'assistant', 'order'));
ALTER TABLE support_conversations DROP CONSTRAINT support_conversations_check1;
ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_check1 CHECK ((channel IN ('assistant', 'order')) = (user_id IS NOT NULL));
--rollback ALTER TABLE support_conversations DROP CONSTRAINT support_conversations_check1; ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_check1 CHECK ((channel = 'assistant') = (user_id IS NOT NULL)); ALTER TABLE support_conversations DROP CONSTRAINT support_conversations_channel_check; ALTER TABLE support_conversations ADD CONSTRAINT support_conversations_channel_check CHECK (channel IN ('website', 'assistant')); DROP TABLE organization_module_trials;
