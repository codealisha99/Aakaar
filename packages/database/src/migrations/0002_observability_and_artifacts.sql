-- Observability and Artifact Persistence Extensions

ALTER TABLE agent_runs
  ADD COLUMN IF NOT EXISTS depends_on JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS agent_id TEXT,
  ADD COLUMN IF NOT EXISTS execution_mode TEXT NOT NULL DEFAULT 'live',
  ADD COLUMN IF NOT EXISTS decision_summary TEXT;

ALTER TABLE file_artifacts
  ADD COLUMN IF NOT EXISTS checksum TEXT,
  ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'source';

CREATE TABLE IF NOT EXISTS tool_invocations (
  id TEXT PRIMARY KEY,
  generation_id TEXT NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
  agent_run_id TEXT,
  agent_role TEXT NOT NULL,
  tool_name TEXT NOT NULL,
  input_arguments JSONB NOT NULL,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL,
  duration_ms INTEGER NOT NULL,
  result JSONB,
  error TEXT
);

CREATE TABLE IF NOT EXISTS workflow_transitions (
  id TEXT PRIMARY KEY,
  generation_id TEXT NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tool_invocations_generation_id ON tool_invocations(generation_id);
CREATE INDEX IF NOT EXISTS idx_workflow_transitions_generation_id ON workflow_transitions(generation_id);
