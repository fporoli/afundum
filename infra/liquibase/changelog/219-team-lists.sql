--liquibase formatted sql

-- Who a date is for and which teams a project is limited to are read and replaced only as a whole: lists on the row
-- (events.team_ids, events.audience_refs, projects.team_ids) instead of the tables event_teams, event_audiences and
-- project_teams. The old tables stay one release, unused by the code, then a later changeset drops them with their
-- triggers: until then the triggers take over what the version before still writes while a deploy replaces it.
-- No foreign key guards the lists: deleting a team takes it out of the dates and is refused while a project names it
-- (teams.controller.ts), so a project never opens up to everyone because its last team disappeared. The old table's
-- RESTRICT goes: a row the code no longer reads must not keep a team.

--changeset worktime:219-team-lists splitStatements:false
ALTER TABLE events ADD COLUMN team_ids UUID[] NOT NULL DEFAULT '{}', ADD COLUMN audience_refs TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE projects ADD COLUMN team_ids UUID[] NOT NULL DEFAULT '{}';
COMMENT ON COLUMN events.team_ids IS 'The teams the date is for (their members and leads); with no audience_refs either: everyone in the organization.';
COMMENT ON COLUMN events.audience_refs IS 'The modules'' audiences the date is for: <module>:<kind>:<id>, e.g. club:group:<id>.';
COMMENT ON COLUMN projects.team_ids IS 'The teams whose members and leads book on the project; empty = open to everyone in the organization.';

ALTER TABLE project_teams DROP CONSTRAINT project_teams_team_id_fkey,
  ADD CONSTRAINT project_teams_team_id_fkey FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE;

CREATE FUNCTION event_teams_to_column() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE events SET team_ids = team_ids || NEW.team_id WHERE id = NEW.event_id AND NOT NEW.team_id = ANY(team_ids);
  ELSE
    UPDATE events SET team_ids = array_remove(team_ids, OLD.team_id) WHERE id = OLD.event_id AND OLD.team_id = ANY(team_ids);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_event_teams_to_column AFTER INSERT OR DELETE ON event_teams
  FOR EACH ROW EXECUTE FUNCTION event_teams_to_column();

CREATE FUNCTION event_audiences_to_column() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE events SET audience_refs = audience_refs || NEW.ref::text WHERE id = NEW.event_id AND NOT NEW.ref = ANY(audience_refs);
  ELSE
    UPDATE events SET audience_refs = array_remove(audience_refs, OLD.ref::text) WHERE id = OLD.event_id AND OLD.ref = ANY(audience_refs);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_event_audiences_to_column AFTER INSERT OR DELETE ON event_audiences
  FOR EACH ROW EXECUTE FUNCTION event_audiences_to_column();

CREATE FUNCTION project_teams_to_column() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE projects SET team_ids = team_ids || NEW.team_id WHERE id = NEW.project_id AND NOT NEW.team_id = ANY(team_ids);
  ELSE
    UPDATE projects SET team_ids = array_remove(team_ids, OLD.team_id) WHERE id = OLD.project_id AND OLD.team_id = ANY(team_ids);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER trg_project_teams_to_column AFTER INSERT OR DELETE ON project_teams
  FOR EACH ROW EXECUTE FUNCTION project_teams_to_column();

UPDATE events e SET team_ids = t.ids FROM (SELECT event_id, array_agg(team_id ORDER BY team_id) AS ids FROM event_teams GROUP BY event_id) t WHERE t.event_id = e.id;
UPDATE events e SET audience_refs = a.refs FROM (SELECT event_id, array_agg(ref::text ORDER BY ref) AS refs FROM event_audiences GROUP BY event_id) a WHERE a.event_id = e.id;
UPDATE projects p SET team_ids = t.ids FROM (SELECT project_id, array_agg(team_id ORDER BY team_id) AS ids FROM project_teams GROUP BY project_id) t WHERE t.project_id = p.id;
--rollback DROP TRIGGER trg_event_teams_to_column ON event_teams; DROP TRIGGER trg_event_audiences_to_column ON event_audiences; DROP TRIGGER trg_project_teams_to_column ON project_teams; DROP FUNCTION event_teams_to_column(); DROP FUNCTION event_audiences_to_column(); DROP FUNCTION project_teams_to_column(); ALTER TABLE events DROP COLUMN team_ids, DROP COLUMN audience_refs; ALTER TABLE projects DROP COLUMN team_ids;
