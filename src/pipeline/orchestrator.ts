/**
 * Automated end-to-end pipeline orchestrator.
 * Chains: ingest -> enrich -> extract (chunked, drains pending backlog) ->
 * resolve -> trends (monitored cohort only) -> source yield refresh.
 * Logs every stage execution in `pipeline_runs` so silent backlogs or
 * failures can never go unnoticed again.
 */
import { getPool } from "@/db/pool";
import { enrichIncompleteDocuments } from "./enrich";
import { runExtractionBatch } from "./extract";
import { ingestAllSources } from "./ingest";
import { runOpenEndedDiscovery } from "./open-discovery";
import { runResolutionBatch } from "./resolve";
import { recalculateAllTrends } from "./trends";

export interface OrchestratorOptions {
  triggerType?: "manual" | "scheduled" | "overhaul";
  skipIngest?: boolean;
  skipDiscovery?: boolean;
  maxExtractDocs?: number;
  maxResolveObs?: number;
  discoveryBudgetUsd?: number;
}

async function logStage<T>(
  triggerType: string,
  stage: string,
  fn: () => Promise<{ result: T; itemsProcessed?: number; itemsSucceeded?: number; itemsFailed?: number; costUsd?: number; summary?: Record<string, unknown> }>
): Promise<T> {
  const pool = getPool();
  const runRes = await pool.query<{ id: string }>(
    `INSERT INTO pipeline_runs (trigger_type, stage, status) VALUES ($1, $2, 'running') RETURNING id`,
    [triggerType, stage]
  );
  const runId = runRes.rows[0].id;
  try {
    const out = await fn();
    await pool.query(
      `UPDATE pipeline_runs
       SET status = 'completed',
           items_processed = $1,
           items_succeeded = $2,
           items_failed = $3,
           cost_usd = $4,
           summary = $5,
           completed_at = NOW()
       WHERE id = $6`,
      [
        out.itemsProcessed ?? 0,
        out.itemsSucceeded ?? 0,
        out.itemsFailed ?? 0,
        out.costUsd ?? 0,
        JSON.stringify(out.summary ?? {}),
        runId,
      ]
    );
    return out.result;
  } catch (err) {
    await pool.query(
      `UPDATE pipeline_runs
       SET status = 'failed',
           error_message = $1,
           completed_at = NOW()
       WHERE id = $2`,
      [err instanceof Error ? err.message.slice(0, 500) : String(err), runId]
    );
    throw err;
  }
}

export async function runFullPipeline(options: OrchestratorOptions = {}) {
  const trigger = options.triggerType ?? "manual";
  const maxExtract = options.maxExtractDocs ?? 2000;
  const maxResolve = options.maxResolveObs ?? 1000;

  if (!options.skipIngest) {
    console.log("[1/6] Ingesting active monitored sources...");
    const ingestRes = await logStage(trigger, "ingest", async () => {
      const summaries = await ingestAllSources({ limitPerQuery: 30 });
      const fetched = summaries.reduce((s, r) => s + r.fetched, 0);
      const inserted = summaries.reduce((s, r) => s + r.inserted, 0);
      const failed = summaries.filter((r) => Boolean(r.error)).length;
      return {
        result: summaries,
        itemsProcessed: fetched,
        itemsSucceeded: inserted,
        itemsFailed: failed,
        summary: { sources: summaries.length, inserted, failed },
      };
    });
    console.log(`      Ingest done: ${ingestRes.reduce((s, r) => s + r.inserted, 0)} new docs`);
  }

  console.log("[2/6] Enriching incomplete RSS/podcast/HN documents...");
  const enrichRes = await logStage(trigger, "enrich", async () => {
    const res = await enrichIncompleteDocuments({ limit: 500, concurrency: 10 });
    return {
      result: res,
      itemsProcessed: res.candidatesScanned,
      itemsSucceeded:
        res.upgradedFullArticle + res.upgradedTranscript + res.upgradedHnDiscussion,
      itemsFailed: res.blockedOrFailed,
      summary: res as unknown as Record<string, unknown>,
    };
  });
  console.log("      Enrich done:", enrichRes);

  if (!options.skipDiscovery) {
    console.log("[3/6] Running independent open-ended discovery...");
    const discRes = await logStage(trigger, "discovery", async () => {
      const res = await runOpenEndedDiscovery({
        budgetUsd: options.discoveryBudgetUsd ?? 1.5,
      });
      return {
        result: res,
        itemsProcessed: res.leadsRecorded,
        itemsSucceeded: res.newDocsRetrieved,
        costUsd: res.totalCostUsd,
        summary: res as unknown as Record<string, unknown>,
      };
    });
    console.log("      Discovery done:", discRes);
  }

  console.log(`[4/6] Draining extraction backlog (up to ${maxExtract} docs, chunked)...`);
  let totalExtractedDocs = 0;
  let totalObsInserted = 0;
  let totalExtractCost = 0;
  while (totalExtractedDocs < maxExtract) {
    const batchSize = Math.min(200, maxExtract - totalExtractedDocs);
    const batch = await logStage(trigger, "extract", async () => {
      const res = await runExtractionBatch({
        limit: batchSize,
        concurrency: 10,
        includeTargetedBackfill: true,
      });
      return {
        result: res,
        itemsProcessed: res.documentsProcessed,
        itemsSucceeded: res.observationsInserted,
        costUsd: res.totalCostUsd,
        summary: res as unknown as Record<string, unknown>,
      };
    });
    totalExtractedDocs += batch.documentsProcessed;
    totalObsInserted += batch.observationsInserted;
    totalExtractCost += batch.totalCostUsd;
    console.log(
      `      Batch: processed=${batch.documentsProcessed} rel=${batch.relevantCount} obs=${batch.observationsInserted} rej=${batch.observationsRejectedGranularity} esc=${batch.escalatedToStrong} cost=$${batch.totalCostUsd.toFixed(4)}`
    );
    if (batch.documentsProcessed === 0) break;
  }
  console.log(
    `      Extraction total: docs=${totalExtractedDocs} obs=${totalObsInserted} cost=$${totalExtractCost.toFixed(4)}`
  );

  console.log(`[5/6] Resolving unclassified observations (up to ${maxResolve})...`);
  const resolveRes = await logStage(trigger, "resolve", async () => {
    const res = await runResolutionBatch({ limit: maxResolve });
    return {
      result: res,
      itemsProcessed: res.observationsProcessed,
      itemsSucceeded: res.attached + res.created,
      itemsFailed: 0,
      costUsd: res.totalCostUsd,
      summary: res as unknown as Record<string, unknown>,
    };
  });
  console.log("      Resolve done:", resolveRes);

  console.log("[6/6] Recalculating monitored-cohort trends & source yields...");
  const trendsRes = await logStage(trigger, "trends", async () => {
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
    const t = await recalculateAllTrends();
    return {
      result: t,
      itemsProcessed: t.practicesUpdated,
      itemsSucceeded: t.snapshotsWritten,
      summary: t as unknown as Record<string, unknown>,
    };
  });
  console.log("      Trends done:", trendsRes);
}
