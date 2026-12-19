-- How software is built — v1.0 Initial Schema
-- PostgreSQL 16 + pgvector
-- Core lineage: sources -> documents -> observations -> practices -> trend_snapshots

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ============================================================================
-- 1. SOURCES & INGESTION RUNS
-- ============================================================================

CREATE TABLE IF NOT EXISTS sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_family TEXT NOT NULL, -- 'github' | 'hacker_news' | 'devto' | 'rss' | 'n8n' | 'podcast' | 'community' | 'job_board'
  access_method TEXT NOT NULL, -- 'api' | 'rss' | 'atom' | 'scrape' | 'manual'
  base_url TEXT NOT NULL,
  config JSONB NOT NULL DEFAULT '{}'::jsonb,
  ingestion_frequency TEXT NOT NULL DEFAULT 'daily', -- 'daily' | 'weekly' | 'manual'
  reliability_tier TEXT NOT NULL DEFAULT 'standard', -- 'high' | 'standard' | 'community'
  discipline_coverage TEXT[] NOT NULL DEFAULT ARRAY['product', 'design', 'engineering'],
  historical_availability TEXT,
  licensing_notes TEXT,
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_successful_at TIMESTAMPTZ,
  last_error_at TIMESTAMPTZ,
  last_error_message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID REFERENCES sources(id) ON DELETE SET NULL,
  run_type TEXT NOT NULL, -- 'ingest' | 'extract' | 'resolve' | 'trends' | 'profile_synth'
  status TEXT NOT NULL DEFAULT 'running', -- 'running' | 'completed' | 'failed' | 'partial'
  documents_fetched INTEGER NOT NULL DEFAULT 0,
  documents_inserted INTEGER NOT NULL DEFAULT 0,
  documents_skipped INTEGER NOT NULL DEFAULT 0,
  observations_extracted INTEGER NOT NULL DEFAULT 0,
  practices_created INTEGER NOT NULL DEFAULT 0,
  practices_updated INTEGER NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  error_message TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_ingestion_runs_source ON ingestion_runs(source_id, started_at DESC);

-- ============================================================================
-- 2. DOCUMENTS (Idempotent raw source artefacts)
-- ============================================================================

CREATE TABLE IF NOT EXISTS documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id UUID NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  external_id TEXT NOT NULL,
  original_url TEXT NOT NULL,
  canonical_url TEXT NOT NULL,
  title TEXT NOT NULL,
  author_name TEXT,
  author_handle TEXT,
  organisation_name TEXT,
  source_type TEXT NOT NULL, -- 'article' | 'discussion' | 'repository' | 'skill_file' | 'workflow_template' | 'transcript' | 'video' | 'job_description' | 'submission'
  published_at TIMESTAMPTZ, -- Original publication date; NEVER substituted with ingested_at
  ingested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  content_fingerprint TEXT NOT NULL, -- SHA-256 of normalised title + body
  content_text TEXT NOT NULL,
  content_compressed BYTEA,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,

  -- Relevance triage & extraction state
  relevance_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'relevant' | 'irrelevant' | 'error'
  relevance_score NUMERIC(4, 3),
  relevance_reason TEXT,
  extraction_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'extracted' | 'skipped' | 'error'
  extraction_version TEXT,
  extracted_at TIMESTAMPTZ,

  CONSTRAINT uq_documents_source_external UNIQUE (source_id, external_id),
  CONSTRAINT chk_documents_published_not_future CHECK (
    published_at IS NULL OR published_at <= NOW() + INTERVAL '24 hours'
  )
);

