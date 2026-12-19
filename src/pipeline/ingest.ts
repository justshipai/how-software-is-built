import { getPool } from "@/db/pool";
import {
  compressText,
  computeContentHash,
  normalizeCanonicalUrl,
} from "./text-utils";
import { devtoAdapter } from "./sources/devto";
import { githubAdapter } from "./sources/github";
import { hackerNewsAdapter } from "./sources/hacker-news";
import { n8nAdapter } from "./sources/n8n";
import { rssAdapter } from "./sources/rss";
import type { RawDocument, SourceAdapter, SourceRow } from "./sources/types";

const ADAPTERS: Record<string, SourceAdapter> = {
  hacker_news: hackerNewsAdapter,
  github: githubAdapter,
  devto: devtoAdapter,
  n8n: n8nAdapter,
  rss: rssAdapter,
};

export interface IngestSummary {
  sourceSlug: string;
  sourceFamily: string;
  fetched: number;
  inserted: number;
  skipped: number;
  error?: string;
}

export async function upsertDocument(
  sourceId: string,
  doc: RawDocument
): Promise<"inserted" | "skipped"> {
  const pool = getPool();
  const fingerprint = computeContentHash(doc.title, doc.contentText);
  const canonicalUrl = normalizeCanonicalUrl(doc.canonicalUrl || doc.originalUrl);
  const compressed = compressText(doc.contentText);

  // Idempotent insert: deduplicate by (source_id, external_id) AND check existing content_fingerprint
  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM documents
     WHERE (source_id = $1 AND external_id = $2)
        OR content_fingerprint = $3
     LIMIT 1`,
    [sourceId, doc.externalId, fingerprint]
  );

  if (existing.rows.length > 0) {
    return "skipped";
  }

  const res = await pool.query(
    `INSERT INTO documents (
      source_id, external_id, original_url, canonical_url, title,
      author_name, author_handle, organisation_name, source_type,
      published_at, content_fingerprint, content_text, content_compressed, metadata
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
    ON CONFLICT (source_id, external_id) DO NOTHING
    RETURNING id`,
    [
      sourceId,
      doc.externalId,
      doc.originalUrl,
      canonicalUrl,
      doc.title.slice(0, 300),
      doc.authorName ?? null,
      doc.authorHandle ?? null,
      doc.organisationName ?? null,
      doc.sourceType,
      doc.publishedAt ? doc.publishedAt.toISOString() : null,
      fingerprint,
      doc.contentText,
      compressed,
      JSON.stringify(doc.metadata ?? {}),
    ]
  );

  return res.rows.length > 0 ? "inserted" : "skipped";
}

export async function ingestSource(
  source: SourceRow,
  options?: { limitPerQuery?: number }
): Promise<IngestSummary> {
  const pool = getPool();
  const adapter = ADAPTERS[source.source_family];
  if (!adapter) {
    return {
      sourceSlug: source.slug,
      sourceFamily: source.source_family,
      fetched: 0,
      inserted: 0,
      skipped: 0,
      error: `No adapter registered for source family '${source.source_family}'`,
    };
  }

  const runRes = await pool.query<{ id: string }>(
    `INSERT INTO ingestion_runs (source_id, run_type, status)
     VALUES ($1, 'ingest', 'running') RETURNING id`,
    [source.id]
  );
  const runId = runRes.rows[0].id;

  let fetched = 0;
  let inserted = 0;
  let skipped = 0;

  try {
    const rawDocs = await adapter.fetchDocuments(source, options);
    fetched = rawDocs.length;

    for (const doc of rawDocs) {
      if (!doc.title || !doc.contentText || doc.contentText.trim().length < 40) {
        skipped++;
        continue;
      }
      const outcome = await upsertDocument(source.id, doc);
      if (outcome === "inserted") inserted++;
      else skipped++;
    }

    await pool.query(
      `UPDATE ingestion_runs
       SET status = 'completed',
           documents_fetched = $1,
           documents_inserted = $2,
           documents_skipped = $3,
           completed_at = NOW()
       WHERE id = $4`,
      [fetched, inserted, skipped, runId]
    );

    await pool.query(
      `UPDATE sources
       SET last_successful_at = NOW(), last_error_message = NULL, updated_at = NOW()
       WHERE id = $1`,
      [source.id]
    );

    return {
      sourceSlug: source.slug,
      sourceFamily: source.source_family,
      fetched,
      inserted,
      skipped,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await pool.query(
      `UPDATE ingestion_runs
       SET status = 'failed',
           documents_fetched = $1,
           documents_inserted = $2,
           documents_skipped = $3,
           error_message = $4,
           completed_at = NOW()
       WHERE id = $5`,
      [fetched, inserted, skipped, message, runId]
    );

    await pool.query(
      `UPDATE sources
       SET last_error_at = NOW(), last_error_message = $1, updated_at = NOW()
       WHERE id = $2`,
      [message, source.id]
    );

    return {
      sourceSlug: source.slug,
      sourceFamily: source.source_family,
      fetched,
      inserted,
      skipped,
      error: message,
    };
  }
}

export async function ingestAllSources(options?: {
  sourceSlugs?: string[];
  limitPerQuery?: number;
}): Promise<IngestSummary[]> {
  const pool = getPool();
  const params: unknown[] = [];
  let sql = `SELECT id, slug, name, source_family, access_method, base_url, config, is_enabled
             FROM sources
             WHERE is_enabled = TRUE`;
  if (options?.sourceSlugs && options.sourceSlugs.length > 0) {
    sql += ` AND slug = ANY($1)`;
    params.push(options.sourceSlugs);
  }
  sql += ` ORDER BY source_family, slug`;

  const res = await pool.query<SourceRow>(sql, params);
  const summaries: IngestSummary[] = [];

  for (const source of res.rows) {
    const summary = await ingestSource(source, {
      limitPerQuery: options?.limitPerQuery,
    });
    summaries.push(summary);
  }

  return summaries;
}
