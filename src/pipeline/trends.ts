import { getPool } from "@/db/pool";
import type { TrendStage } from "@/lib/types";

export const METHODOLOGY_VERSION = "v1.0-normalised";
export const COVERAGE_VERSION = "p0-initial";

export interface WindowMetrics {
  rawObservations: number;
  normalisedRate: number;
  eligibleCorpus: number;
  practitionerCount: number;
  independentSourceCount: number;
  implementationCount: number;
  adoptionEvidenceCount: number;
}

export interface TrendEvaluation {
  trendStage: TrendStage;
  momentumScore: number | null;
  confidenceScore: number;
  growth90d: number | null;
  earlySignalNote: string | null;
}

/**
 * Pure, testable trend classification & growth math (Spec §15).
 * Enforces minimum-volume thresholds so growth from 1 -> 4 observations
 * is classified as an Early Signal rather than a misleading "+300%" claim.
 */
export function computeSmoothedGrowth(
  currentRate: number,
  previousRate: number,
  currentRawCount: number,
  previousRawCount: number
): number | null {
  // Minimum-volume threshold to prevent misleading percentage growth from tiny baselines
  if (currentRawCount < 3 || previousRawCount < 2) {
    return null;
  }
  const smoothingFloor = 0.002;
  const denom = Math.max(previousRate, smoothingFloor);
  const pct = ((currentRate - previousRate) / denom) * 100;
  return Math.round(Math.max(-99, Math.min(500, pct)) * 10) / 10;
}

export function classifyPracticeTrend(params: {
  totalObservations: number;
  independentSources: number;
  practitionerCount: number;
  implementationCount: number;
  adoptionEvidenceCount: number;
  recent90d: WindowMetrics;
  prior90d: WindowMetrics;
  daysSinceFirstObserved: number | null;
}): TrendEvaluation {
  const {
    totalObservations,
    independentSources,
    practitionerCount,
    implementationCount,
    adoptionEvidenceCount,
    recent90d,
    prior90d,
    daysSinceFirstObserved,
  } = params;

  // Confidence score (0..1): independent of momentum
  const volumeFactor = Math.min(1, totalObservations / 15);
  const sourceFactor = Math.min(1, independentSources / 4);
  const adoptionFactor = Math.min(1, (implementationCount + adoptionEvidenceCount * 1.5) / 5);
  const confidenceScore =
    Math.round((volumeFactor * 0.4 + sourceFactor * 0.35 + adoptionFactor * 0.25) * 1000) /
    1000;

  if (totalObservations === 0) {
    return {
      trendStage: "insufficient_data",
      momentumScore: null,
      confidenceScore: 0,
      growth90d: null,
      earlySignalNote: null,
    };
  }

  const growth90d = computeSmoothedGrowth(
    recent90d.normalisedRate,
    prior90d.normalisedRate,
    recent90d.rawObservations,
    prior90d.rawObservations
  );

  // Insufficient history or small sample -> Early signal (never fabricated growth!)
  if (
    totalObservations < 4 ||
    independentSources < 2 ||
    (daysSinceFirstObserved !== null && daysSinceFirstObserved < 45)
  ) {
    const isEarlySignal =
      recent90d.rawObservations >= 1 &&
      (implementationCount >= 1 || adoptionEvidenceCount >= 1 || totalObservations >= 2);

    return {
      trendStage: isEarlySignal ? "early_signal" : "insufficient_data",
      momentumScore: isEarlySignal
        ? Math.round((25 + Math.min(35, totalObservations * 8 + implementationCount * 6)) * 10) /
          10
        : null,
      confidenceScore,
      growth90d: null, // Explicitly withheld when baseline is too small
      earlySignalNote: isEarlySignal
        ? `${totalObservations} observation${totalObservations === 1 ? "" : "s"} across ${independentSources} source${independentSources === 1 ? "" : "s"}${implementationCount > 0 ? ` including ${implementationCount} working implementation${implementationCount === 1 ? "" : "s"}` : ""}; insufficient historical baseline for a percentage growth claim.`
        : null,
    };
  }

  // Composite momentum score (0..100) reweighted across available components
  const practitionerScore = Math.min(100, (practitionerCount / 12) * 100);
  const implementationScore = Math.min(100, (implementationCount / 6) * 100);
  const adoptionScore = Math.min(100, (adoptionEvidenceCount / 4) * 100);
  const sourceBreadthScore = Math.min(100, (independentSources / 5) * 100);
  const growthBonus = growth90d !== null ? Math.max(-15, Math.min(25, growth90d / 6)) : 0;

  const rawMomentum =
    practitionerScore * 0.35 +
    implementationScore * 0.3 +
    adoptionScore * 0.2 +
    sourceBreadthScore * 0.15 +
    growthBonus;
  const momentumScore = Math.round(Math.max(0, Math.min(100, rawMomentum)) * 10) / 10;

  let trendStage: TrendStage = "emerging";
  if (growth90d !== null && growth90d <= -25) {
    trendStage = "declining";
  } else if (growth90d !== null && growth90d >= 40 && independentSources >= 3) {
    trendStage = "accelerating";
  } else if (
    totalObservations >= 12 &&
    adoptionEvidenceCount >= 3 &&
    (growth90d === null || Math.abs(growth90d) < 20)
  ) {
    trendStage = "established";
  } else if (growth90d !== null && Math.abs(growth90d) < 15) {
    trendStage = "stable";
  } else {
    trendStage = "emerging";
  }

  return {
    trendStage,
    momentumScore,
    confidenceScore,
    growth90d,
    earlySignalNote: null,
  };
}

