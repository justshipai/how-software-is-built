import fs from "node:fs";
import path from "node:path";
import { closePool, query } from "@/db/pool";
import { mapPracticeRow, type PracticeRowDb } from "@/lib/queries";

/**
 * Exports the live PostgreSQL intelligence corpus (practices, grounded observations,
 * versioned trend snapshots, tools, sources, collections, categories, and cost ledger)
 * into data/corpus-snapshot.json so stateless Cloud Run deployments serve 100% real,
 * attributable evidence without requiring an always-on managed SQL instance.
 */
async function main() {
  const [
    practicesRes,
    aliasesRes,
    categoriesRes,
    practiceCatsRes,
    observationsRes,
    toolsRes,
    trendsRes,
    collectionsRes,
    sourcesRes,
    reviewRes,
    costRes,
    countsRes,
  ] = await Promise.all([
    query<PracticeRowDb>(
      `SELECT * FROM practices WHERE publication_status <> 'merged' ORDER BY independent_source_count DESC, observation_count DESC`
    ),
    query<{ practice_id: string; alias: string }>(
      `SELECT practice_id, alias FROM practice_aliases ORDER BY alias`
    ),
    query<{ id: string; slug: string; name: string; discipline: string }>(
      `SELECT id, slug, name, discipline FROM categories WHERE is_proposed = FALSE ORDER BY discipline, name`
    ),
    query<{ practice_id: string; name: string; slug: string }>(
      `SELECT pc.practice_id, c.name, c.slug FROM practice_categories pc JOIN categories c ON c.id = pc.category_id`
    ),
    query<{
      id: string;
      practice_id: string;
      candidate_name: string;
      description: string;
      practitioner_name: string | null;
      practitioner_role: string | null;
      organisation_name: string | null;
      evidence_type: string;
      adoption_stage: string;
      supporting_excerpt: string;
      source_url: string;
      published_at: Date | null;
      reported_outcome: string | null;
      extraction_confidence: string;
      tools: string[];
      source_name: string;
      source_family: string;
      document_title: string;
    }>(
      `SELECT o.id, po.practice_id, o.candidate_name, o.description, o.practitioner_name,
              o.practitioner_role, o.organisation_name, o.evidence_type,
              o.adoption_stage, o.supporting_excerpt, o.source_url,
              o.published_at, o.reported_outcome, o.extraction_confidence,
              o.tools, s.name AS source_name, s.source_family, d.title AS document_title
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id
       WHERE o.review_status <> 'rejected'
       ORDER BY o.published_at DESC NULLS LAST, o.extracted_at DESC`
    ),
    query<{
      practice_id: string;
      name: string;
      slug: string;
      official_url: string | null;
      observation_count: number;
      independent_source_count: number;
    }>(
      `SELECT pt.practice_id, t.name, t.slug, t.official_url, pt.observation_count, pt.independent_source_count
       FROM practice_tools pt
       JOIN tools t ON t.id = pt.tool_id
       ORDER BY pt.observation_count DESC, t.name ASC`
    ),
    query<{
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
       ORDER BY period_start ASC`
    ),
    query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      editorial_intro: string;
    }>(
      `SELECT id, slug, title, subtitle, editorial_intro FROM collections WHERE is_published = TRUE ORDER BY display_order ASC`
    ),
    query<{
      name: string;
      source_family: string;
      reliability_tier: string;
      historical_availability: string | null;
      doc_count: string;
      last_successful_at: Date | null;
      last_error_message: string | null;
    }>(
      `SELECT s.name, s.source_family, s.reliability_tier, s.historical_availability,
              COUNT(d.id)::text AS doc_count, s.last_successful_at, s.last_error_message
       FROM sources s
       LEFT JOIN documents d ON d.source_id = s.id
       WHERE s.is_enabled = TRUE
       GROUP BY s.id
       ORDER BY COUNT(d.id) DESC`
    ),
    query<{
      id: string;
      item_type: string;
      reason: string;
      payload: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT id, item_type, reason, payload, created_at
       FROM review_queue
       WHERE status = 'pending'
       ORDER BY created_at DESC
       LIMIT 30`
    ),
    query<{
      operation: string;
      calls: string;
      total_usd: string;
      input_tokens: string;
      output_tokens: string;
    }>(
      `SELECT operation,
              COUNT(*)::text AS calls,
              ROUND(COALESCE(SUM(actual_usd), 0)::numeric, 5)::text AS total_usd,
              COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
              COALESCE(SUM(output_tokens), 0)::text AS output_tokens
       FROM cost_ledger
       WHERE status = 'settled'
       GROUP BY operation
       ORDER BY SUM(actual_usd) DESC`
    ),
    query<{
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
    ),
  ]);

  const aliasesByPractice = new Map<string, string[]>();
  for (const a of aliasesRes.rows) {
    const arr = aliasesByPractice.get(a.practice_id) ?? [];
    arr.push(a.alias);
    aliasesByPractice.set(a.practice_id, arr);
  }

  const catsByPractice = new Map<string, string[]>();
  for (const c of practiceCatsRes.rows) {
    const arr = catsByPractice.get(c.practice_id) ?? [];
    arr.push(c.name);
    catsByPractice.set(c.practice_id, arr);
  }

  const snapshot = {
    exportedAt: new Date().toISOString(),
    stats: {
      docs: Number(countsRes.rows[0]?.docs ?? 0),
      relevantDocs: Number(countsRes.rows[0]?.relevant_docs ?? 0),
      validObs: Number(countsRes.rows[0]?.valid_obs ?? 0),
      practices: Number(countsRes.rows[0]?.practices ?? 0),
      sources: Number(countsRes.rows[0]?.sources ?? 0),
      pendingReview: Number(countsRes.rows[0]?.pending_review ?? 0),
      lastIngest: countsRes.rows[0]?.last_ingest
        ? countsRes.rows[0].last_ingest.toISOString()
        : null,
    },
    practices: practicesRes.rows.map((r) =>
      mapPracticeRow(
        r,
        aliasesByPractice.get(r.id) ?? [],
        catsByPractice.get(r.id) ?? []
      )
    ),
    observations: observationsRes.rows.map((o) => ({
      ...o,
      published_at: o.published_at ? o.published_at.toISOString() : null,
      extraction_confidence: Number(o.extraction_confidence),
    })),
    tools: toolsRes.rows,
    trends: trendsRes.rows.map((t) => ({
      practiceId: t.practice_id,
      periodStart: t.period_start,
      periodEnd: t.period_end,
      bucketGranularity: t.bucket_granularity,
      rawObservationCount: t.raw_observation_count,
      normalisedObservationRate: Number(t.normalised_observation_rate),
      eligibleCorpusCount: t.eligible_corpus_count,
      practitionerCount: t.practitioner_count,
      independentSourceCount: t.independent_source_count,
      implementationCount: t.implementation_count,
      adoptionEvidenceCount: t.adoption_evidence_count,
      momentumScore: t.momentum_score !== null ? Number(t.momentum_score) : null,
      growthRate: t.growth_rate !== null ? Number(t.growth_rate) : null,
      confidenceScore: t.confidence_score !== null ? Number(t.confidence_score) : null,
      methodologyVersion: t.methodology_version,
      coverageVersion: t.coverage_version,
    })),
    categories: categoriesRes.rows,
    collections: collectionsRes.rows,
    sources: sourcesRes.rows.map((s) => ({
      ...s,
      doc_count: Number(s.doc_count),
      last_successful_at: s.last_successful_at
        ? s.last_successful_at.toISOString()
        : null,
    })),
    reviewQueue: reviewRes.rows.map((r) => ({
      ...r,
      created_at: r.created_at.toISOString(),
    })),
    costLedger: costRes.rows,
  };

  const outDir = path.resolve(process.cwd(), "data");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "corpus-snapshot.json");
  fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2));
  console.log(
    `Exported real corpus snapshot to ${outPath} (${snapshot.practices.length} practices, ${snapshot.observations.length} observations, ${snapshot.trends.length} trend snapshots).`
  );
}

main()
  .catch((err) => {
    console.error("Snapshot export failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
