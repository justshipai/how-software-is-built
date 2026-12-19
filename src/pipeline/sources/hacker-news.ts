import { stripHtml, validatePublishedDate } from "@/pipeline/text-utils";
import type { RawDocument, SourceAdapter, SourceRow } from "./types";

interface AlgoliaHit {
  objectID: string;
  title?: string | null;
  story_title?: string | null;
  url?: string | null;
  story_url?: string | null;
  author?: string | null;
  story_text?: string | null;
  comment_text?: string | null;
  created_at?: string | null;
  points?: number | null;
  num_comments?: number | null;
  _tags?: string[];
}

interface AlgoliaResponse {
  hits?: AlgoliaHit[];
}

export const hackerNewsAdapter: SourceAdapter = {
  family: "hacker_news",

  async fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]> {
    const queries = Array.isArray(source.config.queries)
      ? (source.config.queries as string[])
      : [];
    const hitsPerPage = Math.min(options?.limitPerQuery ?? 15, 40);
    const docs: RawDocument[] = [];
    const seen = new Set<string>();

    // Restrict to the last 24 months for historical baseline
    const twoYearsAgoSec = Math.floor((Date.now() - 730 * 24 * 60 * 60 * 1000) / 1000);

    for (const q of queries) {
      const url = new URL(`${source.base_url}/search`);
      url.searchParams.set("query", q);
      url.searchParams.set("tags", "(story,show_hn,ask_hn)");
      url.searchParams.set("numericFilters", `created_at_i>${twoYearsAgoSec},points>5`);
      url.searchParams.set("hitsPerPage", String(hitsPerPage));

      const res = await fetch(url.toString(), {
        headers: {
          Accept: "application/json",
          "User-Agent": "HowSoftwareIsBuilt/0.1 (research-bot)",
        },
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) continue;

      const data = (await res.json()) as AlgoliaResponse;
      for (const hit of data.hits ?? []) {
        if (!hit.objectID || seen.has(hit.objectID)) continue;
        seen.add(hit.objectID);

        const title = (hit.title || hit.story_title || "").trim();
        if (!title) continue;

        const hnUrl = `https://news.ycombinator.com/item?id=${hit.objectID}`;
        const targetUrl = hit.url || hit.story_url || hnUrl;
        const bodyRaw = hit.story_text || hit.comment_text || "";
        const bodyText = stripHtml(bodyRaw);

        const combinedContent = [
          `Title: ${title}`,
          targetUrl !== hnUrl ? `Linked URL: ${targetUrl}` : null,
          `Hacker News discussion: ${hnUrl}`,
          `Points: ${hit.points ?? 0} | Comments: ${hit.num_comments ?? 0}`,
          bodyText ? `\n${bodyText}` : null,
        ]
          .filter(Boolean)
          .join("\n");

        let publishedAt: Date | null = null;
        try {
          publishedAt = validatePublishedDate(hit.created_at);
        } catch {
          publishedAt = null;
        }

        docs.push({
          externalId: `hn-${hit.objectID}`,
          originalUrl: hnUrl,
          canonicalUrl: targetUrl,
          title,
          authorHandle: hit.author ?? null,
          sourceType: "discussion",
          publishedAt,
          contentText: combinedContent,
          metadata: {
            query: q,
            points: hit.points ?? 0,
            numComments: hit.num_comments ?? 0,
            hnUrl,
            linkedUrl: hit.url ?? null,
          },
        });
      }
    }

    return docs;
  },
};
