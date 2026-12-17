-- A site built while signed out can only join an account with the claim token its builder received.
-- Only a SHA-256 of the token is stored.

ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS claim_token_hash TEXT;
