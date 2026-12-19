import type { MetadataRoute } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const baseUrl = process.env.APP_BASE_URL || "http://localhost:3000";

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${baseUrl}/`, changeFrequency: "daily", priority: 1 },
    { url: `${baseUrl}/explore`, changeFrequency: "daily", priority: 0.9 },
    { url: `${baseUrl}/collections`, changeFrequency: "weekly", priority: 0.8 },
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
      return [...staticRoutes, ...practiceRoutes];
    }
    const res = await query<{ slug: string; updated_at: Date }>(
      `SELECT slug, updated_at FROM practices WHERE publication_status = 'published' ORDER BY updated_at DESC LIMIT 1000`
    );
    const practiceRoutes: MetadataRoute.Sitemap = res.rows.map((r) => ({
      url: `${baseUrl}/practices/${r.slug}`,
      lastModified: r.updated_at,
      changeFrequency: "weekly",
      priority: 0.85,
    }));
    return [...staticRoutes, ...practiceRoutes];
  } catch {
    return staticRoutes;
  }
}
