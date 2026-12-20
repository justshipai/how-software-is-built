import { createHash } from "node:crypto";
import { getPool } from "@/db/pool";
import { embed, embeddingModel, requestEmbedding } from "@/research/providers";
import { loadTrendSnapshot, snapshotMode, type TrendSnapshot } from "./snapshot";
import type { evidenceTypes } from "@/research/schema";

type Signal = { subject: string; count: number; observed: string };
export type Trend = {
  slug: string;
  title: string;
  classification: "trend" | "early_signal";
  summary: string;
  why_it_matters: string;
  resources: { label: string; url: string }[];
  related_slugs: string[];
  first_discovered_at: Date;
  last_meaningful_update: Date;
  signal: Signal | null;
};
type Evidence = {
  url: string; source_title: string; source_owner: string; evidence_type: (typeof evidenceTypes)[number];
  published_on: string | null; discovered_at: Date; claim: string;
};
type Measurement = { subject_url: string; metric: string; observed: string; value: number };
export type Series = { subject: string; metric: string; points: { day: string; value: number }[] };

const pool = getPool;
const starSignal = `(
  SELECT json_build_object('subject', m.subject_url, 'count', m.value, 'observed', m.observed_on::text)
  FROM trend_measurements m WHERE m.trend_slug = t.slug AND m.metric = 'stars'
    AND (SELECT count(DISTINCT distinct_repo.subject_url) FROM trend_measurements distinct_repo
         WHERE distinct_repo.trend_slug = t.slug) = 1
  ORDER BY m.observed_on DESC LIMIT 1
) AS signal`;

