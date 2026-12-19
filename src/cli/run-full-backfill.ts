/**
 * Runs the full Exa-powered historical backfill (Jan 2023+) across all published
 * canonical practices with bounded concurrency, followed by continuous source
 * discovery, source-yield refresh, and strictly monitored-cohort trend recalculation.
 */
import { closePool, getPool } from "@/db/pool";
import {
  backfillSinglePractice,
  type BackfillPracticeResult,
  type PracticeTarget,
} from "@/pipeline/backfill";
import { runContinuousSourceDiscovery } from "@/pipeline/source-discovery";
import { recalculateAllTrends } from "@/pipeline/trends";

async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;

  async function loop() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, () => loop())
  );
  return results;
}

async function main() {
  const pool = getPool();
  const limitArg = process.argv.indexOf("--limit");
  const maxPractices = limitArg !== -1 ? Number(process.argv[limitArg + 1]) : 100;

  // Order Product & Design practices first, then Engineering, prioritising sparser practices
  const practicesRes = await pool.query<{
    id: string;
    slug: string;
    name: string;
    short_description: string;
    disciplines: string[];
    observation_count: number;
  }>(
    `SELECT id, slug, name, short_description, disciplines, observation_count
     FROM practices
     WHERE publication_status = 'published'
     ORDER BY
       CASE
         WHEN 'product' = ANY(disciplines) OR 'design' = ANY(disciplines) THEN 0
         ELSE 1
       END ASC,
       observation_count ASC,
       name ASC
     LIMIT $1`,
    [maxPractices]
  );

  const targets: PracticeTarget[] = practicesRes.rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    name: r.name,
    shortDescription: r.short_description,
    disciplines: r.disciplines,
  }));

  const runBatch = `full-exa-${new Date().toISOString().slice(0, 10)}`;
  console.log(
    `\n[1/3] Running full Exa + HN + local archive backfill across ${targets.length} practices (concurrency=4, batch=${runBatch})...`
  );
  console.log(`      EXA_API_KEY=${process.env.EXA_API_KEY ? "SET" : "unset"}`);

  const results = await runWithConcurrency(targets, 4, async (target, idx) => {
    try {
      const r = await backfillSinglePractice(target, {
        runBatch,
        maxExternalDocs: 8,
        maxLocalDocs: 4,
      });
      console.log(
        `  [${String(idx + 1).padStart(2)}/${targets.length}] ${target.name.padEnd(46).slice(0, 46)} | disc=${String(r.docsDiscovered).padStart(2)} retr=${String(r.docsRetrieved).padStart(2)} rel=${String(r.docsRelevant).padStart(2)} valid=${String(r.observationsValidated).padStart(2)} earliest=${r.earliestEvidenceDate ?? "-         "} cost=$${r.costUsd.toFixed(4)}`
      );
      return r;
    } catch (err) {
      console.error(
        `  [${String(idx + 1).padStart(2)}/${targets.length}] ERROR on ${target.slug}:`,
        err instanceof Error ? err.message : String(err)
      );
      return null;
    }
  });

  const ok = results.filter((r): r is BackfillPracticeResult => Boolean(r));
  const sumDisc = ok.reduce((s, r) => s + r.docsDiscovered, 0);
  const sumRetr = ok.reduce((s, r) => s + r.docsRetrieved, 0);
  const sumCache = ok.reduce((s, r) => s + r.docsCached, 0);
  const sumRel = ok.reduce((s, r) => s + r.docsRelevant, 0);
  const sumVal = ok.reduce((s, r) => s + r.observationsValidated, 0);
  const sumCost = ok.reduce((s, r) => s + r.costUsd, 0);

  console.log(`\n[2/3] Running continuous source discovery over expanded corpus (top 40 domains)...`);
  const discovery = await runContinuousSourceDiscovery({ maxCandidatesToProbe: 40 });
  console.log(`      Discovery:`, discovery);

  console.log(`\n[3/3] Refreshing source yield metrics & monitored-cohort trends...`);
  await pool.query(
    `UPDATE sources s
     SET documents_retrieved = COALESCE(sub.docs, 0),
         relevant_documents = COALESCE(sub.rel_docs, 0),
         validated_observations = COALESCE(sub.valid_obs, 0),
         earliest_published_at = COALESCE(sub.min_pub, s.earliest_published_at),
         latest_published_at = COALESCE(sub.max_pub, s.latest_published_at),
         evidence_yield_rate = CASE
           WHEN COALESCE(sub.docs, 0) > 0
           THEN ROUND(COALESCE(sub.valid_obs, 0)::numeric / sub.docs::numeric, 4)
           ELSE NULL
         END,
         updated_at = NOW()
     FROM (
       SELECT d.source_id,
              COUNT(DISTINCT d.id) AS docs,
              COUNT(DISTINCT d.id) FILTER (
                WHERE EXISTS (SELECT 1 FROM observations o2 WHERE o2.document_id = d.id AND o2.review_status <> 'rejected')
              ) AS rel_docs,
              COUNT(DISTINCT o.id) FILTER (WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected') AS valid_obs,
              MIN(d.published_at) AS min_pub,
              MAX(d.published_at) AS max_pub
       FROM documents d
       LEFT JOIN observations o ON o.document_id = d.id
       GROUP BY d.source_id
     ) sub
     WHERE s.id = sub.source_id`
  );
  const trends = await recalculateAllTrends();
  console.log(`      Trends:`, trends);

  console.log("\n=== FULL EXA BACKFILL SUMMARY ===");
  console.log(`Practices processed:     ${ok.length}/${targets.length}`);
  console.log(`Documents discovered:    ${sumDisc}`);
  console.log(`New external retrieved:  ${sumRetr}`);
  console.log(`Reused from DB cache:    ${sumCache}`);
  console.log(`Relevant after screen:   ${sumRel}`);
  console.log(`Validated observations:  ${sumVal}`);
  console.log(`Total LLM cost:          $${sumCost.toFixed(4)}`);
  console.log(
    `LLM cost / validated:    $${sumVal > 0 ? (sumCost / sumVal).toFixed(4) : "0.0000"}`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
