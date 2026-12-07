--liquibase formatted sql

-- Vacation blocks (`absence_blocks`): a period in which people should not take time off (a release, the year-end
-- closing), for the whole organization or one department, team or project. Its mode says what a request in it does:
-- `warn` tells the person and the approver, `approval` adds an approval by HR (the absence workflow's fact `blocked`),
-- `block` refuses it. It applies only to absence types that need approval: sickness and accidents are never blocked.
-- Who it reaches is decided when a request is made (AbsenceBlocks in the API): a department's people by their
-- assignment on the block's first day, a team's members and lead, a project's owner, its teams' people and whoever
-- booked time on it lately.

--changeset worktime:176-absence-blocks
CREATE TABLE absence_blocks (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  note TEXT,
  date_start DATE NOT NULL,
  date_end DATE NOT NULL,
  scope VARCHAR(20) NOT NULL DEFAULT 'organization',
  department_id UUID REFERENCES departments(id) ON DELETE CASCADE,
  team_id UUID REFERENCES teams(id) ON DELETE CASCADE,
  project_id UUID REFERENCES projects(id) ON DELETE CASCADE,
  mode VARCHAR(20) NOT NULL DEFAULT 'warn',
  created_by_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  CONSTRAINT absence_blocks_dates CHECK (date_end >= date_start),
  CONSTRAINT absence_blocks_mode CHECK (mode IN ('warn', 'approval', 'block')),
  CONSTRAINT absence_blocks_scope CHECK (
    (scope = 'organization' AND department_id IS NULL AND team_id IS NULL AND project_id IS NULL)
    OR (scope = 'department' AND department_id IS NOT NULL AND team_id IS NULL AND project_id IS NULL)
    OR (scope = 'team' AND team_id IS NOT NULL AND department_id IS NULL AND project_id IS NULL)
    OR (scope = 'project' AND project_id IS NOT NULL AND department_id IS NULL AND team_id IS NULL))
);
CREATE INDEX idx_absence_blocks_org_dates ON absence_blocks (organization_id, date_start, date_end);
SELECT org_isolation('absence_blocks');
--rollback DROP TABLE IF EXISTS absence_blocks;
