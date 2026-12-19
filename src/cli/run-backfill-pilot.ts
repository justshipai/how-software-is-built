/**
 * Runs:
 * 1. Ingestion of newly probed active monitored sources (2023+ items).
 * 2. Targeted historical backfill pilot across 10 representative canonical practices
 *    spanning Product, Design, and Engineering.
 * 3. Continuous source discovery over the expanded corpus & backfilled articles.
 * 4. Source-level yield stat refresh & monitored-cohort trend recalculation.
 */
import { closePool, getPool } from "@/db/pool";
import { ingestAllSources } from "@/pipeline/ingest";
import { backfillSinglePractice, type PracticeTarget } from "@/pipeline/backfill";
import { runContinuousSourceDiscovery } from "@/pipeline/source-discovery";
import { recalculateAllTrends } from "@/pipeline/trends";

const PILOT_PRACTICE_SLUGS = [
  // Product
  "synthesise-customer-research-findings",
  "use-eval-rubrics-in-prds",
  "automate-competitive-research",
  // Design & Design-Engineering
  "prototype-with-production-components",
  "extract-design-tokens",
  "audit-designs-and-apps-for-accessibility",
  // Engineering (including non-AI practice)
  "run-coding-agents-in-parallel",
  "review-pull-requests-with-ai",
  "generate-eval-datasets-from-traces-and-context",
  "use-deterministic-simulation-testing",
];

async function refreshSourceYieldMetrics() {
  const pool = getPool();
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
}

async function main() {
  const pool = getPool();
  const skipIngest = process.argv.includes("--skip-ingest");

  if (!skipIngest) {
    // 1. Ingest all newly enabled sources that currently have 0 documents
    const newSourcesRes = await pool.query<{ slug: string }>(
      `SELECT s.slug FROM sources s
       WHERE s.is_enabled = TRUE
         AND s.source_family = 'rss'
         AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.source_id = s.id)
       ORDER BY s.slug`
    );
    const newSlugs = newSourcesRes.rows.map((r) => r.slug);
    console.log(`\n[1/4] Ingesting ${newSlugs.length} newly activated monitored sources (2023+ items)...`);
    if (newSlugs.length > 0) {
      const summaries = await ingestAllSources({
        sourceSlugs: newSlugs,
        limitPerQuery: 35,
      });
      const totalInserted = summaries.reduce((s, r) => s + r.inserted, 0);
      const totalFetched = summaries.reduce((s, r) => s + r.fetched, 0);
      const failed = summaries.filter((r) => r.error);
      console.log(
        `      Fetched ${totalFetched} docs, inserted ${totalInserted} new docs (${failed.length} errors).`
      );
      for (const f of failed) {
        console.log(`      [err] ${f.sourceSlug}: ${f.error}`);
      }
    }
  }

  // 2. Run 10-practice targeted historical backfill pilot
  const practicesRes = await pool.query<{
    id: string;
    slug: string;
    name: string;
    short_description: string;
    disciplines: string[];
  }>(
    `SELECT id, slug, name, short_description, disciplines
     FROM practices
     WHERE slug = ANY($1) AND publication_status = 'published'`,
    [PILOT_PRACTICE_SLUGS]
  );

  const bySlug = new Map(practicesRes.rows.map((r) => [r.slug, r]));
  const targets: PracticeTarget[] = PILOT_PRACTICE_SLUGS.map((slug) => bySlug.get(slug))
    .filter((r): r is NonNullable<typeof r> => Boolean(r))
    .map((r) => ({
      id: r.id,
      slug: r.slug,
      name: r.name,
      shortDescription: r.short_description,
      disciplines: r.disciplines,
    }));

  const runBatch = `pilot-10-${new Date().toISOString().slice(0, 10)}`;
  console.log(`\n[2/4] Running targeted historical backfill pilot (${targets.length} practices, batch=${runBatch})...`);

  const results = [];
  for (const target of targets) {
    process.stdout.write(`  -> ${target.name} (${target.disciplines.join("/")})... `);
    const r = await backfillSinglePractice(target, {
      runBatch,
      maxExternalDocs: 8,
      maxLocalDocs: 6,
    });
    results.push(r);
    console.log(
      `disc=${r.docsDiscovered} retr=${r.docsRetrieved} cache=${r.docsCached} rel=${r.docsRelevant} valid=${r.observationsValidated} earliest=${r.earliestEvidenceDate ?? "-"} cost=$${r.costUsd.toFixed(4)}`
    );
  }

  // 3. Continuous source discovery
  console.log(`\n[3/4] Running continuous source discovery (top 25 candidate domains)...`);
  const discovery = await runContinuousSourceDiscovery({ maxCandidatesToProbe: 25 });
  console.log(
    `      Scanned ${discovery.domainsScanned} external domains, probed ${discovery.candidatesProbed}, approved=${discovery.approvedCount}, pending=${discovery.pendingCount}`
  );

  // 4. Refresh yield stats & monitored-cohort trends
  console.log(`\n[4/4] Refreshing source yield metrics & monitored-cohort trend snapshots...`);
  await refreshSourceYieldMetrics();
  const trends = await recalculateAllTrends();
  console.log(
    `      Updated ${trends.practicesUpdated} practices, wrote ${trends.snapshotsWritten} continuous monthly snapshots.`
  );

  // Summary
  const sumDisc = results.reduce((s, r) => s + r.docsDiscovered, 0);
  const sumRetr = results.reduce((s, r) => s + r.docsRetrieved, 0);
  const sumCache = results.reduce((s, r) => s + r.docsCached, 0);
  const sumRel = results.reduce((s, r) => s + r.docsRelevant, 0);
  const sumVal = results.reduce((s, r) => s + r.observationsValidated, 0);
  const sumCost = results.reduce((s, r) => s + r.costUsd, 0);
  const costPerObs = sumVal > 0 ? sumCost / sumVal : 0;

  console.log("\n=== 10-PRACTICE PILOT SUMMARY ===");
  console.log(`Documents discovered:    ${sumDisc}`);
  console.log(`New external retrieved:  ${sumRetr}`);
  console.log(`Reused from DB cache:    ${sumCache}`);
  console.log(`Relevant after screen:   ${sumRel}`);
  console.log(`Validated observations:  ${sumVal}`);
  console.log(`Total LLM cost:          $${sumCost.toFixed(4)}`);
  console.log(`Cost / validated obs:    $${costPerObs.toFixed(4)}`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
