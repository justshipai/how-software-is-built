import { stripHtml, validatePublishedDate } from "@/pipeline/text-utils";
import type { RawDocument, SourceAdapter, SourceRow } from "./types";

interface DevToArticleSummary {
  id: number;
  title: string;
  description?: string;
  url: string;
  canonical_url?: string;
  published_at?: string;
  tag_list?: string[];
  positive_reactions_count?: number;
  user?: {
    name?: string;
    username?: string;
  };
  organization?: {
    name?: string;
  };
}

interface DevToArticleFull extends DevToArticleSummary {
  body_markdown?: string;
  body_html?: string;
}

export const devtoAdapter: SourceAdapter = {
  family: "devto",

  async fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]> {
    const tags = Array.isArray(source.config.tags)
      ? (source.config.tags as string[])
      : [];
    const perPage = Math.min(options?.limitPerQuery ?? 10, 25);
    const docs: RawDocument[] = [];
    const seen = new Set<number>();

    for (const tag of tags) {
      const url = new URL(source.base_url);
      url.searchParams.set("tag", tag);
      url.searchParams.set("top", "365");
      url.searchParams.set("per_page", String(perPage));

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "HowSoftwareIsBuilt/0.1",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;

      const items = (await res.json()) as DevToArticleSummary[];
      for (const item of items) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);

        // Fetch full markdown/HTML body for rich observation extraction
        let fullText = item.description ?? "";
        try {
          const detailRes = await fetch(`https://dev.to/api/articles/${item.id}`, {
            headers: {
              Accept: "application/json",
              "User-Agent": "HowSoftwareIsBuilt/0.1",
            },
            signal: AbortSignal.timeout(12_000),
          });
          if (detailRes.ok) {
            const detail = (await detailRes.json()) as DevToArticleFull;
            fullText = detail.body_markdown
              ? detail.body_markdown.slice(0, 8000)
              : stripHtml(detail.body_html || item.description || "").slice(0, 8000);
          }
        } catch {
          // Keep summary description if detail fetch times out
        }

        let publishedAt: Date | null = null;
        try {
          publishedAt = validatePublishedDate(item.published_at);
        } catch {
          publishedAt = null;
        }

        docs.push({
          externalId: `devto-${item.id}`,
          originalUrl: item.url,
          canonicalUrl: item.canonical_url || item.url,
          title: item.title,
          authorName: item.user?.name ?? null,
          authorHandle: item.user?.username ?? null,
          organisationName: item.organization?.name ?? null,
          sourceType: "article",
          publishedAt,
          contentText: `${item.title}\n\n${fullText}`,
          metadata: {
            tag,
            tags: item.tag_list ?? [],
            reactions: item.positive_reactions_count ?? 0,
          },
        });
      }
    }

    return docs;
  },
};
