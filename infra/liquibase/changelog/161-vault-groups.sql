--liquibase formatted sql

-- Confidential documents (docs/VAULT.md "Confidential documents"): a doctor's note or a personnel file upload the
-- uploader marks confidential is encrypted in the browser, for the person it is about and for a group key: their
-- department's (held by its leader and HR) or the organization's (HR only). A group is a key pair made in the browser
-- of its first member; its private key is sealed with an access key, and each member holds that access key wrapped
-- with their own public key. The server never holds a private key, an access key or a document's key.

--changeset worktime:161-vault-groups
CREATE TABLE vault_groups (
    id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    organization_id       UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    department_id         UUID         REFERENCES departments(id) ON DELETE CASCADE,
    public_key            TEXT         NOT NULL,
    sealed_private_key    TEXT         NOT NULL,
    created_by            UUID         REFERENCES users(id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX vault_groups_org_department_key ON vault_groups (organization_id, coalesce(department_id, '00000000-0000-0000-0000-000000000000'::uuid));
COMMENT ON TABLE vault_groups IS 'A group key for confidential documents: a department''s (department_id) or the organization''s (null). Public key, and the private key sealed with the group''s access key.';

CREATE TABLE vault_group_members (
    group_id              UUID         NOT NULL REFERENCES vault_groups(id) ON DELETE CASCADE,
    user_id               UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    wrapped_key           TEXT         NOT NULL,
    granted_by            UUID         REFERENCES users(id) ON DELETE SET NULL,
    PRIMARY KEY (group_id, user_id)
);
CREATE INDEX idx_vault_group_members_user ON vault_group_members (user_id);
COMMENT ON TABLE vault_group_members IS 'A member''s copy of a group''s access key, wrapped with their public key. Read only while they still belong (leader, HR).';

CREATE TABLE vault_object_group_keys (
    organization_id       UUID         NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    object_kind           TEXT         NOT NULL CHECK (object_kind ~ '^[a-z][a-z0-9]*\.[a-z][a-z0-9_]*$'),
    object_id             UUID         NOT NULL,
    group_id              UUID         NOT NULL REFERENCES vault_groups(id) ON DELETE CASCADE,
    wrapped_key           TEXT         NOT NULL,
    PRIMARY KEY (object_kind, object_id, group_id)
);
CREATE INDEX idx_vault_object_group_keys_group ON vault_object_group_keys (group_id);
COMMENT ON TABLE vault_object_group_keys IS 'An encrypted object''s key wrapped with a group''s public key (confidential documents: object_kind core.document).';

--rollback DROP TABLE vault_object_group_keys; DROP TABLE vault_group_members; DROP TABLE vault_groups;

-- A deleted document takes its keys along.
--changeset worktime:161-vault-document-keys-trigger splitStatements:false
CREATE FUNCTION vault_forget_document_keys() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM vault_object_keys WHERE object_kind = 'core.document' AND object_id = OLD.id;
    DELETE FROM vault_object_group_keys WHERE object_kind = 'core.document' AND object_id = OLD.id;
    RETURN OLD;
END $$;
CREATE TRIGGER documents_forget_vault_keys AFTER DELETE ON documents FOR EACH ROW EXECUTE FUNCTION vault_forget_document_keys();
--rollback DROP TRIGGER documents_forget_vault_keys ON documents; DROP FUNCTION vault_forget_document_keys();
