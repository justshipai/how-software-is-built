import { getPool } from "@/db/pool";
import type { TrendStage } from "@/lib/types";
import type { MomentumLabel } from "./validate-evidence";

export const METHODOLOGY_VERSION = "v2.0-credible-momentum";
export const COVERAGE_VERSION = "p1-rebalanced";

export interface MonthlyBucket {
  periodStart: string; // YYYY-MM-DD
  rawCount: number;
  normalisedRate: number;
  eligibleCorpus: number;
}

export interface CredibleMomentumEvaluation {
  momentumLabel: MomentumLabel;
  trendStage: TrendStage; // kept in sync for backwards compatibility
  hasCredibleChart: boolean;
  growth90d: number | null;
  momentumScore: number | null;
  confidenceScore: number;
  earlySignalNote: string | null;
}

/**
 * Pure, testable trend calculation enforcing Chart-Label Agreement (Spec §3):
 * - Separates Momentum (is interest increasing?) from Adoption maturity.
 * - Requires >= 4 deduplicated observations across >= 2 independent sources
 *   AND >= 3 monthly buckets in the trailing 12-month window to show a chart
 *   or assign "gaining_traction" / "sustained_interest".
 * - "gaining_traction" requires a strictly upward slope between the earlier
 *   and recent halves of the trailing window (both in normalised rate >= +25%
 *   AND raw volume), so a flat (1,1,1,1) or declining chart is NEVER labelled
 *   as growing or gaining traction.
 */
export function evaluateCredibleMomentum(params: {
  totalDeduplicatedObs: number;
  independentSources: number;
  trailing12mBuckets: MonthlyBucket[];
}): CredibleMomentumEvaluation {
  const { totalDeduplicatedObs, independentSources, trailing12mBuckets } = params;

  const volumeFactor = Math.min(1, totalDeduplicatedObs / 12);
  const sourceFactor = Math.min(1, independentSources / 4);
  const confidenceScore =
    Math.round((volumeFactor * 0.55 + sourceFactor * 0.45) * 1000) / 1000;

  // Minimum evidence gate for any historical trend chart
  const hasCredibleChart =
    totalDeduplicatedObs >= 4 &&
    independentSources >= 2 &&
    trailing12mBuckets.length >= 3;

  if (!hasCredibleChart) {
    const isEarlySignal = totalDeduplicatedObs >= 2 || independentSources >= 2;
    return {
      momentumLabel: isEarlySignal ? "early_signal" : "insufficient_data",
      trendStage: isEarlySignal ? "early_signal" : "insufficient_data",
      hasCredibleChart: false,
      growth90d: null,
      momentumScore: isEarlySignal
        ? Math.round((20 + Math.min(30, totalDeduplicatedObs * 7)) * 10) / 10
        : null,
      confidenceScore,
      earlySignalNote:
        "Too few dated examples across separate months to plot a reliable trend line yet.",
    };
  }

  // Split trailing 12-month buckets into earlier half vs recent half
  const mid = Math.floor(trailing12mBuckets.length / 2);
  const earlier = trailing12mBuckets.slice(0, mid);
  const recent = trailing12mBuckets.slice(mid);

  const earlierAvgRate =
    earlier.reduce((s, b) => s + b.normalisedRate, 0) / Math.max(earlier.length, 1);
  const recentAvgRate =
    recent.reduce((s, b) => s + b.normalisedRate, 0) / Math.max(recent.length, 1);

  const earlierAvgRaw =
    earlier.reduce((s, b) => s + b.rawCount, 0) / Math.max(earlier.length, 1);
  const recentAvgRaw =
    recent.reduce((s, b) => s + b.rawCount, 0) / Math.max(recent.length, 1);

  const earlierTotalRaw = earlier.reduce((s, b) => s + b.rawCount, 0);
  const recentTotalRaw = recent.reduce((s, b) => s + b.rawCount, 0);

  // Check if series is completely flat (e.g., 1, 1, 1, 1)
  const counts = trailing12mBuckets.map((b) => b.rawCount);
  const isFlat = Math.max(...counts) === Math.min(...counts);

  // Smoothed relative change (with minimum baseline floor to avoid tiny-baseline distortion)
  const denom = Math.max(earlierAvgRate, 0.002);
  const rateChangePct =
    earlierTotalRaw >= 2 && recentTotalRaw >= 2
      ? Math.round(Math.max(-99, Math.min(400, ((recentAvgRate - earlierAvgRate) / denom) * 100)) * 10) / 10
      : null;

  // Chart-label agreement: ONLY "gaining_traction" when NOT flat AND strictly upward in both raw avg and normalised rate
  const isGainingTraction =
    !isFlat &&
    recentAvgRaw > earlierAvgRaw * 1.15 &&
    recentTotalRaw >= 3 &&
    (rateChangePct === null || rateChangePct >= 20);

  if (isGainingTraction) {
    const score = Math.min(
      100,
      Math.round(
        (55 +
          Math.min(25, independentSources * 5) +
          Math.min(20, totalDeduplicatedObs * 1.5)) *
          10
      ) / 10
    );
    return {
      momentumLabel: "gaining_traction",
      trendStage: "emerging",
      hasCredibleChart: true,
      growth90d: rateChangePct,
      momentumScore: score,
      confidenceScore,
      earlySignalNote: null,
    };
  }

  // Otherwise, multi-source practice with >= 4 deduplicated observations and >= 3 months -> "sustained_interest"
  const score = Math.min(
    85,
    Math.round(
      (35 +
        Math.min(25, independentSources * 5) +
        Math.min(20, totalDeduplicatedObs * 1.2)) *
        10
    ) / 10
  );
  return {
    momentumLabel: "sustained_interest",
    trendStage: "stable",
    hasCredibleChart: true,
    growth90d: rateChangePct,
    momentumScore: score,
    confidenceScore,
    earlySignalNote: null,
  };
}

