-- Builder Trends v1.5: Independent evidence verification, practice nature separation,
-- defensible independence metrics, and momentum integrity.

-- 1. Independent verification columns on observations (auditable, non-destructive)
ALTER TABLE observations
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'pending',
  -- 'pending' | 'accepted' | 'reclassified' | 'rejected' | 'needs_review'
  ADD COLUMN IF NOT EXISTS verification_category TEXT,
  -- 'capability_availability' | 'educational_explanation' | 'recommendation' | 'experiment' | 'actual_implementation' | 'repeated_usage' | 'documented_outcome' | 'irrelevant_or_wrong'
  ADD COLUMN IF NOT EXISTS verification_polarity TEXT,
  -- 'positive' | 'negative' | 'hypothetical' | 'ambiguous'
  ADD COLUMN IF NOT EXISTS verification_reason TEXT,
  ADD COLUMN IF NOT EXISTS verification_model TEXT,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_observations_verification_status ON observations(verification_status);

-- 2. Immutable verification audit log
CREATE TABLE IF NOT EXISTS evidence_verifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  observation_id UUID NOT NULL REFERENCES observations(id) ON DELETE CASCADE,
  practice_id UUID REFERENCES practices(id) ON DELETE SET NULL,
  original_adoption_stage TEXT,
  original_evidence_type TEXT,
  original_reported_outcome TEXT,
  decision TEXT NOT NULL, -- 'accepted' | 'reclassified' | 'rejected' | 'needs_review'
  evidence_category TEXT NOT NULL,
  polarity TEXT NOT NULL,
  supports_specific_practice BOOLEAN NOT NULL,
  quote_substantiates BOOLEAN NOT NULL,
  actual_usage_occurred BOOLEAN NOT NULL,
  recommended_adoption_stage TEXT,
  outcome_supported BOOLEAN,
  reasoning TEXT NOT NULL,
  model_version TEXT NOT NULL,
  verified_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_evidence_verifications_obs ON evidence_verifications(observation_id, verified_at DESC);

-- 3. Separate Nature, Editorial status, Independence metrics, and Momentum explanation on practices
ALTER TABLE practices
  ADD COLUMN IF NOT EXISTS practice_nature TEXT NOT NULL DEFAULT 'evolving', -- 'emerging' | 'evolving' | 'established'
  ADD COLUMN IF NOT EXISTS nature_rationale TEXT,
  ADD COLUMN IF NOT EXISTS editorial_status TEXT NOT NULL DEFAULT 'primary', -- 'primary' | 'archived_established' | 'needs_review'
  ADD COLUMN IF NOT EXISTS momentum_explanation TEXT,
  ADD COLUMN IF NOT EXISTS verified_example_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS verified_implementation_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unique_document_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS independent_publisher_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS independent_org_count INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_practices_editorial_status ON practices(editorial_status, practice_nature);

-- 4. Repair leaked collection_mode on observations whose parent document is targeted_backfill
UPDATE observations o
SET collection_mode = d.collection_mode
FROM documents d
WHERE o.document_id = d.id
  AND o.collection_mode <> d.collection_mode;
