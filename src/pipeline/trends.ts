import { getPool } from "@/db/pool";
import type { TrendStage } from "@/lib/types";
import type { MomentumLabel } from "./validate-evidence";
import {
  buildContinuousMonthRange,
  formatMonthShort,
  monthEndFromStart,
} from "@/lib/time-series";

export const METHODOLOGY_VERSION = "v3.0-verified-monitored-momentum";
export const COVERAGE_VERSION = "p3-verified-integrity";

export interface MonthlyBucket {
  periodStart: string; // YYYY-MM-DD
  rawCount: number;
  verifiedImplCount?: number;
  normalisedRate: number;
  eligibleCorpus: number;
  publisherCount?: number;
}

export interface CredibleMomentumEvaluation {
  momentumLabel: MomentumLabel;
  trendStage: TrendStage;
  hasCredibleChart: boolean;
  growth90d: number | null;
  momentumScore: number | null;
  confidenceScore: number;
  earlySignalNote: string | null;
  momentumExplanation: string;
}

/**
 * Pure, testable momentum calculation enforcing strict Integrity Release Gates:
 * - Computed ONLY on deduplicated, verified `collection_mode = 'monitored'` observations
 *   (excludes targeted backfill, open discovery, rejected, and duplicate records).
 * - Excludes the incomplete current calendar month from slope comparisons so partial
 *   months are never compared directly against complete months.
 * - Requires >= 3 independent publishers (prevents single-publisher bursts like NN/g
 *   from triggering positive momentum).
 * - Requires >= 2 verified actual implementations/experiments/repeated-use examples
 *   (educational explanations and recommendations alone cannot drive adoption momentum).
 * - NEVER allows null rateChangePct to trigger "gaining_traction".
 * - Produces a factual, evidence-backed `momentumExplanation`.
 */
