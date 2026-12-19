import { closePool, query } from "@/db/pool";

/**
 * Data Feasibility Pilot & Corpus Quality Evaluation Report (Spec §26 & §28).
 * Prints live corpus coverage, extraction yield, practice granularity,
 * multi-source credibility, and historical date distribution directly from PostgreSQL.
 */
async function main() {
  const docStats = await query<{
    source_family: string;
    total_docs: string;
    dated_docs: string;
    earliest_pub: string | null;
    latest_pub: string | null;
    extracted_docs: string;
    relevant_docs: string;
  }>(
    `SELECT
       s.source_family,
       COUNT(d.id)::text AS total_docs,
       COUNT(d.published_at)::text AS dated_docs,
       MIN(d.published_at)::date::text AS earliest_pub,
       MAX(d.published_at)::date::text AS latest_pub,
       COUNT(*) FILTER (WHERE d.extraction_status = 'extracted')::text AS extracted_docs,
       COUNT(*) FILTER (WHERE d.relevance_status = 'relevant')::text AS relevant_docs
     FROM sources s
     LEFT JOIN documents d ON d.source_id = s.id
     GROUP BY s.source_family
     ORDER BY COUNT(d.id) DESC`
  );

  console.log("\n=== 1. INGESTED CORPUS COVERAGE BY SOURCE FAMILY ===");
  console.table(docStats.rows);

  const obsStats = await query<{
    adoption_stage: string;
    count: string;
    avg_confidence: string;
    avg_specificity: string;
  }>(
    `SELECT
       adoption_stage,
       COUNT(*)::text AS count,
       ROUND(AVG(extraction_confidence)::numeric, 3)::text AS avg_confidence,
       ROUND(AVG(evidence_specificity)::numeric, 3)::text AS avg_specificity
     FROM observations
     GROUP BY adoption_stage
     ORDER BY COUNT(*) DESC`
  );

  console.log("\n=== 2. EXTRACTED OBSERVATIONS BY ADOPTION STAGE ===");
  if (obsStats.rows.length === 0) {
    console.log("No observations extracted yet. Configure an LLM API key and run `pnpm extract && pnpm resolve`.");
  } else {
    console.table(obsStats.rows);
  }

  const practiceTotals = await query<{
    total_practices: string;
    multi_source_practices: string;
    product_practices: string;
    design_practices: string;
    engineering_practices: string;
    pending_review: string;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE publication_status <> 'merged')::text AS total_practices,
       COUNT(*) FILTER (WHERE publication_status <> 'merged' AND independent_source_count >= 2)::text AS multi_source_practices,
       COUNT(*) FILTER (WHERE publication_status <> 'merged' AND 'product' = ANY(disciplines))::text AS product_practices,
       COUNT(*) FILTER (WHERE publication_status <> 'merged' AND 'design' = ANY(disciplines))::text AS design_practices,
       COUNT(*) FILTER (WHERE publication_status <> 'merged' AND 'engineering' = ANY(disciplines))::text AS engineering_practices,
       (SELECT COUNT(*)::text FROM review_queue WHERE status = 'pending') AS pending_review
     FROM practices`
  );

  console.log("\n=== 3. PILOT PROGRESS VS TARGETS (Spec §28) ===");
  console.table(practiceTotals.rows);

  const topPractices = await query<{
    name: string;
    disciplines: string[];
    observations: number;
    sources: number;
    stage: string;
    trend: string;
  }>(
    `SELECT name, disciplines, observation_count AS observations,
            independent_source_count AS sources,
            highest_adoption_stage AS stage,
            trend_stage AS trend
     FROM practices
     WHERE publication_status <> 'merged'
     ORDER BY independent_source_count DESC, observation_count DESC
     LIMIT 25`
  );

  if (topPractices.rows.length > 0) {
    console.log("\n=== 4. TOP DISCOVERED PRACTICES (FOR MANUAL GRANULARITY INSPECTION) ===");
    console.table(topPractices.rows);
  }
}

main()
  .catch((err) => {
    console.error("Evaluation failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
