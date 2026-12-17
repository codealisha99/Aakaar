-- Cost governance telemetry alignment and user-ownership foundation (pre-Better Auth)

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS user_id TEXT;

ALTER TABLE generations
  ADD COLUMN IF NOT EXISTS user_id TEXT;

ALTER TABLE agent_runs
  ADD COLUMN IF NOT EXISTS sdk_steps INTEGER,
  ADD COLUMN IF NOT EXISTS tool_executions INTEGER,
  ADD COLUMN IF NOT EXISTS retries INTEGER,
  ADD COLUMN IF NOT EXISTS reasoning_tokens INTEGER,
  ADD COLUMN IF NOT EXISTS estimated_cost_usd DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS actual_cost_usd DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS remaining_requests_budget INTEGER,
  ADD COLUMN IF NOT EXISTS remaining_usd_budget DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_projects_user_id ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_generations_user_id ON generations(user_id);
