-- Artifact bytes for hosted deployments (shared by the execution runner and the Worker API)

CREATE TABLE IF NOT EXISTS stored_objects (
  key TEXT PRIMARY KEY,
  content_type TEXT,
  data_base64 TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
