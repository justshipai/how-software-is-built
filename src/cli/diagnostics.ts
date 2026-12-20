/**
 * Operational diagnostics CLI for Builder Trends.
 * Reports: backlog & age, retrieval completeness, extraction completion rates,
 * failed/retried jobs, rejection reasons, unresolved duplicates, source
 * concentration, discovery yield by strategy, coverage map, and unit costs.
 */
import { closePool, query } from "@/db/pool";

async function main() {
  const [
    backlog,
    completeness,
    extraction,
    rejections,
    reviewQ,
    concentration,
    discovery,
    coverage,
    costs,
    totals,
  ] = await Promise.all([
    query<{
      collection_mode: string;
      pending: string;
      oldest_pending: string | null;
      error_docs: string;
    }>(
      `SELECT collection_mode,
              count(*) FILTER (WHERE extraction_status = 'pending')::text AS pending,
              min(ingested_at) FILTER (WHERE extraction_status = 'pending')::date::text AS oldest_pending,
              count(*) FILTER (WHERE extraction_status = 'error')::text AS error_docs
       FROM documents GROUP BY 1 ORDER BY 1`
    ),
    query<{ content_completeness: string; cnt: string }>(
      `SELECT content_completeness, count(*)::text AS cnt FROM documents GROUP BY 1 ORDER BY count(*) DESC`
    ),
    query<{ extraction_status: string; relevance_status: string; cnt: string }>(
      `SELECT extraction_status, relevance_status, count(*)::text AS cnt FROM documents GROUP BY 1, 2 ORDER BY count(*) DESC`
    ),
    query<{ rejection_stage: string; reason: string; cnt: string }>(
      `SELECT rejection_stage, COALESCE(rejection_reasons[1], 'unspecified') AS reason, count(*)::text AS cnt
       FROM rejected_observations GROUP BY 1, 2 ORDER BY count(*) DESC LIMIT 12`
    ),
    query<{ item_type: string; status: string; cnt: string }>(
      `SELECT item_type, status, count(*)::text AS cnt FROM review_queue GROUP BY 1, 2 ORDER BY count(*) DESC`
    ),
    query<{ source_family: string; docs: string; obs: string; pct: string }>(
      `SELECT s.source_family,
              count(DISTINCT d.id)::text AS docs,
              count(DISTINCT o.id) FILTER (WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected')::text AS obs,
              round(100.0 * count(DISTINCT o.id) FILTER (WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected') /
                NULLIF((SELECT count(*) FROM observations WHERE duplicate_group_id IS NULL AND review_status <> 'rejected'), 0), 1)::text AS pct
       FROM sources s
       LEFT JOIN documents d ON d.source_id = s.id
       LEFT JOIN observations o ON o.document_id = d.id
       GROUP BY 1 ORDER BY count(DISTINCT o.id) DESC`
    ),
    query<{ strategy: string; status: string; cnt: string }>(
      `SELECT strategy, status, count(*)::text AS cnt FROM discovery_leads GROUP BY 1, 2 ORDER BY 1, 2`
    ),
    query<{ discipline: string; practices: string; avg_obs: string }>(
      `SELECT d AS discipline,
              count(DISTINCT p.id)::text AS practices,
              round(avg(p.observation_count), 1)::text AS avg_obs
       FROM practices p, unnest(p.disciplines) AS d
       WHERE p.publication_status = 'published'
       GROUP BY 1 ORDER BY 2 DESC`
    ),
    query<{ operation: string; calls: string; usd: string }>(
      `SELECT operation, count(*)::text AS calls, round(sum(actual_usd)::numeric, 4)::text AS usd
       FROM cost_ledger WHERE status = 'settled' GROUP BY 1 ORDER BY sum(actual_usd) DESC`
    ),
    query<{ docs: string; valid_obs: string; practices: string; total_usd: string }>(
      `SELECT
         (SELECT count(*)::text FROM documents) AS docs,
         (SELECT count(*)::text FROM observations WHERE duplicate_group_id IS NULL AND review_status <> 'rejected') AS valid_obs,
         (SELECT count(*)::text FROM practices WHERE publication_status = 'published') AS practices,
         (SELECT COALESCE(round(sum(actual_usd)::numeric, 4), 0)::text FROM cost_ledger WHERE status = 'settled') AS total_usd`
    ),
  ]);

  const t = totals.rows[0];
  const validObsNum = Math.max(Number(t.valid_obs), 1);
  const practicesNum = Math.max(Number(t.practices), 1);
  const totalUsdNum = Number(t.total_usd);

  console.log("=== BUILDER TRENDS OPERATIONAL DIAGNOSTICS ===");
  console.log(`Documents: ${t.docs} | Validated obs: ${t.valid_obs} | Published practices: ${t.practices}`);
  console.log(`Lifetime LLM cost: $${t.total_usd} ($${(totalUsdNum / validObsNum).toFixed(4)}/obs, $${(totalUsdNum / practicesNum).toFixed(4)}/practice)\n`);

  console.log("1. Backlog & errors:");
  console.table(backlog.rows);
  console.log("2. Retrieval completeness:");
  console.table(completeness.rows);
  console.log("3. Extraction completion:");
  console.table(extraction.rows);
  console.log("4. Rejected observations (top reasons):");
  console.table(rejections.rows);
  console.log("5. Review queue:");
  console.table(reviewQ.rows);
  console.log("6. Source-family concentration:");
  console.table(concentration.rows);
  console.log("7. Open-ended discovery yield:");
  console.table(discovery.rows);
  console.log("8. Coverage by discipline:");
  console.table(coverage.rows);
  console.log("9. Cost breakdown:");
  console.table(costs.rows);
}

main()
  .catch((err) => {
    console.error("Diagnostics failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