CREATE INDEX IF NOT EXISTS idx_documents_fingerprint ON documents(content_fingerprint);
CREATE INDEX IF NOT EXISTS idx_documents_canonical_url ON documents(canonical_url);
CREATE INDEX IF NOT EXISTS idx_documents_relevance ON documents(relevance_status, extraction_status);
CREATE INDEX IF NOT EXISTS idx_documents_published ON documents(published_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_documents_source_published ON documents(source_id, published_at DESC NULLS LAST);

-- ============================================================================
-- 3. TAXONOMY (Hierarchical activity categories)
-- ============================================================================

CREATE TABLE IF NOT EXISTS categories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  discipline TEXT NOT NULL, -- 'product' | 'design' | 'engineering' | 'cross-disciplinary'
  parent_id UUID REFERENCES categories(id) ON DELETE SET NULL,
  description TEXT,
  is_proposed BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_categories_discipline ON categories(discipline);

-- ============================================================================
-- 4. PRACTICES (The atomic unit)
-- ============================================================================

CREATE TABLE IF NOT EXISTS practices (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  short_description TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  what_it_changes TEXT NOT NULL DEFAULT '',
  disciplines TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  inputs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  outputs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  methods TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  replaces TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  artefacts TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  workflow JSONB NOT NULL DEFAULT '[]'::jsonb, -- WorkflowStep[] or alternative workflows
  benefits JSONB NOT NULL DEFAULT '[]'::jsonb, -- EvidenceBackedClaim[]
  limitations JSONB NOT NULL DEFAULT '[]'::jsonb, -- EvidenceBackedClaim[]
  automation_level TEXT NOT NULL DEFAULT 'ai_assisted', -- 'manual' | 'non_ai_automated' | 'ai_assisted' | 'ai_autonomous' | 'hybrid'
  technology_type TEXT NOT NULL DEFAULT 'ai_enabled', -- 'ai_enabled' | 'non_ai' | 'hybrid'

  -- Strictly derived from real supporting observations
  first_observed_at TIMESTAMPTZ,
  last_observed_at TIMESTAMPTZ,
  observation_count INTEGER NOT NULL DEFAULT 0,
  independent_source_count INTEGER NOT NULL DEFAULT 0,
  practitioner_count INTEGER NOT NULL DEFAULT 0,
  highest_adoption_stage TEXT NOT NULL DEFAULT 'attention', -- 'attention' | 'experimentation' | 'implementation' | 'repeated_use' | 'organisational_adoption'

  -- Trend metrics (NULL when insufficient data — never fabricated)
  trend_stage TEXT NOT NULL DEFAULT 'insufficient_data', -- 'early_signal' | 'emerging' | 'accelerating' | 'established' | 'stable' | 'declining' | 'insufficient_data'
  momentum_score NUMERIC(6, 3),
  confidence_score NUMERIC(4, 3),
  growth_30d NUMERIC(8, 3),
  growth_90d NUMERIC(8, 3),
  growth_365d NUMERIC(8, 3),
  early_signal_note TEXT,

  -- Editorial & merge lifecycle
  publication_status TEXT NOT NULL DEFAULT 'draft', -- 'draft' | 'in_review' | 'published' | 'merged' | 'unpublished'
  merged_into_id UUID REFERENCES practices(id) ON DELETE SET NULL,
  profile_version INTEGER NOT NULL DEFAULT 0,
  profile_observation_count INTEGER NOT NULL DEFAULT 0,

  -- Semantic + full-text search
  embedding vector(1536),
  search_tsv tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(short_description, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'C')
  ) STORED,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_practices_status ON practices(publication_status);
CREATE INDEX IF NOT EXISTS idx_practices_trend_stage ON practices(trend_stage);
CREATE INDEX IF NOT EXISTS idx_practices_disciplines ON practices USING GIN (disciplines);
CREATE INDEX IF NOT EXISTS idx_practices_search_tsv ON practices USING GIN (search_tsv);
CREATE INDEX IF NOT EXISTS idx_practices_embedding ON practices USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS practice_aliases (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  alias TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_practice_alias UNIQUE (practice_id, alias)
);

CREATE TABLE IF NOT EXISTS practice_slug_redirects (
  old_slug TEXT PRIMARY KEY,
  target_practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS practice_categories (
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  category_id UUID NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (practice_id, category_id)
);

CREATE TABLE IF NOT EXISTS practice_relationships (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  from_practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  to_practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  relationship_type TEXT NOT NULL, -- 'related' | 'complementary' | 'replaces' | 'replaced_by' | 'prerequisite'
  strength NUMERIC(4, 3) NOT NULL DEFAULT 0.5,
  rationale TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_practice_rel_distinct CHECK (from_practice_id <> to_practice_id),
  CONSTRAINT uq_practice_rel UNIQUE (from_practice_id, to_practice_id, relationship_type)
);

-- ============================================================================
-- 5. OBSERVATIONS (Discrete, attributable evidence records)
-- ============================================================================

CREATE TABLE IF NOT EXISTS observations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id UUID NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  practice_id UUID REFERENCES practices(id) ON DELETE SET NULL,
  candidate_name TEXT NOT NULL,
  description TEXT NOT NULL,
  disciplines TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  activity_category TEXT,
  practitioner_name TEXT,
  practitioner_role TEXT,
  organisation_name TEXT,
  evidence_type TEXT NOT NULL, -- 'demonstration' | 'case_study' | 'repository' | 'skill_file' | 'workflow_template' | 'practitioner_account' | 'engineering_blog' | 'community_discussion' | 'job_description'
  adoption_stage TEXT NOT NULL, -- 'attention' | 'experimentation' | 'implementation' | 'repeated_use' | 'organisational_adoption'
  supporting_excerpt TEXT NOT NULL,
  source_url TEXT NOT NULL,
  published_at TIMESTAMPTZ,
  inputs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  outputs TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  method TEXT,
  replaces TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  tools TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  reported_outcome TEXT,
  extraction_confidence NUMERIC(4, 3) NOT NULL DEFAULT 0.5,
  evidence_specificity NUMERIC(4, 3) NOT NULL DEFAULT 0.5,
  duplicate_group_id UUID,
  review_status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected' | 'needs_review'
  extraction_model TEXT,
  prompt_version TEXT,
  embedding vector(1536),
  extracted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_observations_document ON observations(document_id);
CREATE INDEX IF NOT EXISTS idx_observations_practice ON observations(practice_id);
CREATE INDEX IF NOT EXISTS idx_observations_published ON observations(published_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_observations_adoption ON observations(adoption_stage);
CREATE INDEX IF NOT EXISTS idx_observations_review ON observations(review_status);
CREATE INDEX IF NOT EXISTS idx_observations_embedding ON observations USING hnsw (embedding vector_cosine_ops);

CREATE TABLE IF NOT EXISTS practice_observations (
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  observation_id UUID NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
  match_confidence NUMERIC(4, 3) NOT NULL DEFAULT 1.0,
  match_method TEXT NOT NULL DEFAULT 'llm_resolution', -- 'exact' | 'embedding_llm' | 'manual' | 'merge'
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (practice_id, observation_id)
);

-- ============================================================================
-- 6. TOOLS (Observed ecosystem, ranked by independent evidence)
-- ============================================================================

CREATE TABLE IF NOT EXISTS tools (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  official_url TEXT,
  category TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS practice_tools (
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  tool_id UUID NOT NULL REFERENCES tools(id) ON DELETE CASCADE,
  observation_count INTEGER NOT NULL DEFAULT 1,
  independent_source_count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (practice_id, tool_id)
);

-- ============================================================================
-- 7. TREND SNAPSHOTS (Reproducible, versioned historical momentum)
-- ============================================================================

CREATE TABLE IF NOT EXISTS trend_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  period_start DATE NOT NULL,
  period_end DATE NOT NULL,
  bucket_granularity TEXT NOT NULL DEFAULT 'month', -- 'week' | 'month'
  raw_observation_count INTEGER NOT NULL DEFAULT 0,
  normalised_observation_rate NUMERIC(10, 6) NOT NULL DEFAULT 0,
  eligible_corpus_count INTEGER NOT NULL DEFAULT 0,
  practitioner_count INTEGER NOT NULL DEFAULT 0,
  independent_source_count INTEGER NOT NULL DEFAULT 0,
  implementation_count INTEGER NOT NULL DEFAULT 0,
  adoption_evidence_count INTEGER NOT NULL DEFAULT 0,
  momentum_score NUMERIC(6, 3),
  growth_rate NUMERIC(8, 3),
  confidence_score NUMERIC(4, 3),
  methodology_version TEXT NOT NULL,
  coverage_version TEXT NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_trend_snapshot UNIQUE (practice_id, period_start, period_end, bucket_granularity, methodology_version)
);

CREATE INDEX IF NOT EXISTS idx_trend_snapshots_practice_period ON trend_snapshots(practice_id, period_start ASC);

-- ============================================================================
-- 8. COLLECTIONS & EDITORIAL COMPARISONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS collections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL,
  editorial_intro TEXT NOT NULL,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS collection_practices (
  collection_id UUID NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  display_order INTEGER NOT NULL DEFAULT 0,
  editorial_note TEXT,
  PRIMARY KEY (collection_id, practice_id)
);

-- ============================================================================
-- 9. REVIEW QUEUE, COST LEDGER, FEEDBACK & OPTIONAL ACCOUNTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS review_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_type TEXT NOT NULL, -- 'new_practice' | 'low_confidence' | 'suspected_duplicate' | 'taxonomy_proposal' | 'community_submission'
  entity_id UUID NOT NULL,
  related_entity_id UUID,
  reason TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'approved' | 'rejected' | 'resolved'
  resolution_notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_review_queue_status ON review_queue(status, created_at DESC);

CREATE TABLE IF NOT EXISTS cost_ledger (
  id BIGSERIAL PRIMARY KEY,
  month_key TEXT NOT NULL, -- YYYY-MM
  run_id UUID REFERENCES ingestion_runs(id) ON DELETE SET NULL,
  operation TEXT NOT NULL, -- 'relevance' | 'extraction' | 'embedding' | 'resolution' | 'synthesis'
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  reserved_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  actual_usd NUMERIC(10, 6) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reserved', -- 'reserved' | 'settled' | 'released'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cost_ledger_month ON cost_ledger(month_key, status);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  display_name TEXT,
  discipline TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS saved_practices (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  saved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, practice_id)
);

CREATE TABLE IF NOT EXISTS practice_feedback (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  practice_id UUID NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  novelty_rating TEXT NOT NULL, -- 'new_to_me' | 'heard_learned_more' | 'already_knew'
  session_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_practice_feedback_practice ON practice_feedback(practice_id);

CREATE TABLE IF NOT EXISTS community_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_description TEXT NOT NULL,
  how_performed TEXT NOT NULL,
  tools_used TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  has_tried BOOLEAN NOT NULL DEFAULT FALSE,
  supporting_url TEXT,
  contributor_role TEXT,
  contributor_organisation TEXT,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'accepted' | 'rejected'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
