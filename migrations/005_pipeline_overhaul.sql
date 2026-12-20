-- Builder Trends v1.4: Pipeline overhaul — retrieval completeness, rejection audit trail,
-- iterative open-ended discovery leads, and automated pipeline orchestration runs.

-- 1. Retrieval completeness & retry telemetry on documents
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS content_completeness TEXT NOT NULL DEFAULT 'unknown',
  -- 'full_article' | 'full_transcript' | 'discussion_with_article' | 'repo_readme' | 'summary_only' | 'metadata_only' | 'blocked' | 'unknown'
  ADD COLUMN IF NOT EXISTS retrieval_attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS retrieval_error TEXT,
  ADD COLUMN IF NOT EXISTS full_text_fetched_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_documents_completeness ON documents(content_completeness);
CREATE INDEX IF NOT EXISTS idx_documents_extraction_pending ON documents(extraction_status, ingested_at)
  WHERE extraction_status = 'pending';

-- 2. Primary vs incidental mention role & decomposition provenance on observations
ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS mention_role TEXT NOT NULL DEFAULT 'primary', -- 'primary' | 'incidental'
  ADD COLUMN IF NOT EXISTS decomposition_parent TEXT,
  ADD COLUMN IF NOT EXISTS evidence_strength_tier TEXT NOT NULL DEFAULT 'proposed';
  -- 'capability_available' | 'proposed_practice' | 'experiment' | 'reported_usage' | 'team_workflow' | 'wider_adoption' | 'measured_outcome'

CREATE INDEX IF NOT EXISTS idx_observations_mention_role ON observations(mention_role);

-- 3. Persistent audit log for rejected candidate observations (granularity / editorial / grounding)
CREATE TABLE IF NOT EXISTS rejected_observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
  candidate_name TEXT NOT NULL,
  description TEXT,
  method TEXT,
  rejection_stage TEXT NOT NULL, -- 'granularity' | 'editorial' | 'grounding' | 'duplicate'
  rejection_reasons TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  suggested_decomposition TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  raw_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rejected_observations_stage ON rejected_observations(rejection_stage, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rejected_observations_doc ON rejected_observations(document_id);

-- 4. Independent, iterative open-ended discovery leads
CREATE TABLE IF NOT EXISTS discovery_leads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy TEXT NOT NULL, -- 'broad_question' | 'exa_neural' | 'hn_open' | 'coverage_gap' | 'recursive_citation' | 'terminology_expansion'
  research_question TEXT NOT NULL,
  search_query TEXT NOT NULL,
  discipline_focus TEXT, -- 'product' | 'design' | 'engineering' | 'cross_functional' | 'non_ai'
  activity_focus TEXT,
  depth INTEGER NOT NULL DEFAULT 0,
  parent_lead_id UUID REFERENCES discovery_leads(id) ON DELETE SET NULL,
  discovered_url TEXT,
  source_domain TEXT,
  candidate_title TEXT,
  candidate_summary TEXT,
  novelty_note TEXT,
  document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'discovered', -- 'discovered' | 'retrieved' | 'extracted' | 'skipped' | 'failed'
  cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_discovery_leads_strategy ON discovery_leads(strategy, status);
CREATE INDEX IF NOT EXISTS idx_discovery_leads_url ON discovery_leads(discovered_url) WHERE discovered_url IS NOT NULL;

-- 5. Automated end-to-end pipeline orchestration run history
CREATE TABLE IF NOT EXISTS pipeline_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  trigger_type TEXT NOT NULL DEFAULT 'manual', -- 'manual' | 'scheduled' | 'overhaul'
  stage TEXT NOT NULL, -- 'ingest' | 'enrich' | 'extract' | 'resolve' | 'discovery' | 'trends' | 'snapshot' | 'full'
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'completed' | 'failed' | 'partial'
  items_processed INTEGER NOT NULL DEFAULT 0,
  items_succeeded INTEGER NOT NULL DEFAULT 0,
  items_failed INTEGER NOT NULL DEFAULT 0,
  retries INTEGER NOT NULL DEFAULT 0,
  cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_started ON pipeline_runs(started_at DESC);

-- 6. Seed accurate initial content_completeness for existing documents
UPDATE documents
SET content_completeness = CASE
  WHEN source_type = 'repository' AND length(content_text) >= 600 THEN 'repo_readme'
  WHEN source_type = 'workflow_template' AND length(content_text) >= 400 THEN 'full_article'
  WHEN source_type = 'transcript' AND length(content_text) >= 8000 THEN 'full_transcript'
  WHEN source_type = 'transcript' THEN 'summary_only'
  WHEN length(content_text) >= 1800 THEN 'full_article'
  WHEN length(content_text) >= 450 THEN 'summary_only'
  ELSE 'metadata_only'
END
WHERE content_completeness = 'unknown';
