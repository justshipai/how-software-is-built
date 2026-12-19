-- Builder Trends v1.2: Evidence provenance, separated momentum/adoption, curated collections & weekly briefings

-- 1. Granular attribution & evidence provenance on observations
ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS source_author TEXT,
  ADD COLUMN IF NOT EXISTS source_publisher TEXT,
  ADD COLUMN IF NOT EXISTS implementing_practitioner TEXT,
  ADD COLUMN IF NOT EXISTS implementing_organisation TEXT,
  ADD COLUMN IF NOT EXISTS implementation_date DATE,
  ADD COLUMN IF NOT EXISTS discovered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS evidence_origin TEXT NOT NULL DEFAULT 'independent_practitioner',
  ADD COLUMN IF NOT EXISTS commercial_affiliation TEXT,
  ADD COLUMN IF NOT EXISTS validation_flags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

CREATE INDEX IF NOT EXISTS idx_observations_evidence_origin ON observations(evidence_origin);

-- 2. Separated momentum label, workflow shift & traceable insights on practices
ALTER TABLE practices
  ADD COLUMN IF NOT EXISTS momentum_label TEXT NOT NULL DEFAULT 'insufficient_data',
  ADD COLUMN IF NOT EXISTS workflow_shift JSONB,
  ADD COLUMN IF NOT EXISTS insight_claims JSONB NOT NULL DEFAULT '[]'::jsonb;

CREATE INDEX IF NOT EXISTS idx_practices_momentum_label ON practices(momentum_label);

-- 3. Richer editorial structure on curated collections
ALTER TABLE collections
  ADD COLUMN IF NOT EXISTS how_they_relate TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS emerging_patterns TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS curated_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- 4. Weekly Intelligence Briefing (newsletter-ready data model)
CREATE TABLE IF NOT EXISTS weekly_briefings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  edition_number INTEGER NOT NULL UNIQUE,
  edition_date DATE NOT NULL,
  week_start DATE NOT NULL,
  week_end DATE NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published', -- 'draft' | 'published'
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS briefing_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  briefing_id UUID NOT NULL REFERENCES weekly_briefings(id) ON DELETE CASCADE,
  category TEXT NOT NULL, -- 'new_practice' | 'new_evidence' | 'notable_implementation' | 'emerging_approach' | 'enabling_capability' | 'assumption_challenged'
  headline TEXT NOT NULL,
  what_happened TEXT NOT NULL,
  why_it_matters TEXT NOT NULL,
  practice_id UUID REFERENCES practices(id) ON DELETE SET NULL,
  observation_id UUID REFERENCES observations(id) ON DELETE SET NULL,
  source_url TEXT NOT NULL,
  source_name TEXT NOT NULL,
  source_published_at TIMESTAMPTZ NOT NULL,
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_briefing_items_briefing ON briefing_items(briefing_id, display_order ASC);