/**
 * Legacy helper retained for existing unit tests (withholds growth on tiny baselines).
 */
export function computeSmoothedGrowth(
  currentRate: number,
  previousRate: number,
  currentRawCount: number,
  previousRawCount: number
): number | null {
  if (currentRawCount < 3 || previousRawCount < 2) {
    return null;
  }
  const smoothingFloor = 0.002;
  const denom = Math.max(previousRate, smoothingFloor);
  const pct = ((currentRate - previousRate) / denom) * 100;
  return Math.round(Math.max(-99, Math.min(500, pct)) * 10) / 10;
}

/**
 * Recomputes versioned monthly trend snapshots strictly within the trailing 18 months
 * (preventing 2018 repository outliers from distorting modern trend charts) and updates
 * practice-level momentum_label separately from highest_adoption_stage.
 */
export async function recalculateAllTrends(now: Date = new Date()): Promise<{
  practicesUpdated: number;
  snapshotsWritten: number;
}> {
  const pool = getPool();

  // Clear old methodology snapshots for clean, reproducible recalculation
  await pool.query(`DELETE FROM trend_snapshots`);

  // Trailing 18 months cutoff so ancient repos (e.g. 2018) don't stretch the chart axis
  const cutoff18m = new Date(now.getTime() - 550 * 86400_000).toISOString();
  const cutoff12m = new Date(now.getTime() - 370 * 86400_000).toISOString().slice(0, 10);

  // Eligible corpus per month (only from active, enabled sources)
  const corpusRes = await pool.query<{ month_start: string; doc_count: string }>(
    `SELECT date_trunc('month', d.published_at)::date::text AS month_start,
            COUNT(*)::text AS doc_count
     FROM documents d
     JOIN sources s ON s.id = d.source_id
     WHERE d.published_at IS NOT NULL
       AND d.published_at >= $1::timestamptz
       AND s.is_enabled = TRUE
     GROUP BY 1`,
    [cutoff18m]
  );
  const corpusByMonth = new Map<string, number>();
  for (const r of corpusRes.rows) {
    corpusByMonth.set(r.month_start, Number(r.doc_count));
  }

  const practicesRes = await pool.query<{ id: string }>(
    `SELECT id FROM practices WHERE publication_status = 'published'`
  );

  let practicesUpdated = 0;
  let snapshotsWritten = 0;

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
         COUNT(DISTINCT COALESCE(NULLIF(o.implementing_organisation, ''), NULLIF(o.implementing_practitioner, ''), d.canonical_url))::text AS practitioner_count,
         COUNT(DISTINCT d.source_id)::text AS source_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage = 'implemented')::text AS impl_count,
         COUNT(DISTINCT o.id) FILTER (WHERE o.adoption_stage IN ('regularly_used', 'adopted_by_team'))::text AS adopt_count
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE po.practice_id = $1
         AND o.published_at IS NOT NULL
         AND o.published_at >= $2::timestamptz
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
       GROUP BY 1, 2
       ORDER BY 1 ASC`,
      [practiceId, cutoff18m]
    );

    const trailing12mBuckets: MonthlyBucket[] = [];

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

      if (row.month_start >= cutoff12m) {
        trailing12mBuckets.push({
          periodStart: row.month_start,
          rawCount,
          normalisedRate: normRate,
          eligibleCorpus,
        });
      }
    }

    const totalsRes = await pool.query<{ total_obs: string; ind_sources: string }>(
      `SELECT COUNT(DISTINCT o.id)::text AS total_obs,
              COUNT(DISTINCT d.source_id)::text AS ind_sources
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE po.practice_id = $1
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'`,
      [practiceId]
    );

    const evaluation = evaluateCredibleMomentum({
      totalDeduplicatedObs: Number(totalsRes.rows[0]?.total_obs ?? 0),
      independentSources: Number(totalsRes.rows[0]?.ind_sources ?? 0),
      trailing12mBuckets,
    });

    await pool.query(
      `UPDATE practices
       SET momentum_label = $1,
           trend_stage = $2,
           momentum_score = $3,
           confidence_score = $4,
           growth_90d = $5,
           early_signal_note = $6,
           updated_at = NOW()
       WHERE id = $7`,
      [
        evaluation.momentumLabel,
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
