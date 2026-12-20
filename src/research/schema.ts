import { z } from "zod";

export const evidenceTypes = [
  "existence",
  "experimentation",
  "implementation",
  "independent_adoption",
  "attention",
  "quantitative_growth",
] as const;

export function publicSourceUrl(value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !host.includes(".") || /^(?:\d+\.){3}\d+$/.test(host) ||
        /(?:^|\.)(?:localhost|local|internal|x\.com|twitter\.com|t\.co)$/.test(host)) {
      return null;
    }
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_|ref$)/i.test(key)) url.searchParams.delete(key);
    }
    return url.href;
  } catch {
    return null;
  }
}

const text = (maximum: number) => z.string().trim().min(1).max(maximum);
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(90);
const sourceUrl = z.string().max(1000).refine((value) => publicSourceUrl(value) === value);

export const planSchema = z.object({
  actions: z.array(z.object({
    tool: z.enum(["x", "github", "web", "inspect"]),
    query: text(512),
  })).max(8),
  leads: z.array(text(220)).max(8),
});

export const candidateSchema = z.object({
  slug,
  classification: z.enum(["trend", "early_signal"]),
  title: text(110),
  summary: text(300),
  whyItMatters: text(1300),
  aliases: z.array(text(90)).max(18),
  entities: z.array(text(100)).max(18),
  resources: z.array(z.object({ label: text(100), url: sourceUrl })).max(8),
  relatedSlugs: z.array(slug).max(8),
  editorialRank: z.number().int().min(0).max(100),
  change: z.enum(["publish", "update", "merge", "retire"]),
  replacedSlug: slug.nullable(),
  reason: text(500),
  evidence: z.array(z.object({
    url: sourceUrl,
    claim: text(350),
    exactExcerpt: text(350),
    type: z.enum(evidenceTypes),
    primary: z.boolean(),
    owner: text(100),
  })).min(1).max(8),
});

export const proposalsSchema = z.object({
  candidates: z.array(candidateSchema).max(12),
  dismissed: z.array(z.object({ title: text(110), reason: text(500) })).max(15),
});

export const reviewSchema = z.object({
  approved: z.boolean(),
  reason: text(600),
  supportedEvidence: z.array(z.number().int().min(0)).max(8),
});

export type Candidate = z.infer<typeof candidateSchema>;
export type Source = {
  url: string;
  title: string;
  body: string;
  publishedOn: string | null;
  discoveredAt: string;
};
export type Measurement = {
  url: string;
  stars: number;
  forks: number;
  contributors: number | null;
  releases: { tag: string; publishedAt: string }[];
};
