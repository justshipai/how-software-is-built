import { getPool } from "@/db/pool";
import type { TrendStage } from "@/lib/types";
import type { MomentumLabel } from "./validate-evidence";
import {
  buildContinuousMonthRange,
  formatMonthShort,
  monthEndFromStart,
} from "@/lib/time-series";

export const METHODOLOGY_VERSION = "v3.1-fixed-cohort-verified-momentum";
export const COVERAGE_VERSION = "p4-fixed-cohort-verified";

export const COMPARABLE_COMPLETENESS_LEVELS = [
  "full_article",
  "discussion_with_article",
  "repo_readme",
  "transcript",
] as const;

export const VERIFIED_IMPLEMENTATION_CATEGORIES = [
  "experiment",
  "actual_implementation",
  "repeated_usage",
  "documented_outcome",
] as const;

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
 * - Computed ONLY on deduplicated, verified (accepted/reclassified)
 *   `collection_mode = 'monitored'` observations from a fixed source cohort
 *   with comparable full-content retrieval and extraction coverage in both
 *   halves of the comparison window.
 * - Excludes the incomplete current calendar month from slope comparisons.
 * - Pending / unverified observations NEVER count as verified implementations,
 *   adoption evidence, or momentum observations.
 * - Separates `early_signal` (credible verified evidence of an emerging or
 *   evolving way of working) from `insufficient_data` (not enough comparable
 *   evidence yet — never treated as evidence of emergence).
 * - Requires >= 3 independent publishers and >= 2 verified actual
 *   implementations/experiments before assigning `gaining_traction`.
 * - NEVER allows null rateChangePct to trigger `gaining_traction`.
 * - All counts and labels in `momentumExplanation` refer strictly to the
 *   exact comparison window and fixed cohort.
 */