export function evaluateCredibleMomentum(params: {
  totalDeduplicatedObs: number;
  independentSources: number;
  verifiedImplCount?: number;
  trailing12mBuckets: MonthlyBucket[];
  excludeIncompleteCurrentMonth?: string; // YYYY-MM-01
}): CredibleMomentumEvaluation {
  const {
    totalDeduplicatedObs,
    independentSources,
    verifiedImplCount = totalDeduplicatedObs,
    trailing12mBuckets,
    excludeIncompleteCurrentMonth,
  } = params;

  const comparableBuckets = excludeIncompleteCurrentMonth
    ? trailing12mBuckets.filter((b) => b.periodStart < excludeIncompleteCurrentMonth)
    : trailing12mBuckets;

  const volumeFactor = Math.min(1, totalDeduplicatedObs / 12);
  const sourceFactor = Math.min(1, independentSources / 5);
  const confidenceScore =
    Math.round((volumeFactor * 0.55 + sourceFactor * 0.45) * 1000) / 1000;

  const activeMonths = comparableBuckets.filter((b) => b.rawCount > 0).length;

  // Strict evidence gate for displaying a chart OR claiming sustained/gaining momentum
  const hasCredibleChart =
    totalDeduplicatedObs >= 4 &&
    independentSources >= 3 &&
    activeMonths >= 3;

  if (!hasCredibleChart) {
    const isEarlySignal = totalDeduplicatedObs >= 2 || independentSources >= 2;
    const reasons: string[] = [];
    if (totalDeduplicatedObs < 4) reasons.push(`${totalDeduplicatedObs} monitored example(s) (need 4+)`);
    if (independentSources < 3) reasons.push(`${independentSources} independent publisher(s) (need 3+)`);
    if (activeMonths < 3) reasons.push(`${activeMonths} complete active month(s) (need 3+)`);
    const explanation = `Insufficient comparable evidence for momentum: ${reasons.join(", ")}. Targeted historical research and educational explanations are excluded from momentum.`;
    return {
      momentumLabel: isEarlySignal ? "early_signal" : "insufficient_data",
      trendStage: isEarlySignal ? "early_signal" : "insufficient_data",
      hasCredibleChart: false,
      growth90d: null,
      momentumScore: isEarlySignal
        ? Math.round((20 + Math.min(25, totalDeduplicatedObs * 6)) * 10) / 10
        : null,
      confidenceScore,
      earlySignalNote: explanation,
      momentumExplanation: explanation,
    };
  }

  // Split complete comparable months into earlier half vs recent half
  const mid = Math.floor(comparableBuckets.length / 2);
  const earlier = comparableBuckets.slice(0, mid);
  const recent = comparableBuckets.slice(mid);

  const earlierTotalRaw = earlier.reduce((s, b) => s + b.rawCount, 0);
  const recentTotalRaw = recent.reduce((s, b) => s + b.rawCount, 0);
  const earlierAvgRaw = earlierTotalRaw / Math.max(earlier.length, 1);
  const recentAvgRaw = recentTotalRaw / Math.max(recent.length, 1);

  const earlierAvgRate =
    earlier.reduce((s, b) => s + b.normalisedRate, 0) / Math.max(earlier.length, 1);
  const recentAvgRate =
    recent.reduce((s, b) => s + b.normalisedRate, 0) / Math.max(recent.length, 1);

  const counts = comparableBuckets.map((b) => b.rawCount);
  const isFlat = Math.max(...counts) === Math.min(...counts);

  // Strict non-null smoothed rate change (baseline must have >= 2 obs in each half!)
  const denom = Math.max(earlierAvgRate, 0.002);
  const rateChangePct =
    earlierTotalRaw >= 2 && recentTotalRaw >= 2
      ? Math.round(
          Math.max(-99, Math.min(400, ((recentAvgRate - earlierAvgRate) / denom) * 100)) * 10
        ) / 10
      : null;

  const firstMonthLabel = formatMonthShort(comparableBuckets[0].periodStart);
  const lastMonthLabel = formatMonthShort(
    comparableBuckets[comparableBuckets.length - 1].periodStart
  );

  // Strict chart-label agreement:
  // - NEVER trigger gaining_traction when rateChangePct is null
  // - Require >= 2 verified actual implementations/experiments
  // - Require recentAvgRaw > earlierAvgRaw * 1.15 AND rateChangePct >= 20
  // - Reject single-spike collapses where last complete month drops back to 1
  const lastBucketRaw = comparableBuckets[comparableBuckets.length - 1].rawCount;
  const peakBucketRaw = Math.max(...counts);
  const isSingleSpikeCollapse = peakBucketRaw >= 4 && lastBucketRaw <= 1 && recent.length >= 2;

  const isGainingTraction =
    !isFlat &&
    !isSingleSpikeCollapse &&
    verifiedImplCount >= 2 &&
    rateChangePct !== null &&
    rateChangePct >= 20 &&
    recentAvgRaw > earlierAvgRaw * 1.15 &&
    recentTotalRaw >= 3;

  if (isGainingTraction) {
    const score = Math.min(
      100,
      Math.round(
        (55 +
          Math.min(25, independentSources * 4) +
          Math.min(20, verifiedImplCount * 2)) *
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
      momentumExplanation: `${totalDeduplicatedObs} monitored examples (${verifiedImplCount} verified usage/experiments) across ${independentSources} independent publishers between ${firstMonthLabel} and ${lastMonthLabel}; recent normalised rate rose +${rateChangePct}% versus earlier comparable months.`,
    };
  }

  const score = Math.min(
    85,
    Math.round(
      (35 +
        Math.min(25, independentSources * 4) +
        Math.min(20, totalDeduplicatedObs * 1.2)) *
        10
    ) / 10
  );
  const rateNote = isSingleSpikeCollapse
    ? "single-month spike not sustained"
    : rateChangePct !== null
      ? `normalised change ${rateChangePct >= 0 ? "+" : ""}${rateChangePct}%`
      : "baseline too small for reliable % change";

  return {
    momentumLabel: "sustained_interest",
    trendStage: "stable",
    hasCredibleChart: true,
    growth90d: rateChangePct,
    momentumScore: score,
    confidenceScore,
    earlySignalNote: null,
    momentumExplanation: `${totalDeduplicatedObs} monitored examples (${verifiedImplCount} verified usage/experiments) across ${independentSources} independent publishers (${firstMonthLabel} to ${lastMonthLabel}; ${rateNote}).`,
  };
}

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
 * on deduplicated, verified `collection_mode = 'monitored'` observations only.
 * Writes continuous calendar months (with 0 for quiet months) and excludes the
 * incomplete current month from slope evaluation.
 */
export async function recalculateAllTrends(now: Date = new Date()): Promise<{
  practicesUpdated: number;
  snapshotsWritten: number;
}> {
  const pool = getPool();
  await pool.query(`DELETE FROM trend_snapshots`);

  const cutoff18m = new Date(now.getTime() - 550 * 86400_000).toISOString();
  const cutoff12m = new Date(now.getTime() - 370 * 86400_000).toISOString().slice(0, 10);
  const currentMonthStart = `${now.toISOString().slice(0, 7)}-01`;

  // Denominator: total active monitored documents published per month
  const corpusRes = await pool.query<{ month_start: string; doc_count: string }>(
    `SELECT date_trunc('month', d.published_at)::date::text AS month_start,
            COUNT(*)::text AS doc_count
     FROM documents d
     JOIN sources s ON s.id = d.source_id
     WHERE d.published_at IS NOT NULL
       AND d.published_at >= $1::timestamptz
       AND d.collection_mode = 'monitored'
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
    // Deduplicate by canonical_url per practice per month so multiple obs from one article = 1
    const monthlyRes = await pool.query<{
      month_start: string;
      doc_count: string;
      verified_impl_count: string;
      publisher_count: string;
      adopt_count: string;
    }>(
      `SELECT
         date_trunc('month', o.published_at)::date::text AS month_start,
         COUNT(DISTINCT d.canonical_url)::text AS doc_count,
         COUNT(DISTINCT d.canonical_url) FILTER (
           WHERE COALESCE(o.verification_category, 'actual_implementation')
                 IN ('experiment', 'actual_implementation', 'repeated_usage', 'documented_outcome')
         )::text AS verified_impl_count,
         COUNT(DISTINCT COALESCE(NULLIF(o.source_publisher, ''), s.name))::text AS publisher_count,
         COUNT(DISTINCT d.canonical_url) FILTER (
           WHERE o.adoption_stage IN ('regularly_used', 'adopted_by_team')
         )::text AS adopt_count
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id
       WHERE po.practice_id = $1
         AND o.published_at IS NOT NULL
         AND o.published_at >= $2::timestamptz
         AND o.collection_mode = 'monitored'
         AND d.collection_mode = 'monitored'
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
         AND COALESCE(o.verification_status, 'pending') <> 'rejected'
         AND COALESCE(o.verification_polarity, 'positive') <> 'negative'
       GROUP BY 1
       ORDER BY 1 ASC`,
      [practiceId, cutoff18m]
    );

    const byMonth = new Map(monthlyRes.rows.map((r) => [r.month_start, r]));
    const trailing12mBuckets: MonthlyBucket[] = [];

    if (monthlyRes.rows.length > 0) {
      const firstMonth = monthlyRes.rows[0].month_start;
      const lastActiveMonth = monthlyRes.rows[monthlyRes.rows.length - 1].month_start;
      const endMonth = lastActiveMonth > currentMonthStart ? lastActiveMonth : currentMonthStart;
      const continuousMonths = buildContinuousMonthRange(firstMonth, endMonth);

      for (const monthStart of continuousMonths) {
        const row = byMonth.get(monthStart);
        const eligibleCorpus = corpusByMonth.get(monthStart) ?? 1;
        const rawCount = row ? Number(row.doc_count) : 0;
        const verifiedImpl = row ? Number(row.verified_impl_count) : 0;
        const pubCount = row ? Number(row.publisher_count) : 0;
        const normRate = eligibleCorpus > 0 ? rawCount / eligibleCorpus : 0;
        const monthEnd = monthEndFromStart(monthStart);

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
            monthStart,
            monthEnd,
            rawCount,
            normRate,
            eligibleCorpus,
            pubCount,
            pubCount,
            verifiedImpl,
            row ? Number(row.adopt_count) : 0,
            METHODOLOGY_VERSION,
            COVERAGE_VERSION,
          ]
        );
        snapshotsWritten++;

        if (monthStart >= cutoff12m) {
          trailing12mBuckets.push({
            periodStart: monthStart,
            rawCount,
            verifiedImplCount: verifiedImpl,
            normalisedRate: normRate,
            eligibleCorpus,
            publisherCount: pubCount,
          });
        }
      }
    }

    const totalsRes = await pool.query<{
      uniq_docs: string;
      ind_publishers: string;
      verified_impls: string;
    }>(
      `SELECT COUNT(DISTINCT d.canonical_url)::text AS uniq_docs,
              COUNT(DISTINCT COALESCE(NULLIF(o.source_publisher, ''), s.name))::text AS ind_publishers,
              COUNT(DISTINCT d.canonical_url) FILTER (
                WHERE COALESCE(o.verification_category, 'actual_implementation')
                      IN ('experiment', 'actual_implementation', 'repeated_usage', 'documented_outcome')
              )::text AS verified_impls
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id
       WHERE po.practice_id = $1
         AND o.collection_mode = 'monitored'
         AND d.collection_mode = 'monitored'
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
         AND COALESCE(o.verification_status, 'pending') <> 'rejected'
         AND COALESCE(o.verification_polarity, 'positive') <> 'negative'`,
      [practiceId]
    );

    const evaluation = evaluateCredibleMomentum({
      totalDeduplicatedObs: Number(totalsRes.rows[0]?.uniq_docs ?? 0),
      independentSources: Number(totalsRes.rows[0]?.ind_publishers ?? 0),
      verifiedImplCount: Number(totalsRes.rows[0]?.verified_impls ?? 0),
      trailing12mBuckets,
      excludeIncompleteCurrentMonth: currentMonthStart,
    });

    await pool.query(
      `UPDATE practices
       SET momentum_label = $1,
           trend_stage = $2,
           momentum_score = $3,
           confidence_score = $4,
           growth_90d = $5,
           early_signal_note = $6,
           momentum_explanation = $7,
           updated_at = NOW()
       WHERE id = $8`,
      [
        evaluation.momentumLabel,
        evaluation.trendStage,
        evaluation.momentumScore,
        evaluation.confidenceScore,
        evaluation.growth90d,
        evaluation.earlySignalNote,
        evaluation.momentumExplanation,
        practiceId,
      ]
    );
    practicesUpdated++;
  }

  return { practicesUpdated, snapshotsWritten };
}
