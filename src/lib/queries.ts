import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "./snapshot";
import type {
  AdoptionStage,
  Discipline,
  Practice,
  TrendSnapshot,
  TrendStage,
} from "./types";

export interface PracticeListFilters {
  discipline?: Discipline | "all";
  category?: string;
  trendStage?: TrendStage | "all";
  adoptionStage?: AdoptionStage | "all";
  technologyType?: "ai_enabled" | "non_ai" | "hybrid" | "all";
  search?: string;
  sort?: "momentum" | "newest" | "evidenced" | "fastest" | "alphabetical";
  limit?: number;
  offset?: number;
  includeDrafts?: boolean;
}

export interface PracticeRowDb {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  description: string;
  what_it_changes: string;
  disciplines: Discipline[];
  inputs: string[];
  outputs: string[];
  methods: string[];
  replaces: string[];
  artefacts: string[];
  workflow: Practice["workflow"];
  benefits: Practice["benefits"];
  limitations: Practice["limitations"];
  automation_level: Practice["automationLevel"];
  technology_type: Practice["technologyType"];
  first_observed_at: Date | null;
  last_observed_at: Date | null;
  observation_count: number;
  independent_source_count: number;
  practitioner_count: number;
  highest_adoption_stage: AdoptionStage;
  trend_stage: TrendStage;
  momentum_score: string | null;
  confidence_score: string | null;
  growth_30d: string | null;
  growth_90d: string | null;
  growth_365d: string | null;
  early_signal_note: string | null;
  publication_status: Practice["publicationStatus"];
  created_at: Date;
  updated_at: Date;
}

