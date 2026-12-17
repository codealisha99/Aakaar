-- Non-destructive schema alignment for generation status, goal, and model-call accounting

ALTER TABLE generations
  ADD COLUMN IF NOT EXISTS goal TEXT,
  ADD COLUMN IF NOT EXISTS execution_status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS validation_status TEXT NOT NULL DEFAULT 'pending';

ALTER TABLE agent_runs
  ADD COLUMN IF NOT EXISTS provider TEXT,
  ADD COLUMN IF NOT EXISTS model_calls INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS is_repair INTEGER NOT NULL DEFAULT 0;