async function reservePublicSearch(queryHash: string) {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const cached = await client.query<{ embedding: number[] }>(
      "SELECT embedding FROM trend_query_embeddings WHERE query = $1 AND model = $2",
      [queryHash, embeddingModel],
    );
    if (cached.rowCount) {
      await client.query("COMMIT");
      return { vector: cached.rows[0].embedding, allowed: false };
    }
    // Bound public inference spend without counting cache hits.
    await client.query("SELECT pg_advisory_xact_lock(57540303)");
    const reservation = await client.query(
      `INSERT INTO research_usage (provider, operation, units)
       SELECT 'openai', 'public_search_reserved', 1
       WHERE EXISTS (SELECT 1 FROM trends WHERE status = 'published')
       AND (SELECT count(*) FROM research_usage WHERE operation = 'public_search_reserved'
            AND created_at > now() - interval '24 hours') < 200 RETURNING id`,
    );
    await client.query("COMMIT");
    return { vector: [], allowed: Boolean(reservation.rowCount) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function queryEmbedding(query: string) {
  if (!process.env.OPENAI_API_KEY || !query) return [];
  const queryHash = createHash("sha256").update(query).digest("hex");
  try {
    const { vector, allowed } = await reservePublicSearch(queryHash);
    if (!allowed) return vector;
    const embedding = await embed(query, null);
    await pool().query(
      `INSERT INTO trend_query_embeddings (query, model, embedding) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING`, [queryHash, embeddingModel, embedding],
    );
    return embedding;
  } catch {
    return [];
  }
}

let snapshotEmbeddingWindow = { start: Date.now(), remaining: 20 };
const snapshotQueryCache = new Map<string, Promise<number[]>>();

async function publicSnapshotEmbedding(query: string): Promise<number[]> {
  if (!query || !process.env.OPENAI_API_KEY) return [];
  const key = createHash("sha256").update(query).digest("hex");
  const cached = snapshotQueryCache.get(key);
  if (cached) return cached;
  if (Date.now() - snapshotEmbeddingWindow.start >= 86400000) {
    snapshotQueryCache.clear();
    snapshotEmbeddingWindow = { start: Date.now(), remaining: 20 };
  }
  if (snapshotEmbeddingWindow.remaining <= 0) return [];
  snapshotEmbeddingWindow.remaining--;
  const embedding = requestEmbedding(query).then(({ vector }) => vector).catch(() => []);
  snapshotQueryCache.set(key, embedding);
  return embedding;
}

function snapshotSignal(snapshot: TrendSnapshot, slug: string): Signal | null {
  const measurements = snapshot.measurements.filter((item) => item.trend_slug === slug);
  if (new Set(measurements.map(({ subject_url }) => subject_url)).size !== 1) return null;
  const latest = measurements.filter(({ metric }) => metric === "stars")
    .sort((a, b) => b.observed.localeCompare(a.observed))[0];
  return latest ? { subject: latest.subject_url, count: latest.value, observed: latest.observed } : null;
}

export function selectSnapshotTrends(
  snapshot: TrendSnapshot,
  query: string,
  signalsOnly: boolean,
  vector: number[] = [],
): Trend[] {
  const words = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  return snapshot.trends.filter((item) => !signalsOnly || item.classification === "early_signal")
    .map((item) => {
      const searchable = [item.title, item.summary, item.why_it_matters, ...item.aliases, ...item.entities,
        ...item.resources.flatMap(({ label, url }) => [label, url])].join(" ").toLowerCase();
      const searchableWords = new Set(searchable.match(/[\p{L}\p{N}]+/gu));
      const exact = query && item.title.toLowerCase() === query ? 6 : query && searchable.includes(query) ? 2 : 0;
      const lexical = words.length && words.every((word) => searchableWords.has(word)) ? 1 : 0;
      const semantic = vector.length === item.embedding.length && item.embedding_model === embeddingModel
        ? item.embedding.reduce((sum, value, index) => sum + value * vector[index], 0) : 0;
      return { item, exact, lexical, semantic };
    })
    .filter(({ exact, lexical, semantic }) => !query || exact > 0 || lexical > 0 || semantic >= 0.36)
    .sort((a, b) => (b.exact + b.lexical + b.semantic) - (a.exact + a.lexical + a.semantic) ||
      b.item.editorial_rank - a.item.editorial_rank ||
      b.item.last_meaningful_update.getTime() - a.item.last_meaningful_update.getTime())
    .map(({ item }) => ({ ...item, signal: snapshotSignal(snapshot, item.slug) }));
}

export async function listTrends(query: string, signalsOnly: boolean): Promise<Trend[]> {
  const normalized = query.trim().toLowerCase().slice(0, 160);
  if (snapshotMode()) {
    const snapshot = await loadTrendSnapshot();
    if (!snapshot?.trends.length) return [];
    return selectSnapshotTrends(snapshot, normalized, signalsOnly, await publicSnapshotEmbedding(normalized));
  }
  const vector = await queryEmbedding(normalized);
  const result = await pool().query<Trend>(
    `WITH scores AS (
       SELECT t.*,
         CASE WHEN lower(t.title) = $1 THEN 6
              WHEN $1 <> '' AND strpos(lower(concat_ws(' ', t.title, t.summary, t.resources::text,
                                                       array_to_string(t.aliases || t.entities, ' '))), $1) > 0 THEN 2
              ELSE 0 END AS exact,
         ts_rank_cd(t.search_document, plainto_tsquery('simple', $1)) AS lexical,
         CASE WHEN t.embedding_model = $4 AND cardinality(t.embedding) = cardinality($3::real[])
              THEN COALESCE((SELECT sum(a * b) FROM unnest(t.embedding, $3::real[]) AS pair(a,b)), 0)
              ELSE 0 END AS semantic
       FROM trends t WHERE t.status = 'published' AND (NOT $2::boolean OR t.classification = 'early_signal')
     )
     SELECT t.*, ${starSignal} FROM scores t
     WHERE $1 = '' OR exact > 0 OR lexical > 0 OR semantic >= 0.36
     ORDER BY exact + lexical * 3 + semantic DESC, editorial_rank DESC, last_meaningful_update DESC, slug`,
    [normalized, signalsOnly, vector, embeddingModel],
  );
  return result.rows;
}

export async function getTrend(slug: string) {
  if (snapshotMode()) {
    const snapshot = await loadTrendSnapshot();
    if (!snapshot) return null;
    const item = snapshot.trends.find((trend) => trend.slug === slug);
    if (!item) {
      const redirectTo = Object.hasOwn(snapshot.redirects, slug) ? snapshot.redirects[slug] : null;
      return redirectTo ? { redirectTo } : null;
    }
    return {
      trend: { ...item, signal: snapshotSignal(snapshot, slug) },
      evidence: snapshot.evidence.filter((entry) => entry.trend_slug === slug),
      series: groupMeasurements(snapshot.measurements.filter((entry) => entry.trend_slug === slug)),
      related: item.related_slugs.flatMap((related) => {
        if (related === slug) return [];
        const candidate = snapshot.trends.find((trend) => trend.slug === related);
        return candidate ? [candidate] : [];
      }),
    };
  }
  const result = await pool().query<Trend & { status: string; replaced_by: string | null }>(
    `SELECT t.*, ${starSignal} FROM trends t WHERE slug = $1`,
    [slug],
  );
  const trend = result.rows[0];
  if (!trend) return null;
  if (trend.status !== "published") {
    return trend.replaced_by ? { redirectTo: trend.replaced_by } : null;
  }
  const [evidence, measurements, related] = await Promise.all([
    pool().query<Evidence>(
      `SELECT url, source_title, source_owner, evidence_type, published_on::text, discovered_at, claim
       FROM trend_evidence WHERE trend_slug = $1 AND is_current ORDER BY discovered_at DESC, url, claim`, [slug],
    ),
    pool().query<Measurement>(
      `SELECT subject_url, metric, observed_on::text AS observed, value FROM trend_measurements
       WHERE trend_slug = $1 ORDER BY observed_on`, [slug],
    ),
    pool().query<Pick<Trend, "slug" | "title" | "summary">>(
      `SELECT slug, title, summary FROM trends WHERE status = 'published' AND slug = ANY($1::text[])
       ORDER BY array_position($1::text[], slug)`, [trend.related_slugs.filter((relatedSlug) => relatedSlug !== slug)],
    ),
  ]);
  return { trend, evidence: evidence.rows, series: groupMeasurements(measurements.rows), related: related.rows };
}

function groupMeasurements(measurements: Measurement[]): Series[] {
  const bySeries = new Map<string, Series>();
  for (const measurement of measurements) {
    const key = `${measurement.subject_url}|${measurement.metric}`;
    const series = bySeries.get(key) ?? { subject: measurement.subject_url, metric: measurement.metric, points: [] };
    series.points.push({ day: measurement.observed, value: measurement.value });
    bySeries.set(key, series);
  }
  return [...bySeries.values()];
}

export function shortDate(value: Date | string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(value));
}
