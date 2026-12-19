-- Builder Trends v1.1: Editorial structure, vendor distinction, and deduplicated evidence

ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS is_vendor_content BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS example_headline TEXT,
  ADD COLUMN IF NOT EXISTS what_they_did TEXT;

ALTER TABLE practices
  ADD COLUMN IF NOT EXISTS what_were_learning TEXT NOT NULL DEFAULT '';

-- Index canonical_url + practice_id lookup to prevent double-counting syndicated/duplicate implementations
CREATE INDEX IF NOT EXISTS idx_observations_duplicate_group ON observations(duplicate_group_id);
