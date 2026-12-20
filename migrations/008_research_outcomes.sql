ALTER TABLE research_usage
  ADD COLUMN IF NOT EXISTS http_status integer,
  ADD COLUMN IF NOT EXISTS returned_count integer,
  ADD COLUMN IF NOT EXISTS new_post_reads integer,
  ADD COLUMN IF NOT EXISTS outcome text;
CREATE TABLE IF NOT EXISTS research_x_seen (
  utc_day date NOT NULL,
  post_id text NOT NULL,
  PRIMARY KEY (utc_day, post_id)
);
ALTER TABLE trends ADD COLUMN IF NOT EXISTS discovery_kind text
  CHECK (discovery_kind IN ('resource', 'behaviour'));
