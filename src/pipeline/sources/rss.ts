import { stripHtml, validatePublishedDate } from "@/pipeline/text-utils";
import type { RawDocument, SourceAdapter, SourceRow } from "./types";

function extractTag(block: string, tag: string): string | null {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? m[1].trim() : null;
}

function extractAtomLink(block: string): string | null {
  const altMatch = block.match(
    /<link[^>]+rel=["']alternate["'][^>]+href=["']([^"']+)["'][^>]*\/?>/i
  );
  if (altMatch) return altMatch[1].trim();
  const hrefMatch = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch) return hrefMatch[1].trim();
  return extractTag(block, "link");
}

export function parseFeedXml(xml: string, sourceSlug: string): RawDocument[] {
  const docs: RawDocument[] = [];
  const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const itemPattern = isAtom
    ? /<entry[\s>][\s\S]*?<\/entry>/gi
    : /<item[\s>][\s\S]*?<\/item>/gi;

  const blocks = xml.match(itemPattern) ?? [];
  for (const block of blocks) {
    const rawTitle = extractTag(block, "title");
    const title = rawTitle ? stripHtml(rawTitle) : "";
    if (!title) continue;

    const link = isAtom
      ? extractAtomLink(block)
      : extractTag(block, "link") || extractAtomLink(block);
    if (!link) continue;

    const guid =
      extractTag(block, "id") ||
      extractTag(block, "guid") ||
      link;

    const rawDate =
      extractTag(block, "published") ||
      extractTag(block, "pubDate") ||
      extractTag(block, "updated") ||
      extractTag(block, "dc:date");

    let publishedAt: Date | null = null;
    try {
      publishedAt = validatePublishedDate(rawDate);
    } catch {
      publishedAt = null;
    }

    const rawBody =
      extractTag(block, "content:encoded") ||
      extractTag(block, "content") ||
      extractTag(block, "description") ||
      extractTag(block, "summary") ||
      "";
    const bodyText = stripHtml(rawBody).slice(0, 8000);

    const rawAuthor =
      extractTag(block, "dc:creator") ||
      extractTag(block, "author") ||
      null;
    const authorName = rawAuthor
      ? stripHtml(extractTag(rawAuthor, "name") || rawAuthor).slice(0, 100)
      : null;

    docs.push({
      externalId: `${sourceSlug}:${stripHtml(guid).slice(0, 180)}`,
      originalUrl: link.trim(),
      canonicalUrl: link.trim(),
      title,
      authorName: authorName || null,
      sourceType: "article",
      publishedAt,
      contentText: `${title}\n\n${bodyText}`,
      metadata: {
        feedFormat: isAtom ? "atom" : "rss",
      },
    });
  }

  return docs;
}

export const rssAdapter: SourceAdapter = {
  family: "rss",

  async fetchDocuments(source: SourceRow, options?: { limitPerQuery?: number }): Promise<RawDocument[]> {
    const feedUrl = String(source.config.feedUrl || source.base_url);
    const limit = options?.limitPerQuery ?? 30;

    const res = await fetch(feedUrl, {
      headers: {
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
        "User-Agent": "HowSoftwareIsBuilt/0.1 (research-feed-reader)",
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      throw new Error(`Feed ${feedUrl} returned HTTP ${res.status}`);
    }

    const xml = await res.text();
    return parseFeedXml(xml, source.slug).slice(0, limit);
  },
};
