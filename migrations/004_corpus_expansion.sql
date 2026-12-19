-- Builder Trends v1.3: Corpus expansion, historical provenance, backfill telemetry & continuous source discovery

-- 1. Provenance separation: ongoing monitored cohort vs targeted historical research vs community
ALTER TABLE documents
  ADD COLUMN IF NOT EXISTS collection_mode TEXT NOT NULL DEFAULT 'monitored', -- 'monitored' | 'targeted_backfill' | 'community'
  ADD COLUMN IF NOT EXISTS backfill_practice_id UUID REFERENCES practices(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_documents_collection_mode ON documents(collection_mode);
CREATE INDEX IF NOT EXISTS idx_documents_backfill_practice ON documents(backfill_practice_id) WHERE backfill_practice_id IS NOT NULL;

ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS collection_mode TEXT NOT NULL DEFAULT 'monitored'; -- 'monitored' | 'targeted_backfill' | 'community'

CREATE INDEX IF NOT EXISTS idx_observations_collection_mode ON observations(collection_mode);

-- 2. Enriched source registry metadata & yield tracking
ALTER TABLE sources
  ADD COLUMN IF NOT EXISTS source_category TEXT NOT NULL DEFAULT 'publication',
  ADD COLUMN IF NOT EXISTS ingestion_status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'disabled' | 'blocked' | 'candidate'
  ADD COLUMN IF NOT EXISTS earliest_published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS latest_published_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS documents_retrieved INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS relevant_documents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS validated_observations INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS evidence_yield_rate NUMERIC(6,4);

-- 3. Continuous source discovery registry
CREATE TABLE IF NOT EXISTS discovered_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  domain TEXT NOT NULL UNIQUE,
  site_url TEXT NOT NULL,
  feed_url TEXT,
  name TEXT NOT NULL,
  discovery_method TEXT NOT NULL DEFAULT 'outbound_link', -- 'outbound_link' | 'author_site' | 'backfill_result' | 'repo_reference'
  discovered_from_document_id UUID REFERENCES documents(id) ON DELETE SET NULL,
  source_category TEXT NOT NULL DEFAULT 'publication',
  disciplines TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  access_method TEXT NOT NULL DEFAULT 'unknown', -- 'rss' | 'atom' | 'sitemap' | 'substack_archive' | 'api' | 'html_archive' | 'unknown'
  historical_coverage TEXT,
  mention_count INTEGER NOT NULL DEFAULT 1,
  relevance_score NUMERIC(4,3),
  originality_score NUMERIC(4,3),
  evidence_quality_score NUMERIC(4,3),
  composite_score NUMERIC(4,3),
  evaluation_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected' | 'promoted'
  evaluation_notes TEXT,
  promoted_source_id UUID REFERENCES sources(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_discovered_sources_status ON discovered_sources(evaluation_status, composite_score DESC NULLS LAST);

-- 4. Targeted historical backfill run telemetry (pilot & scaled runs)
CREATE TABLE IF NOT EXISTS backfill_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_batch TEXT NOT NULL,
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  search_providers TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  queries_generated TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  docs_discovered INTEGER NOT NULL DEFAULT 0,
  docs_retrieved INTEGER NOT NULL DEFAULT 0,
  docs_cached INTEGER NOT NULL DEFAULT 0,
  docs_relevant INTEGER NOT NULL DEFAULT 0,
  observations_extracted INTEGER NOT NULL DEFAULT 0,
  observations_validated INTEGER NOT NULL DEFAULT 0,
  unique_implementations INTEGER NOT NULL DEFAULT 0,
  earliest_evidence_date DATE,
  cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'completed' | 'failed'
  notes TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_backfill_runs_batch ON backfill_runs(run_batch, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_backfill_runs_practice ON backfill_runs(practice_id, started_at DESC);