/**
 * Recomputes versioned monthly trend snapshots and updates practice-level
 * momentum/confidence/stage fields strictly from dated observations.
 */
export async function recalculateAllTrends(now: Date = new Date()): Promise<{
  practicesUpdated: number;
  snapshotsWritten: number;
}> {
  const pool = getPool();

  // Compute monthly eligible document counts across the corpus for normalisation
  const corpusRes = await pool.query<{ month_start: string; doc_count: string }>(
    `SELECT date_trunc('month', published_at)::date::text AS month_start,
            COUNT(*)::text AS doc_count
     FROM documents
     WHERE published_at IS NOT NULL
     GROUP BY 1`
  );
  const corpusByMonth = new Map<string, number>();
  for (const r of corpusRes.rows) {
    corpusByMonth.set(r.month_start, Number(r.doc_count));
  }

  const practicesRes = await pool.query<{ id: string }>(
    `SELECT id FROM practices WHERE publication_status <> 'merged'`
  );

  let practicesUpdated = 0;
  let snapshotsWritten = 0;

  const nowMs = now.getTime();
  const d90 = new Date(nowMs - 90 * 86400_000).toISOString();
  const d180 = new Date(nowMs - 180 * 86400_000).toISOString();

  for (const { id: practiceId } of practicesRes.rows) {
    const monthlyRes = await pool.query<{
      month_start: string;
      month_end: string;
      raw_count: string;
      practitioner_count: string;
      source_count: string;
      impl_count: string;
      adopt_count: string;
    }>(
      `SELECT
         date_trunc('month', o.published_at)::date::text AS month_start,
         (date_trunc('month', o.published_at) + INTERVAL '1 month - 1 day')::date::text AS month_end,
         COUNT(DISTINCT o.id)::text AS raw_count,
         COUNT(DISTINCT COALESCE(NULLIF(o.organisation_name, ''), NULLIF(o.practitioner_name, ''), o.id::text))::text AS practitioner_count,
         COUNT(DISTINCT d.source_id)::text AS source_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage IN ('implemented', 'implementation'))::text AS impl_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage IN ('regularly_used', 'adopted_by_team', 'repeated_use', 'organisational_adoption'))::text AS adopt_count
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE po.practice_id = $1
         AND o.published_at IS NOT NULL
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
       GROUP BY 1, 2
       ORDER BY 1 ASC`,
      [practiceId]
    );

    for (const row of monthlyRes.rows) {
      const eligibleCorpus = corpusByMonth.get(row.month_start) ?? 1;
      const rawCount = Number(row.raw_count);
      const normRate = eligibleCorpus > 0 ? rawCount / eligibleCorpus : 0;

      await pool.query(
        `INSERT INTO trend_snapshots (
          practice_id, period_start, period_end, bucket_granularity,
          raw_observation_count, normalised_observation_rate, eligible_corpus_count,
          practitioner_count, independent_source_count, implementation_count,
          adoption_evidence_count, methodology_version, coverage_version
        ) VALUES ($1,$2,$3,'month',$4,$5,$6,$7,$8,$9,$10,$11,$12)
        ON CONFLICT (practice_id, period_start, period_end, bucket_granularity, methodology_version)
        DO UPDATE SET
          raw_observation_count = EXCLUDED.raw_observation_count,
          normalised_observation_rate = EXCLUDED.normalised_observation_rate,
          eligible_corpus_count = EXCLUDED.eligible_corpus_count,
          practitioner_count = EXCLUDED.practitioner_count,
          independent_source_count = EXCLUDED.independent_source_count,
          implementation_count = EXCLUDED.implementation_count,
          adoption_evidence_count = EXCLUDED.adoption_evidence_count,
          computed_at = NOW()`,
        [
          practiceId,
          row.month_start,
          row.month_end,
          rawCount,
          normRate,
          eligibleCorpus,
          Number(row.practitioner_count),
          Number(row.source_count),
          Number(row.impl_count),
          Number(row.adopt_count),
          METHODOLOGY_VERSION,
          COVERAGE_VERSION,
        ]
      );
      snapshotsWritten++;
    }

    // Aggregate totals & 90d windows for classification
    const aggRes = await pool.query<{
      total_obs: string;
      ind_sources: string;
      practitioners: string;
      impl_count: string;
      adopt_count: string;
      first_obs: Date | null;
      recent_90_obs: string;
      prior_90_obs: string;
    }>(
      `SELECT
         COUNT(DISTINCT o.id)::text AS total_obs,
         COUNT(DISTINCT d.source_id)::text AS ind_sources,
         COUNT(DISTINCT COALESCE(NULLIF(o.organisation_name, ''), NULLIF(o.practitioner_name, ''), o.id::text))::text AS practitioners,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage IN ('implemented', 'implementation'))::text AS impl_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage IN ('regularly_used', 'adopted_by_team', 'repeated_use', 'organisational_adoption'))::text AS adopt_count,
         MIN(o.published_at) AS first_obs,
         COUNT(DISTINCT o.id) FILTER (WHERE o.published_at >= $2::timestamptz)::text AS recent_90_obs,
         COUNT(DISTINCT o.id) FILTER (WHERE o.published_at >= $3::timestamptz AND o.published_at < $2::timestamptz)::text AS prior_90_obs
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE po.practice_id = $1 AND o.duplicate_group_id IS NULL AND o.review_status <> 'rejected'`,
      [practiceId, d90, d180]
    );

    const corpusWindows = await pool.query<{ recent_docs: string; prior_docs: string }>(
      `SELECT
         COUNT(*) FILTER (WHERE published_at >= $1::timestamptz)::text AS recent_docs,
         COUNT(*) FILTER (WHERE published_at >= $2::timestamptz AND published_at < $1::timestamptz)::text AS prior_docs
       FROM documents
       WHERE published_at IS NOT NULL`,
      [d90, d180]
    );

    const a = aggRes.rows[0];
    const recentCorpus = Math.max(1, Number(corpusWindows.rows[0]?.recent_docs ?? 1));
    const priorCorpus = Math.max(1, Number(corpusWindows.rows[0]?.prior_docs ?? 1));
    const recentObs = Number(a?.recent_90_obs ?? 0);
    const priorObs = Number(a?.prior_90_obs ?? 0);

    const daysSinceFirst = a?.first_obs
      ? Math.floor((nowMs - new Date(a.first_obs).getTime()) / 86400_000)
      : null;

    const evaluation = classifyPracticeTrend({
      totalObservations: Number(a?.total_obs ?? 0),
      independentSources: Number(a?.ind_sources ?? 0),
      practitionerCount: Number(a?.practitioners ?? 0),
      implementationCount: Number(a?.impl_count ?? 0),
      adoptionEvidenceCount: Number(a?.adopt_count ?? 0),
      recent90d: {
        rawObservations: recentObs,
        normalisedRate: recentObs / recentCorpus,
        eligibleCorpus: recentCorpus,
        practitionerCount: Number(a?.practitioners ?? 0),
        independentSourceCount: Number(a?.ind_sources ?? 0),
        implementationCount: Number(a?.impl_count ?? 0),
        adoptionEvidenceCount: Number(a?.adopt_count ?? 0),
      },
      prior90d: {
        rawObservations: priorObs,
        normalisedRate: priorObs / priorCorpus,
        eligibleCorpus: priorCorpus,
        practitionerCount: 0,
        independentSourceCount: 0,
        implementationCount: 0,
        adoptionEvidenceCount: 0,
      },
      daysSinceFirstObserved: daysSinceFirst,
    });

    await pool.query(
      `UPDATE practices
       SET trend_stage = $1,
           momentum_score = $2,
           confidence_score = $3,
           growth_90d = $4,
           early_signal_note = $5,
           updated_at = NOW()
       WHERE id = $6`,
      [
        evaluation.trendStage,
        evaluation.momentumScore,
        evaluation.confidenceScore,
        evaluation.growth90d,
        evaluation.earlySignalNote,
        practiceId,
      ]
    );
    practicesUpdated++;
  }

  return { practicesUpdated, snapshotsWritten };
}
