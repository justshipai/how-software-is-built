/**
 * Lightweight, zero-dependency HTML article & metadata extractor.
 * Used for retrieving original source articles discovered via search APIs
 * or outbound links at zero marginal scraping cost.
 */
import { stripHtml, validatePublishedDate } from "./text-utils";

export interface ExtractedWebPage {
  url: string;
  canonicalUrl: string;
  title: string;
  authorName: string | null;
  publishedAt: Date | null;
  contentText: string;
  outboundLinks: string[];
  feedLinks: string[];
}

function getMeta(html: string, nameOrProp: string): string | null {
  const re1 = new RegExp(
    `<meta[^>]+(?:name|property)=["']${nameOrProp}["'][^>]+content=["']([^"']+)["']`,
    "i"
  );
  const m1 = html.match(re1);
  if (m1) return m1[1].trim();
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${nameOrProp}["']`,
    "i"
  );
  const m2 = html.match(re2);
  return m2 ? m2[1].trim() : null;
}

function extractDateFromHtml(html: string): Date | null {
  const candidates: Array<string | null> = [
    getMeta(html, "article:published_time"),
    getMeta(html, "og:published_time"),
    getMeta(html, "datePublished"),
    getMeta(html, "publishdate"),
    getMeta(html, "DC.date.issued"),
  ];

  // JSON-LD datePublished
  const jsonLdMatch = html.match(/"datePublished"\s*:\s*"([^"]+)"/i);
  if (jsonLdMatch) candidates.push(jsonLdMatch[1]);

  // <time datetime="...">
  const timeMatch = html.match(/<time[^>]+datetime=["']([^"']+)["']/i);
  if (timeMatch) candidates.push(timeMatch[1]);

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const d = validatePublishedDate(raw);
      if (d) return d;
    } catch {
      // try next candidate
    }
  }
  return null;
}

export function parseHtmlPage(html: string, url: string): ExtractedWebPage {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    getMeta(html, "og:title") ||
    (titleMatch ? stripHtml(titleMatch[1]) : "") ||
    url;

  const canonicalMatch = html.match(
    /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i
  );
  const canonicalUrl = canonicalMatch ? canonicalMatch[1].trim() : url;

  const authorName =
    getMeta(html, "author") ||
    getMeta(html, "article:author") ||
    (() => {
      const m = html.match(/"author"\s*:\s*\{[^}]*"name"\s*:\s*"([^"]+)"/i);
      return m ? m[1] : null;
    })();

  const publishedAt = extractDateFromHtml(html);

  // Discover RSS/Atom feed links in <head>
  const feedLinks: string[] = [];
  const feedRe =
    /<link[^>]+type=["']application\/(?:rss|atom)\+xml["'][^>]+href=["']([^"']+)["']/gi;
  let fm: RegExpExecArray | null;
  while ((fm = feedRe.exec(html)) !== null) {
    try {
      feedLinks.push(new URL(fm[1], url).toString());
    } catch {
      // ignore invalid URL
    }
  }

  // Prefer <article> or <main> content if available
  const articleMatch =
    html.match(/<article[\s>][\s\S]*?<\/article>/i) ||
    html.match(/<main[\s>][\s\S]*?<\/main>/i);
  const bodyHtml = articleMatch ? articleMatch[0] : html;

  // Strip scripts, styles, nav, footer, aside before stripping HTML tags
  const cleanedHtml = bodyHtml
    .replace(/<(script|style|noscript|nav|footer|aside|svg)[\s>][\s\S]*?<\/\1>/gi, " ");

  const contentText = stripHtml(cleanedHtml).slice(0, 45_000);

  // Extract outbound links for continuous source discovery
  const outboundLinks: string[] = [];
  const seen = new Set<string>();
  const hrefRe = /href=["'](https?:\/\/[^"'#\s]+)["']/gi;
  let lm: RegExpExecArray | null;
  while ((lm = hrefRe.exec(bodyHtml)) !== null && outboundLinks.length < 25) {
    const link = lm[1];
    if (!seen.has(link)) {
      seen.add(link);
      outboundLinks.push(link);
    }
  }

  return {
    url,
    canonicalUrl,
    title: title.slice(0, 300),
    authorName: authorName ? authorName.slice(0, 120) : null,
    publishedAt,
    contentText,
    outboundLinks,
    feedLinks,
  };
}

export async function fetchAndExtractWebPage(
  url: string,
  timeoutMs = 10_000
): Promise<ExtractedWebPage | null> {
  try {
    const res = await fetch(url, {
      headers: {
        "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)",
        Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (!ct.includes("text/html") && !ct.includes("text/plain") && !ct.includes("xhtml")) {
      return null;
    }

    const html = await res.text();
    if (html.length < 200) return null;
    const parsed = parseHtmlPage(html, res.url || url);
    if (parsed.contentText.length < 180) return null;
    return parsed;
  } catch {
    return null;
  }
}
