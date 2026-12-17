-- Site editing: generations can revise a parent version; projects track their current version

ALTER TABLE generations
  ADD COLUMN IF NOT EXISTS parent_generation_id TEXT,
  ADD COLUMN IF NOT EXISTS revision_request TEXT;

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS current_generation_id TEXT;

CREATE INDEX IF NOT EXISTS idx_generations_project_created ON generations(project_id, created_at);