export function evaluateCredibleMomentum(params: {
  totalDeduplicatedObs: number;
  independentSources: number;
  verifiedImplCount: number;
  trailing12mBuckets: MonthlyBucket[];
  excludeIncompleteCurrentMonth?: string; // YYYY-MM-01
  practiceNature?: string; // "emerging" | "evolving" | "established"
  fixedCohortSize?: number;
  allTimeVerifiedObs?: number;
}): CredibleMomentumEvaluation {
  const {
    totalDeduplicatedObs,
    independentSources,
    verifiedImplCount,
    trailing12mBuckets,
    excludeIncompleteCurrentMonth,
    practiceNature = "evolving",
    fixedCohortSize,
    allTimeVerifiedObs,
  } = params;

  const comparableBuckets = excludeIncompleteCurrentMonth
    ? trailing12mBuckets.filter((b) => b.periodStart < excludeIncompleteCurrentMonth)
    : trailing12mBuckets;

  const volumeFactor = Math.min(1, totalDeduplicatedObs / 12);
  const sourceFactor = Math.min(1, independentSources / 5);
  const confidenceScore =
    Math.round((volumeFactor * 0.55 + sourceFactor * 0.45) * 1000) / 1000;

  const activeMonths = comparableBuckets.filter((b) => b.rawCount > 0).length;
  const cohortClause = fixedCohortSize
    ? ` across the ${fixedCohortSize}-source fixed monitored cohort`
    : "";
  const windowLabel =
    comparableBuckets.length > 0
      ? `${formatMonthShort(comparableBuckets[0].periodStart)} to ${formatMonthShort(
          comparableBuckets[comparableBuckets.length - 1].periodStart
        )}`
      : null;

  // Strict evidence gate for displaying a chart OR claiming sustained/gaining momentum
  const hasCredibleChart =
    totalDeduplicatedObs >= 4 &&
    independentSources >= 3 &&
    activeMonths >= 3;

  if (!hasCredibleChart) {
    // Separate genuine early signals from mere insufficient longitudinal data:
    // Must be emerging/evolving AND have verified usage/experiment evidence.
    const isEmergingOrEvolving =
      practiceNature === "emerging" || practiceNature === "evolving";
    const isEarlySignal =
      isEmergingOrEvolving &&
      verifiedImplCount >= 1 &&
      (totalDeduplicatedObs >= 2 || independentSources >= 2);

    const reasons: string[] = [];
    if (totalDeduplicatedObs < 4) {
      reasons.push(`${totalDeduplicatedObs} cohort example(s) (need 4+)`);
    }
    if (independentSources < 3) {
      reasons.push(`${independentSources} independent publisher(s) (need 3+)`);
    }
    if (activeMonths < 3) {
      reasons.push(`${activeMonths} complete active month(s) (need 3+)`);
    }

    const allTimeNote =
      typeof allTimeVerifiedObs === "number" && allTimeVerifiedObs > totalDeduplicatedObs
        ? ` All-time verified examples: ${allTimeVerifiedObs}.`
        : "";

    if (isEarlySignal) {
      const windowPart = windowLabel ? ` (${windowLabel})` : "";
      const explanation = `Early signal: ${totalDeduplicatedObs} verified example(s) (${verifiedImplCount} usage/experiment) across ${independentSources} independent publisher(s)${cohortClause}${windowPart}. Not enough comparable history yet for a momentum trend (${reasons.join(", ")}).${allTimeNote}`;
      return {
        momentumLabel: "early_signal",
        trendStage: "early_signal",
        hasCredibleChart: false,
        growth90d: null,
        momentumScore:
          Math.round((20 + Math.min(25, totalDeduplicatedObs * 6)) * 10) / 10,
        confidenceScore,
        earlySignalNote: explanation,
        momentumExplanation: explanation,
      };
    }

    const explanation = `Not enough comparable data yet${cohortClause}: ${reasons.join(", ")}.${allTimeNote}`;
    return {
      momentumLabel: "insufficient_data",
      trendStage: "insufficient_data",
      hasCredibleChart: false,
      growth90d: null,
      momentumScore: null,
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

  // Strict non-null smoothed rate change (baseline must have >= 2 obs in each half)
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
  // - Require >= 2 verified actual implementations/experiments inside window
  // - Require recentAvgRaw > earlierAvgRaw * 1.15 AND rateChangePct >= 20
  // - Reject single-spike collapses where last complete month drops back to 1
  const lastBucketRaw = comparableBuckets[comparableBuckets.length - 1].rawCount;
  const peakBucketRaw = Math.max(...counts);
  const isSingleSpikeCollapse =
    peakBucketRaw >= 4 && lastBucketRaw <= 1 && recent.length >= 2;

  const isGainingTraction =
    !isFlat &&
    !isSingleSpikeCollapse &&
    verifiedImplCount >= 2 &&
    rateChangePct !== null &&
    rateChangePct >= 20 &&
    recentAvgRaw > earlierAvgRaw * 1.15 &&
    recentTotalRaw >= 3;

  const windowObsTotal = comparableBuckets.reduce((s, b) => s + b.rawCount, 0);
  const allTimeNote =
    typeof allTimeVerifiedObs === "number" && allTimeVerifiedObs > windowObsTotal
      ? ` All-time verified examples: ${allTimeVerifiedObs}.`
      : "";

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
      momentumExplanation: `${windowObsTotal} verified examples (${verifiedImplCount} usage/experiments) across ${independentSources} independent publishers${cohortClause} from ${firstMonthLabel} to ${lastMonthLabel}; normalised rate rose +${rateChangePct}% versus earlier comparable months.${allTimeNote}`,
    };
  }

  const score = Math.min(
    85,
    Math.round(
      (35 +
        Math.min(25, independentSources * 4) +
        Math.min(20, windowObsTotal * 1.2)) *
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
    momentumExplanation: `${windowObsTotal} verified examples (${verifiedImplCount} usage/experiments) across ${independentSources} independent publishers${cohortClause} (${firstMonthLabel} to ${lastMonthLabel}; ${rateNote}).${allTimeNote}`,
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

function shiftMonthStart(monthStart: string, deltaMonths: number): string {
  const [y, m] = monthStart.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;
}

/**
 * Recomputes versioned monthly trend snapshots using a **fixed source cohort**
 * across the trailing 12 complete calendar months:
 * - Only active monitored sources with >= 1 fully retrieved, extracted document
 *   in BOTH halves of the 12-month complete window belong to the cohort.
 * - Both the numerator (practice examples) AND the denominator (eligible corpus)
 *   are computed strictly from that identical fixed cohort and complete window.
 * - Only verified observations (`verification_status IN ('accepted', 'reclassified')`)
 *   count toward momentum, verified implementations, or publisher counts.
 * - Pending/unverified observations NEVER contribute.
 */
export async function recalculateAllTrends(now: Date = new Date()): Promise<{
  practicesUpdated: number;
  snapshotsWritten: number;
  fixedCohortSources: number;
  windowStart: string;
  windowEnd: string;
}> {
  const pool = getPool();
  await pool.query(`DELETE FROM trend_snapshots`);

  const currentMonthStart = `${now.toISOString().slice(0, 7)}-01`;
  const lastCompleteMonthStart = shiftMonthStart(currentMonthStart, -1);
  const windowStart = shiftMonthStart(lastCompleteMonthStart, -11); // 12 complete months
  const midpointMonthStart = shiftMonthStart(windowStart, 6); // 6m earlier / 6m recent
  const windowEnd = monthEndFromStart(lastCompleteMonthStart);

  // 1. Identify the fixed source cohort with comparable full-content retrieval &
  //    extraction coverage in BOTH halves of the 12-month complete window.
  const cohortRes = await pool.query<{ source_id: string }>(
    `SELECT d.source_id
     FROM documents d
     JOIN sources s ON s.id = d.source_id
     WHERE d.collection_mode = 'monitored'
       AND s.is_enabled = TRUE
       AND d.extraction_status = 'extracted'
       AND d.content_completeness = ANY($1::text[])
       AND d.published_at >= $2::timestamptz
       AND d.published_at < $3::timestamptz
     GROUP BY d.source_id
     HAVING COUNT(*) FILTER (WHERE d.published_at < $4::timestamptz) >= 1
        AND COUNT(*) FILTER (WHERE d.published_at >= $4::timestamptz) >= 1`,
    [
      [...COMPARABLE_COMPLETENESS_LEVELS],
      windowStart,
      currentMonthStart,
      midpointMonthStart,
    ]
  );
  const fixedCohortSourceIds = cohortRes.rows.map((r) => r.source_id);

  // 2. Denominator: monthly extracted full-content documents strictly from the fixed cohort
  const corpusByMonth = new Map<string, number>();
  if (fixedCohortSourceIds.length > 0) {
    const corpusRes = await pool.query<{ month_start: string; doc_count: string }>(
      `SELECT date_trunc('month', d.published_at)::date::text AS month_start,
              COUNT(DISTINCT d.canonical_url)::text AS doc_count
       FROM documents d
       WHERE d.collection_mode = 'monitored'
         AND d.source_id = ANY($1::uuid[])
         AND d.extraction_status = 'extracted'
         AND d.content_completeness = ANY($2::text[])
         AND d.published_at >= $3::timestamptz
         AND d.published_at < $4::timestamptz
       GROUP BY 1`,
      [
        fixedCohortSourceIds,
        [...COMPARABLE_COMPLETENESS_LEVELS],
        windowStart,
        currentMonthStart,
      ]
    );
    for (const r of corpusRes.rows) {
      corpusByMonth.set(r.month_start, Number(r.doc_count));
    }
  }

  const continuousWindowMonths = buildContinuousMonthRange(
    windowStart,
    lastCompleteMonthStart
  );

  const practicesRes = await pool.query<{
    id: string;
    practice_nature: string | null;
  }>(
    `SELECT id, practice_nature
     FROM practices
     WHERE publication_status = 'published'`
  );

  let practicesUpdated = 0;
  let snapshotsWritten = 0;

  for (const { id: practiceId, practice_nature: practiceNature } of practicesRes.rows) {
    // All-time verified example count (for clear distinction vs momentum-window counts)
    const allTimeRes = await pool.query<{ all_time_verified: string }>(
      `SELECT COUNT(DISTINCT d.canonical_url)::text AS all_time_verified
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE po.practice_id = $1
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
         AND o.verification_status IN ('accepted', 'reclassified')
         AND COALESCE(o.verification_polarity, 'positive') <> 'negative'`,
      [practiceId]
    );
    const allTimeVerifiedObs = Number(allTimeRes.rows[0]?.all_time_verified ?? 0);

    // Monthly fixed-cohort verified counts strictly inside [windowStart, currentMonthStart)
    const byMonth = new Map<
      string,
      {
        doc_count: string;
        verified_impl_count: string;
        publisher_count: string;
        adopt_count: string;
      }
    >();
    let windowUniqueDocs = 0;
    let windowVerifiedImpls = 0;
    let windowIndependentPublishers = 0;

    if (fixedCohortSourceIds.length > 0) {
      const [monthlyRes, windowTotalsRes] = await Promise.all([
        pool.query<{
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
               WHERE o.verification_category = ANY($5::text[])
             )::text AS verified_impl_count,
             COUNT(DISTINCT COALESCE(NULLIF(o.source_publisher, ''), s.name))::text AS publisher_count,
             COUNT(DISTINCT d.canonical_url) FILTER (
               WHERE o.verification_category IN ('repeated_usage', 'documented_outcome')
                 AND o.adoption_stage IN ('regularly_used', 'adopted_by_team')
             )::text AS adopt_count
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           JOIN documents d ON d.id = o.document_id
           JOIN sources s ON s.id = d.source_id
           WHERE po.practice_id = $1
             AND o.published_at IS NOT NULL
             AND o.published_at >= $2::timestamptz
             AND o.published_at < $3::timestamptz
             AND o.collection_mode = 'monitored'
             AND d.collection_mode = 'monitored'
             AND d.source_id = ANY($4::uuid[])
             AND d.extraction_status = 'extracted'
             AND d.content_completeness = ANY($6::text[])
             AND o.duplicate_group_id IS NULL
             AND o.review_status <> 'rejected'
             AND o.verification_status IN ('accepted', 'reclassified')
             AND COALESCE(o.verification_polarity, 'positive') <> 'negative'
           GROUP BY 1
           ORDER BY 1 ASC`,
          [
            practiceId,
            windowStart,
            currentMonthStart,
            fixedCohortSourceIds,
            [...VERIFIED_IMPLEMENTATION_CATEGORIES],
            [...COMPARABLE_COMPLETENESS_LEVELS],
          ]
        ),
        pool.query<{
          uniq_docs: string;
          ind_publishers: string;
          verified_impls: string;
        }>(
          `SELECT
             COUNT(DISTINCT d.canonical_url)::text AS uniq_docs,
             COUNT(DISTINCT COALESCE(NULLIF(o.source_publisher, ''), s.name))::text AS ind_publishers,
             COUNT(DISTINCT d.canonical_url) FILTER (
               WHERE o.verification_category = ANY($5::text[])
             )::text AS verified_impls
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           JOIN documents d ON d.id = o.document_id
           JOIN sources s ON s.id = d.source_id
           WHERE po.practice_id = $1
             AND o.published_at IS NOT NULL
             AND o.published_at >= $2::timestamptz
             AND o.published_at < $3::timestamptz
             AND o.collection_mode = 'monitored'
             AND d.collection_mode = 'monitored'
             AND d.source_id = ANY($4::uuid[])
             AND d.extraction_status = 'extracted'
             AND d.content_completeness = ANY($6::text[])
             AND o.duplicate_group_id IS NULL
             AND o.review_status <> 'rejected'
             AND o.verification_status IN ('accepted', 'reclassified')
             AND COALESCE(o.verification_polarity, 'positive') <> 'negative'`,
          [
            practiceId,
            windowStart,
            currentMonthStart,
            fixedCohortSourceIds,
            [...VERIFIED_IMPLEMENTATION_CATEGORIES],
            [...COMPARABLE_COMPLETENESS_LEVELS],
          ]
        ),
      ]);

      for (const r of monthlyRes.rows) {
        byMonth.set(r.month_start, r);
      }
      windowUniqueDocs = Number(windowTotalsRes.rows[0]?.uniq_docs ?? 0);
      windowIndependentPublishers = Number(windowTotalsRes.rows[0]?.ind_publishers ?? 0);
      windowVerifiedImpls = Number(windowTotalsRes.rows[0]?.verified_impls ?? 0);
    }

    const trailing12mBuckets: MonthlyBucket[] = [];

    if (windowUniqueDocs > 0) {
      for (const monthStart of continuousWindowMonths) {
        const row = byMonth.get(monthStart);
        const eligibleCorpus = corpusByMonth.get(monthStart) ?? 0;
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

    const evaluation = evaluateCredibleMomentum({
      totalDeduplicatedObs: windowUniqueDocs,
      independentSources: windowIndependentPublishers,
      verifiedImplCount: windowVerifiedImpls,
      trailing12mBuckets,
      excludeIncompleteCurrentMonth: currentMonthStart,
      practiceNature: practiceNature ?? "evolving",
      fixedCohortSize: fixedCohortSourceIds.length,
      allTimeVerifiedObs,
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

  return {
    practicesUpdated,
    snapshotsWritten,
    fixedCohortSources: fixedCohortSourceIds.length,
    windowStart,
    windowEnd,
  };
}
