--liquibase formatted sql

-- The core's events for plugins (docs/PLUGINS.md "Events"): a timesheet submitted, a member joined, ... written in the
-- same transaction as the change (an outbox), so a change rolled back announces nothing and a restart loses nothing.
-- The job core.events tells the plugins that subscribe (`pending`, their ids), at least once, and retries one that
-- failed later. Ids only, never what the record says: a subscriber reads it through the core's services.
-- `done_at` is set once nobody is left to tell, or when the retries ran out (then `pending` names who never got it).

--changeset worktime:155-core-events
CREATE TABLE core_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK (char_length(type) BETWEEN 1 AND 100),
  record_table TEXT NOT NULL CHECK (char_length(record_table) BETWEEN 1 AND 100),
  record_id UUID,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  pending TEXT[] NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TIMESTAMPTZ NOT NULL,
  done_at TIMESTAMPTZ
);
CREATE INDEX ix_core_events_due ON core_events (next_attempt_at) WHERE done_at IS NULL;
CREATE INDEX ix_core_events_done ON core_events (done_at) WHERE done_at IS NOT NULL;
--rollback DROP TABLE core_events;
