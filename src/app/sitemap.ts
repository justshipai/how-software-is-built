import type { MetadataRoute } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.APP_BASE_URL || "https://buildertrends.cloud.run";

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, changeFrequency: "daily", priority: 1 },
    { url: `${baseUrl}/explore`, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/collections`, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/briefings`, changeFrequency: "weekly", priority: 0.85 },
    { url: `${baseUrl}/methodology`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${baseUrl}/submit`, changeFrequency: "monthly", priority: 0.5 },
  ];

  try {
    if (isSnapshotMode()) {
      const snap = loadCorpusSnapshot();
      const practiceRoutes: MetadataRoute.Sitemap = snap.practices.map((p) => ({
        url: `${baseUrl}/practices/${p.slug}`,
        lastModified: new Date(p.updatedAt),
        changeFrequency: "weekly",
        priority: 0.85,
      }));
      const collectionRoutes: MetadataRoute.Sitemap = snap.collections.map((c) => ({
        url: `${baseUrl}/collections/${c.slug}`,
        changeFrequency: "weekly",
        priority: 0.8,
      }));
      const briefingRoutes: MetadataRoute.Sitemap = (snap.weeklyBriefings ?? []).map((b) => ({
        url: `${baseUrl}/briefings/${b.slug}`,
        lastModified: new Date(b.published_at),
        changeFrequency: "weekly",
        priority: 0.8,
      }));
      return [...staticRoutes, ...practiceRoutes, ...collectionRoutes, ...briefingRoutes];
    }

    const res = await query<{ slug: string; updated_at: Date }>(
      `SELECT slug, updated_at FROM practices WHERE publication_status = 'published' ORDER BY updated_at DESC LIMIT 1000`
    );
    return [
      ...staticRoutes,
      ...res.rows.map((r) => ({
        url: `${baseUrl}/practices/${r.slug}`,
        lastModified: r.updated_at,
        changeFrequency: "weekly" as const,
        priority: 0.85,
      })),
    ];
  } catch {
    return staticRoutes;
  }
}
