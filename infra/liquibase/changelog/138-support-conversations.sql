--liquibase formatted sql

-- Support conversations (docs/dev/AI.md "Talking to a person", apps/api/src/support.service.ts): someone hands a
-- question over to the instance's operators, from the website's chatbot (`website`: name and e-mail typed in, the
-- chatbot conversation so far in `transcript`, a secret token in the visitor's tab, stored only as its hash) or from
-- the app's assistant (`assistant`: the signed-in person, their organization). Operators answer on Super Admin ->
-- Support; the answer reaches the chat or the assistant, else the person's mail. A conversation is deleted 30 days
-- after its last message. The times are real time (people writing to each other), never the business clock.

--changeset worktime:138-support-conversations
CREATE TABLE support_conversations (
    id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    channel            TEXT NOT NULL CHECK (channel IN ('website', 'assistant')),
    token_hash         TEXT UNIQUE,
    user_id            UUID REFERENCES users(id) ON DELETE CASCADE,
    organization_id    UUID REFERENCES organizations(id) ON DELETE CASCADE,
    name               TEXT NOT NULL,
    email              TEXT NOT NULL,
    phone              TEXT,
    lang               TEXT NOT NULL,
    transcript         JSONB NOT NULL DEFAULT '[]'::jsonb,
    status             TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at         TIMESTAMPTZ NOT NULL,
    last_message_at    TIMESTAMPTZ NOT NULL,
    operator_read_at   TIMESTAMPTZ,
    requester_read_at  TIMESTAMPTZ,
    requester_seen_at  TIMESTAMPTZ,
    CHECK ((channel = 'website') = (token_hash IS NOT NULL)),
    CHECK ((channel = 'assistant') = (user_id IS NOT NULL))
);
CREATE INDEX idx_support_conversations_last ON support_conversations (last_message_at);
CREATE INDEX idx_support_conversations_user ON support_conversations (user_id, last_message_at);

CREATE TABLE support_messages (
    id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id   UUID NOT NULL REFERENCES support_conversations(id) ON DELETE CASCADE,
    author            TEXT NOT NULL CHECK (author IN ('requester', 'operator')),
    operator_user_id  UUID REFERENCES users(id) ON DELETE SET NULL,
    body              TEXT NOT NULL,
    created_at        TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_support_messages_conversation ON support_messages (conversation_id, created_at);
--rollback DROP TABLE support_messages; DROP TABLE support_conversations;
