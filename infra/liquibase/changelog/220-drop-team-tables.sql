--liquibase formatted sql

-- The tables event_teams, event_audiences and project_teams, unused since 219 made them lists on the row, with their
-- triggers.

--changeset worktime:220-drop-team-tables
DROP TABLE event_teams;
DROP TABLE event_audiences;
DROP TABLE project_teams;
DROP FUNCTION event_teams_to_column();
DROP FUNCTION event_audiences_to_column();
DROP FUNCTION project_teams_to_column();
--rollback empty
