import type { MetadataRoute } from "next";
import { listTrends } from "@/trends/catalogue";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.APP_BASE_URL || "https://buildertrends.cloud.run";
  const trends = await listTrends("", false);
  return [
    { url: new URL("/", base).href },
    ...trends.map((trend) => ({
      url: new URL(`/trends/${trend.slug}`, base).href,
      lastModified: trend.last_meaningful_update,
    })),
  ];
}
