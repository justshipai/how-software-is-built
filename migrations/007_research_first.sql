-- The existing Savvy schema stays available for offline recovery and validation.
CREATE TABLE IF NOT EXISTS research_runs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_key TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('initial', 'daily')),
  status TEXT NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'failed', 'completed')),
  state JSONB NOT NULL DEFAULT '{}',
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ,
  failure TEXT
);

CREATE TABLE IF NOT EXISTS research_usage (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id BIGINT REFERENCES research_runs(id),
  provider TEXT NOT NULL CHECK (provider IN ('x', 'github', 'exa', 'openai')),
  operation TEXT NOT NULL,
  units INTEGER NOT NULL CHECK (units > 0),
  estimated_usd NUMERIC(14, 8) NOT NULL DEFAULT 0 CHECK (estimated_usd >= 0),
  input_tokens INTEGER,
  output_tokens INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS research_usage_period ON research_usage (provider, created_at);

CREATE TABLE IF NOT EXISTS research_decisions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id BIGINT NOT NULL REFERENCES research_runs(id),
  topic TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('published', 'updated', 'rejected', 'merged', 'retired')),
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS trends (
  slug TEXT PRIMARY KEY,
  classification TEXT NOT NULL CHECK (classification IN ('trend', 'early_signal')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  why_it_matters TEXT NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  entities TEXT[] NOT NULL DEFAULT '{}',
  resources JSONB NOT NULL,
  related_slugs TEXT[] NOT NULL DEFAULT '{}',
  editorial_rank INTEGER NOT NULL CHECK (editorial_rank BETWEEN 0 AND 100),
  embedding REAL[] NOT NULL,
  embedding_model TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'retired')),
  replaced_by TEXT REFERENCES trends(slug),
  search_document TSVECTOR NOT NULL,
  first_discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_meaningful_update TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS trends_search ON trends USING GIN (search_document);

CREATE TABLE IF NOT EXISTS trend_evidence (
  trend_slug TEXT NOT NULL REFERENCES trends(slug),
  url TEXT NOT NULL,
  source_title TEXT NOT NULL,
  source_owner TEXT NOT NULL,
  evidence_type TEXT NOT NULL CHECK (evidence_type IN (
    'existence', 'experimentation', 'implementation', 'independent_adoption', 'attention', 'quantitative_growth'
  )),
  published_on DATE,
  discovered_at TIMESTAMPTZ NOT NULL,
  claim TEXT NOT NULL,
  is_current BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (trend_slug, url, claim)
);

CREATE TABLE IF NOT EXISTS trend_measurements (
  trend_slug TEXT NOT NULL REFERENCES trends(slug),
  subject_url TEXT NOT NULL,
  metric TEXT NOT NULL CHECK (metric IN ('stars', 'forks', 'contributors')),
  observed_on DATE NOT NULL,
  value INTEGER NOT NULL CHECK (value >= 0),
  PRIMARY KEY (trend_slug, subject_url, metric, observed_on)
);

CREATE TABLE IF NOT EXISTS trend_query_embeddings (
  query TEXT NOT NULL,
  model TEXT NOT NULL,
  embedding REAL[] NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (query, model)
);

CREATE TABLE IF NOT EXISTS trend_releases (
  trend_slug TEXT NOT NULL REFERENCES trends(slug),
  subject_url TEXT NOT NULL,
  tag TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (trend_slug, subject_url, tag)
);
