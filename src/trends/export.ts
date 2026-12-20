import { loadEnvConfig } from "@next/env";
import { mkdir, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { closePool, getPool } from "@/db/pool";
import { snapshotPath, snapshotSchema } from "./snapshot";

export async function exportTrendSnapshot(output = snapshotPath()) {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required to export a trend snapshot");
  const client = await getPool().connect();
  let snapshot: unknown;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const trends = (await client.query(
      `SELECT slug, title, classification, discovery_kind, summary, why_it_matters, aliases, entities, resources, related_slugs,
              editorial_rank, embedding, embedding_model, first_discovered_at, last_meaningful_update
       FROM trends WHERE status = 'published'
       ORDER BY editorial_rank DESC, last_meaningful_update DESC, slug`,
    )).rows;
    const evidence = (await client.query(
      `SELECT e.trend_slug, e.url, e.source_title, e.source_owner, e.evidence_type, e.published_on::text,
              e.discovered_at, e.claim
       FROM trend_evidence e JOIN trends t ON t.slug = e.trend_slug
       WHERE t.status = 'published' AND e.is_current
       ORDER BY e.trend_slug, e.discovered_at DESC, e.url, e.claim`,
    )).rows;
    const measurements = (await client.query(
      `SELECT m.trend_slug, m.subject_url, m.metric, m.observed_on::text AS observed, m.value
       FROM trend_measurements m JOIN trends t ON t.slug = m.trend_slug
       WHERE t.status = 'published' ORDER BY m.trend_slug, m.observed_on, m.subject_url, m.metric`,
    )).rows;
    const redirects = (await client.query<{ slug: string; replaced_by: string }>(
      "SELECT slug, replaced_by FROM trends WHERE status = 'retired' AND replaced_by IS NOT NULL ORDER BY slug",
    )).rows;
    const serialized = JSON.stringify({
      version: 1, exportedAt: new Date(), trends, evidence, measurements,
      redirects: Object.fromEntries(redirects.map(({ slug, replaced_by }) => [slug, replaced_by])),
    });
    snapshot = JSON.parse(serialized);
    const validated = snapshotSchema.parse(snapshot);
    if (!validated.trends.length) throw new Error("No approved trends are available to export");
    const backed = new Set(validated.evidence.map((entry) => entry.trend_slug));
    if (validated.trends.some((trend) => !backed.has(trend.slug))) {
      throw new Error("An approved trend is missing its supporting evidence");
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const temporary = `${output}.${process.pid}-${Date.now()}.tmp`;
  await mkdir(path.dirname(output), { recursive: true });
  try {
    await writeFile(temporary, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: "wx" });
    await rename(temporary, output);
  } finally {
    await unlink(temporary).catch(() => {});
  }
  return output;
}

if (require.main === module) {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  exportTrendSnapshot().then((output) => console.log(`Exported verified trends to ${output}`))
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : "Snapshot export failed");
      process.exitCode = 1;
    }).finally(closePool);
}
