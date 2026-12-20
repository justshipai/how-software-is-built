import { readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { evidenceTypes, publicSourceUrl } from "@/research/schema";

const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const url = z.string().refine((value) => publicSourceUrl(value) === value);
const timestamp = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

export const snapshotSchema = z.object({
  version: z.literal(1),
  exportedAt: timestamp,
  trends: z.array(z.object({
    slug,
    title: z.string(),
    classification: z.enum(["trend", "early_signal"]),
    discovery_kind: z.enum(["resource", "behaviour"]).nullish(),
    summary: z.string(),
    why_it_matters: z.string(),
    aliases: z.array(z.string()),
    entities: z.array(z.string()),
    resources: z.array(z.object({ label: z.string(), url })),
    related_slugs: z.array(slug),
    editorial_rank: z.number().int().min(0).max(100),
    embedding: z.array(z.number().finite()).length(384),
    embedding_model: z.string(),
    first_discovered_at: timestamp,
    last_meaningful_update: timestamp,
  })),
  evidence: z.array(z.object({
    trend_slug: slug,
    url,
    source_title: z.string(),
    source_owner: z.string(),
    evidence_type: z.enum(evidenceTypes),
    published_on: z.iso.date().nullable(),
    discovered_at: timestamp,
    claim: z.string(),
  })),
  measurements: z.array(z.object({
    trend_slug: slug,
    subject_url: url,
    metric: z.enum(["stars", "forks", "contributors"]),
    observed: z.iso.date(),
    value: z.number().int().nonnegative(),
  })),
  redirects: z.record(slug, slug),
});

export type TrendSnapshot = z.output<typeof snapshotSchema>;

export function snapshotMode() {
  return process.env.DATA_MODE === "snapshot" || !process.env.DATABASE_URL;
}

export const snapshotPath = () => path.join(process.cwd(), "data", "trends-snapshot.json");

let snapshotPromise: Promise<TrendSnapshot | null> | undefined;

export function loadTrendSnapshot(): Promise<TrendSnapshot | null> {
  snapshotPromise ??= readFile(snapshotPath(), "utf8")
    .then((contents) => snapshotSchema.parse(JSON.parse(contents)))
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return null;
      snapshotPromise = undefined;
      throw error;
    });
  return snapshotPromise;
}