export function mapPracticeRow(
  r: PracticeRowDb,
  aliases: string[] = [],
  categories: string[] = []
): Practice {
  return {
    id: r.id,
    slug: r.slug,
    name: r.name,
    aliases,
    shortDescription: r.short_description,
    description: r.description,
    whatItChanges: r.what_it_changes,
    disciplines: r.disciplines ?? [],
    categories,
    inputs: r.inputs ?? [],
    outputs: r.outputs ?? [],
    methods: r.methods ?? [],
    replaces: r.replaces ?? [],
    artefacts: r.artefacts ?? [],
    workflow: Array.isArray(r.workflow) ? r.workflow : [],
    benefits: Array.isArray(r.benefits) ? r.benefits : [],
    limitations: Array.isArray(r.limitations) ? r.limitations : [],
    automationLevel: r.automation_level,
    technologyType: r.technology_type,
    firstObservedAt: r.first_observed_at ? r.first_observed_at.toISOString() : null,
    lastObservedAt: r.last_observed_at ? r.last_observed_at.toISOString() : null,
    observationCount: r.observation_count,
    independentSourceCount: r.independent_source_count,
    practitionerCount: r.practitioner_count,
    highestAdoptionStage: r.highest_adoption_stage,
    trendStage: r.trend_stage,
    momentumScore: r.momentum_score !== null ? Number(r.momentum_score) : null,
    confidenceScore: r.confidence_score !== null ? Number(r.confidence_score) : null,
    growth30d: r.growth_30d !== null ? Number(r.growth_30d) : null,
    growth90d: r.growth_90d !== null ? Number(r.growth_90d) : null,
    growth365d: r.growth_365d !== null ? Number(r.growth_365d) : null,
    earlySignalNote: r.early_signal_note,
    publicationStatus: r.publication_status,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function listPractices(
  filters: PracticeListFilters = {}
): Promise<{ items: Practice[]; total: number }> {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    let list = snap.practices.filter((p) =>
      filters.includeDrafts
        ? p.publicationStatus !== "merged" && p.publicationStatus !== "unpublished"
        : p.publicationStatus === "published"
    );

    if (filters.discipline && filters.discipline !== "all") {
      list = list.filter((p) => p.disciplines.includes(filters.discipline as Discipline));
    }
    if (filters.trendStage && filters.trendStage !== "all") {
      list = list.filter((p) => p.trendStage === filters.trendStage);
    }
    if (filters.adoptionStage && filters.adoptionStage !== "all") {
      list = list.filter((p) => p.highestAdoptionStage === filters.adoptionStage);
    }
    if (filters.technologyType && filters.technologyType !== "all") {
      list = list.filter((p) => p.technologyType === filters.technologyType);
    }
    if (filters.search && filters.search.trim().length > 0) {
      const q = filters.search.trim().toLowerCase();
      const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
      list = list.filter((p) => {
        const hay = `${p.name} ${p.shortDescription} ${p.description} ${p.inputs.join(" ")} ${p.outputs.join(" ")} ${p.aliases.join(" ")}`.toLowerCase();
        return hay.includes(q) || tokens.some((t) => hay.includes(t));
      });
    }

    list = [...list].sort((a, b) => {
      switch (filters.sort) {
        case "newest":
          return (b.firstObservedAt ?? b.createdAt).localeCompare(
            a.firstObservedAt ?? a.createdAt
          );
        case "evidenced":
          return (
            b.independentSourceCount - a.independentSourceCount ||
            b.observationCount - a.observationCount
          );
        case "fastest":
          return (b.growth90d ?? -999) - (a.growth90d ?? -999);
        case "alphabetical":
          return a.name.localeCompare(b.name);
        default:
          return (
            (b.momentumScore ?? -1) - (a.momentumScore ?? -1) ||
            b.independentSourceCount - a.independentSourceCount ||
            b.observationCount - a.observationCount
          );
      }
    });

    const limit = Math.min(filters.limit ?? 50, 200);
    const offset = Math.max(filters.offset ?? 0, 0);
    return { items: list.slice(offset, offset + limit), total: list.length };
  }

  const where: string[] = [];
  const params: unknown[] = [];
  let idx = 1;

  if (filters.includeDrafts) {
    where.push(`p.publication_status IN ('published', 'draft', 'in_review')`);
  } else {
    where.push(`p.publication_status = 'published'`);
  }

  if (filters.discipline && filters.discipline !== "all") {
    where.push(`$${idx} = ANY(p.disciplines)`);
    params.push(filters.discipline);
    idx++;
  }

  if (filters.trendStage && filters.trendStage !== "all") {
    where.push(`p.trend_stage = $${idx}`);
    params.push(filters.trendStage);
    idx++;
  }

  if (filters.adoptionStage && filters.adoptionStage !== "all") {
    where.push(`p.highest_adoption_stage = $${idx}`);
    params.push(filters.adoptionStage);
    idx++;
  }

  if (filters.technologyType && filters.technologyType !== "all") {
    where.push(`p.technology_type = $${idx}`);
    params.push(filters.technologyType);
    idx++;
  }

  if (filters.category) {
    where.push(
      `EXISTS (
        SELECT 1 FROM practice_categories pc
        JOIN categories c ON c.id = pc.category_id
        WHERE pc.practice_id = p.id AND c.slug = $${idx}
      )`
    );
    params.push(filters.category);
    idx++;
  }

  if (filters.search && filters.search.trim().length > 0) {
    where.push(
      `(p.search_tsv @@ websearch_to_tsquery('english', $${idx}) OR p.name ILIKE $${idx + 1} OR p.short_description ILIKE $${idx + 1})`
    );
    params.push(filters.search.trim(), `%${filters.search.trim()}%`);
    idx += 2;
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

  let orderBy =
    "p.momentum_score DESC NULLS LAST, p.independent_source_count DESC, p.observation_count DESC";
  switch (filters.sort) {
    case "newest":
      orderBy = "p.first_observed_at DESC NULLS LAST, p.created_at DESC";
      break;
    case "evidenced":
      orderBy = "p.independent_source_count DESC, p.observation_count DESC";
      break;
    case "fastest":
      orderBy = "p.growth_90d DESC NULLS LAST, p.momentum_score DESC NULLS LAST";
      break;
    case "alphabetical":
      orderBy = "p.name ASC";
      break;
  }

  const limit = Math.min(filters.limit ?? 50, 200);
  const offset = Math.max(filters.offset ?? 0, 0);

  const countRes = await query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM practices p ${whereClause}`,
    params
  );

  const rowsRes = await query<PracticeRowDb>(
    `SELECT p.* FROM practices p
     ${whereClause}
     ORDER BY ${orderBy}
     LIMIT $${idx} OFFSET $${idx + 1}`,
    [...params, limit, offset]
  );

  return {
    items: rowsRes.rows.map((r) => mapPracticeRow(r)),
    total: Number(countRes.rows[0]?.count ?? 0),
  };
}

export async function getPracticeTrendSnapshots(
  practiceId: string
): Promise<TrendSnapshot[]> {
  if (isSnapshotMode()) {
    return loadCorpusSnapshot().trends.filter((t) => t.practiceId === practiceId);
  }

  const res = await query<{
    practice_id: string;
    period_start: string;
    period_end: string;
    bucket_granularity: "week" | "month";
    raw_observation_count: number;
    normalised_observation_rate: string;
    eligible_corpus_count: number;
    practitioner_count: number;
    independent_source_count: number;
    implementation_count: number;
    adoption_evidence_count: number;
    momentum_score: string | null;
    growth_rate: string | null;
    confidence_score: string | null;
    methodology_version: string;
    coverage_version: string;
  }>(
    `SELECT practice_id, period_start::text, period_end::text, bucket_granularity,
            raw_observation_count, normalised_observation_rate, eligible_corpus_count,
            practitioner_count, independent_source_count, implementation_count,
            adoption_evidence_count, momentum_score, growth_rate, confidence_score,
            methodology_version, coverage_version
     FROM trend_snapshots
     WHERE practice_id = $1
     ORDER BY period_start ASC`,
    [practiceId]
  );

  return res.rows.map((r) => ({
    practiceId: r.practice_id,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    bucketGranularity: r.bucket_granularity,
    rawObservationCount: r.raw_observation_count,
    normalisedObservationRate: Number(r.normalised_observation_rate),
    eligibleCorpusCount: r.eligible_corpus_count,
    practitionerCount: r.practitioner_count,
    independentSourceCount: r.independent_source_count,
    implementationCount: r.implementation_count,
    adoptionEvidenceCount: r.adoption_evidence_count,
    momentumScore: r.momentum_score !== null ? Number(r.momentum_score) : null,
    growthRate: r.growth_rate !== null ? Number(r.growth_rate) : null,
    confidenceScore: r.confidence_score !== null ? Number(r.confidence_score) : null,
    methodologyVersion: r.methodology_version,
    coverageVersion: r.coverage_version,
  }));
}

export async function getCorpusStats() {
  if (isSnapshotMode()) {
    const s = loadCorpusSnapshot().stats;
    return {
      docs: String(s.docs),
      relevant_docs: String(s.relevantDocs),
      valid_obs: String(s.validObs),
      practices: String(s.practices),
      sources: String(s.sources),
      pending_review: String(s.pendingReview),
      last_ingest: s.lastIngest ? new Date(s.lastIngest) : null,
    };
  }
  const res = await query<{
    docs: string;
    relevant_docs: string;
    valid_obs: string;
    practices: string;
    sources: string;
    pending_review: string;
    last_ingest: Date | null;
  }>(
    `SELECT
       (SELECT COUNT(*)::text FROM documents) AS docs,
       (SELECT COUNT(*)::text FROM documents WHERE relevance_status = 'relevant') AS relevant_docs,
       (SELECT COUNT(*)::text FROM observations WHERE review_status <> 'rejected') AS valid_obs,
       (SELECT COUNT(*)::text FROM practices WHERE publication_status IN ('published', 'draft')) AS practices,
       (SELECT COUNT(*)::text FROM sources WHERE is_enabled = TRUE) AS sources,
       (SELECT COUNT(*)::text FROM review_queue WHERE status = 'pending') AS pending_review,
       (SELECT MAX(last_successful_at) FROM sources) AS last_ingest`
  );
  return res.rows[0];
}
