import fs from "node:fs";
import path from "node:path";
import { closePool, query } from "@/db/pool";
import { mapPracticeRow, type PracticeRowDb } from "@/lib/queries";
import { recalculateAllTrends } from "@/pipeline/trends";

async function main() {
  const skipRecalc = process.argv.includes("--skip-recalc");
  if (!skipRecalc) {
    const trendRes = await recalculateAllTrends();
    console.log(
      `Recalculated trends before export: ${trendRes.practicesUpdated} practices, ${trendRes.snapshotsWritten} monthly buckets, ${trendRes.fixedCohortSources}-source fixed cohort (${trendRes.windowStart} to ${trendRes.windowEnd}).`
    );
  }

  const [
    practicesRes,
    aliasesRes,
    redirectsRes,
    relationshipsRes,
    categoriesRes,
    practiceCatsRes,
    observationsRes,
    toolsRes,
    trendsRes,
    collectionsRes,
    collectionPracticesRes,
    briefingsRes,
    briefingItemsRes,
    sourcesRes,
    reviewRes,
    costRes,
    countsRes,
  ] = await Promise.all([
    query<
      PracticeRowDb & {
        what_were_learning?: string;
        momentum_label?: string;
        momentum_explanation?: string | null;
        practice_nature?: string;
        nature_rationale?: string | null;
        editorial_status?: string;
        verified_example_count?: number;
        verified_implementation_count?: number;
        unique_document_count?: number;
        independent_publisher_count?: number;
        independent_org_count?: number;
        workflow_shift?: { traditional: string; emerging: string } | null;
        insight_claims?: Array<{ insight: string; supportingObservationIds: string[] }>;
      }
    >(
      `SELECT * FROM practices WHERE publication_status = 'published' AND observation_count > 0 ORDER BY editorial_status ASC, observation_count DESC, independent_source_count DESC, name ASC`
    ),
    query<{ practice_id: string; alias: string }>(
      `SELECT practice_id, alias FROM practice_aliases ORDER BY alias`
    ),
    query<{ old_slug: string; target_slug: string }>(
      `SELECT r.old_slug, p.slug AS target_slug
       FROM practice_slug_redirects r
       JOIN practices p ON p.id = r.target_practice_id
       WHERE p.publication_status = 'published'`
    ),
    query<{ from_practice_id: string; to_practice_id: string; strength: string }>(
      `SELECT from_practice_id, to_practice_id, strength::text
       FROM practice_relationships
       ORDER BY strength DESC`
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
      example_headline: string | null;
      what_they_did: string | null;
      source_author: string | null;
      source_publisher: string | null;
      implementing_practitioner: string | null;
      implementing_organisation: string | null;
      practitioner_name: string | null;
      practitioner_role: string | null;
      organisation_name: string | null;
      evidence_type: string;
      evidence_origin: string;
      commercial_affiliation: string | null;
      adoption_stage: string;
      is_vendor_content: boolean;
      supporting_excerpt: string;
      source_url: string;
      published_at: Date | null;
      discovered_at: Date | null;
      reported_outcome: string | null;
      extraction_confidence: string;
      tools: string[];
      source_name: string;
      source_family: string;
      document_title: string;
      collection_mode: string;
    }>(
      `SELECT o.id, po.practice_id, o.candidate_name, o.description,
              o.example_headline, o.what_they_did,
              o.source_author, o.source_publisher,
              o.implementing_practitioner, o.implementing_organisation,
              o.practitioner_name, o.practitioner_role, o.organisation_name,
              o.evidence_type, o.evidence_origin, o.commercial_affiliation,
              o.adoption_stage, o.is_vendor_content,
              o.supporting_excerpt, o.source_url, o.published_at, o.discovered_at,
              o.reported_outcome, o.extraction_confidence, o.tools,
              o.collection_mode,
              s.name AS source_name, s.source_family, d.title AS document_title
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id
       JOIN practices p ON p.id = po.practice_id
       WHERE p.publication_status = 'published'
         AND o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
       ORDER BY o.is_vendor_content ASC, o.published_at DESC NULLS LAST, o.extracted_at DESC`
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
       JOIN practices p ON p.id = pt.practice_id
       WHERE p.publication_status = 'published'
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
      `SELECT ts.practice_id, ts.period_start::text, ts.period_end::text, ts.bucket_granularity,
              ts.raw_observation_count, ts.normalised_observation_rate, ts.eligible_corpus_count,
              ts.practitioner_count, ts.independent_source_count, ts.implementation_count,
              ts.adoption_evidence_count, ts.momentum_score, ts.growth_rate, ts.confidence_score,
              ts.methodology_version, ts.coverage_version
       FROM trend_snapshots ts
       JOIN practices p ON p.id = ts.practice_id
       WHERE p.publication_status = 'published'
       ORDER BY ts.period_start ASC`
    ),
    query<{
      id: string;
      slug: string;
      title: string;
      subtitle: string;
      editorial_intro: string;
      how_they_relate: string;
      emerging_patterns: string;
      curated_updated_at: Date;
    }>(
      `SELECT id, slug, title, subtitle, editorial_intro, how_they_relate, emerging_patterns, curated_updated_at
       FROM collections WHERE is_published = TRUE ORDER BY display_order ASC`
    ),
    query<{ collection_id: string; practice_id: string }>(
      `SELECT cp.collection_id, cp.practice_id
       FROM collection_practices cp
       JOIN practices p ON p.id = cp.practice_id
       WHERE p.publication_status = 'published'
       ORDER BY cp.display_order ASC`
    ),
    query<{
      id: string;
      slug: string;
      edition_number: number;
      edition_date: string;
      week_start: string;
      week_end: string;
      title: string;
      summary: string;
      published_at: Date;
    }>(
      `SELECT id, slug, edition_number, edition_date::text, week_start::text, week_end::text,
              title, summary, published_at
       FROM weekly_briefings
       WHERE status = 'published'
       ORDER BY edition_date DESC`
    ),
    query<{
      id: string;
      briefing_id: string;
      category: string;
      headline: string;
      what_happened: string;
      why_it_matters: string;
      practice_id: string | null;
      practice_slug: string | null;
      practice_name: string | null;
      source_url: string;
      source_name: string;
      source_published_at: Date;
    }>(
      `SELECT bi.id, bi.briefing_id, bi.category, bi.headline, bi.what_happened, bi.why_it_matters,
              bi.practice_id, p.slug AS practice_slug, p.name AS practice_name,
              bi.source_url, bi.source_name, bi.source_published_at
       FROM briefing_items bi
       LEFT JOIN practices p ON p.id = bi.practice_id
       ORDER BY bi.display_order ASC`
    ),
    query<{
      name: string;
      source_family: string;
      reliability_tier: string;
      historical_availability: string | null;
      doc_count: string;
      obs_count: string;
      last_successful_at: Date | null;
      last_error_message: string | null;
    }>(
      `SELECT s.name, s.source_family, s.reliability_tier, s.historical_availability,
              COUNT(DISTINCT d.id)::text AS doc_count,
              COUNT(DISTINCT o.id)::text AS obs_count,
              s.last_successful_at, s.last_error_message
       FROM sources s
       LEFT JOIN documents d ON d.source_id = s.id
       LEFT JOIN observations o ON o.document_id = d.id AND o.duplicate_group_id IS NULL
       WHERE s.is_enabled = TRUE
       GROUP BY s.id
       HAVING COUNT(DISTINCT d.id) > 0
       ORDER BY COUNT(DISTINCT d.id) DESC`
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
         (SELECT COUNT(*)::text FROM observations WHERE duplicate_group_id IS NULL AND review_status <> 'rejected') AS valid_obs,
         (SELECT COUNT(*)::text FROM practices WHERE publication_status = 'published') AS practices,
         (SELECT COUNT(*)::text FROM sources WHERE is_enabled = TRUE AND EXISTS (SELECT 1 FROM documents d WHERE d.source_id = sources.id)) AS sources,
         (SELECT COUNT(*)::text FROM review_queue WHERE status = 'pending') AS pending_review,
         (SELECT MAX(last_successful_at) FROM sources WHERE is_enabled = TRUE) AS last_ingest`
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

  const redirects: Record<string, string> = {};
  for (const r of redirectsRes.rows) {
    redirects[r.old_slug] = r.target_slug;
  }

  const relatedByPractice: Record<string, string[]> = {};
  for (const rel of relationshipsRes.rows) {
    const arr = relatedByPractice[rel.from_practice_id] ?? [];
    arr.push(rel.to_practice_id);
    relatedByPractice[rel.from_practice_id] = arr;
  }

  const practiceIdsByCol = new Map<string, string[]>();
  for (const cp of collectionPracticesRes.rows) {
    const arr = practiceIdsByCol.get(cp.collection_id) ?? [];
    arr.push(cp.practice_id);
    practiceIdsByCol.set(cp.collection_id, arr);
  }

  const itemsByBriefing = new Map<string, typeof briefingItemsRes.rows>();
  for (const bi of briefingItemsRes.rows) {
    const arr = itemsByBriefing.get(bi.briefing_id) ?? [];
    arr.push(bi);
    itemsByBriefing.set(bi.briefing_id, arr);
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
    redirects,
    relatedByPractice,
    practices: practicesRes.rows.map((r) => ({
      ...mapPracticeRow(
        r,
        aliasesByPractice.get(r.id) ?? [],
        catsByPractice.get(r.id) ?? []
      ),
      whatWereLearning: r.what_were_learning ?? "",
      momentumLabel: r.momentum_label ?? "insufficient_data",
      momentumExplanation: r.momentum_explanation ?? null,
      practiceNature: r.practice_nature ?? "evolving",
      natureRationale: r.nature_rationale ?? null,
      editorialStatus: r.editorial_status ?? "primary",
      verifiedExampleCount: r.verified_example_count ?? r.observation_count,
      verifiedImplementationCount: r.verified_implementation_count ?? 0,
      uniqueDocumentCount: r.unique_document_count ?? r.observation_count,
      independentPublisherCount: r.independent_publisher_count ?? r.independent_source_count,
      independentOrgCount: r.independent_org_count ?? 0,
      workflowShift: r.workflow_shift ?? null,
      insightClaims: Array.isArray(r.insight_claims) ? r.insight_claims : [],
    })),
    observations: observationsRes.rows.map((o) => ({
      ...o,
      published_at: o.published_at ? o.published_at.toISOString() : null,
      discovered_at: o.discovered_at ? o.discovered_at.toISOString() : null,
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
    collections: collectionsRes.rows.map((c) => ({
      ...c,
      curated_updated_at: c.curated_updated_at.toISOString(),
      practiceIds: practiceIdsByCol.get(c.id) ?? [],
    })),
    weeklyBriefings: briefingsRes.rows.map((b) => ({
      ...b,
      published_at: b.published_at.toISOString(),
      items: (itemsByBriefing.get(b.id) ?? []).map((it) => ({
        ...it,
        source_published_at: it.source_published_at.toISOString(),
      })),
    })),
    sources: sourcesRes.rows.map((s) => ({
      ...s,
      doc_count: Number(s.doc_count),
      obs_count: Number(s.obs_count),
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

  // Release gate: never overwrite the last valid public snapshot with an empty/invalid export
  if (snapshot.practices.length < 10 || snapshot.observations.length < 50) {
    throw new Error(
      `Snapshot validation gate failed: practices=${snapshot.practices.length}, observations=${snapshot.observations.length}. Keeping previous valid snapshot.`
    );
  }

  const outDir = path.resolve(process.cwd(), "data");
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "corpus-snapshot.json");
  const tmpPath = `${outPath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(snapshot, null, 2));
  fs.renameSync(tmpPath, outPath);
  const primaryCount = snapshot.practices.filter((p) => p.editorialStatus === "primary").length;
  console.log(
    `Exported snapshot (atomic): ${snapshot.practices.length} practices (${primaryCount} primary), ${snapshot.observations.length} verified examples, ${snapshot.collections.length} curated collections, ${snapshot.weeklyBriefings.length} weekly briefings, ${snapshot.sources.length} active sources.`
  );
}

main()
  .catch((err) => {
    console.error("Snapshot export failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
