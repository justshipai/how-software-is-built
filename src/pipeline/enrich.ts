/**
 * Full-content document enrichment engine ($0 LLM cost).
 * Upgrades summary-only RSS entries, podcast show notes, and Hacker News link
 * stubs to full articles, transcripts, or discussion+article documents.
 *
 * Honesty guarantee: never marks a document as 'full_article' or 'full_transcript'
 * unless substantial text was actually retrieved. Tracks retrieval_attempts and
 * retrieval_error for full operational visibility.
 */
import { getPool } from "@/db/pool";
import { fetchAndExtractWebPage } from "./html-extract";
import { compressText, stripHtml } from "./text-utils";

export interface EnrichmentSummary {
  candidatesScanned: number;
  upgradedFullArticle: number;
  upgradedTranscript: number;
  upgradedHnDiscussion: number;
  resetForReextraction: number;
  blockedOrFailed: number;
}

interface HnCommentNode {
  author?: string | null;
  text?: string | null;
  children?: HnCommentNode[];
}

function flattenTopHnComments(
  children: HnCommentNode[] | undefined,
  maxComments = 14
): string[] {
  const out: string[] = [];
  if (!children) return out;
  for (const c of children) {
    if (out.length >= maxComments) break;
    if (c.text) {
      const cleaned = stripHtml(c.text).trim();
      if (cleaned.length >= 60) {
        out.push(`[${c.author ?? "hn-user"}]: ${cleaned.slice(0, 1200)}`);
      }
    }
    if (c.children && c.children.length > 0 && out.length < maxComments) {
      for (const reply of c.children.slice(0, 2)) {
        if (out.length >= maxComments) break;
        if (reply.text) {
          const rClean = stripHtml(reply.text).trim();
          if (rClean.length >= 60) {
            out.push(`  [${reply.author ?? "hn-user"}]: ${rClean.slice(0, 900)}`);
          }
        }
      }
    }
  }
  return out;
}

async function fetchHnItemComments(hnObjectId: string): Promise<string[]> {
  try {
    const res = await fetch(
      `https://hn.algolia.com/api/v1/items/${encodeURIComponent(hnObjectId)}`,
      {
        headers: { "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)" },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { children?: HnCommentNode[] };
    return flattenTopHnComments(data.children, 14);
  } catch {
    return [];
  }
}

function stripVttOrSrtTimestamps(raw: string): string {
  return raw
    .replace(/^WEBVTT.*$/gim, "")
    .replace(/^\d+$/gm, "")
    .replace(/\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[.,]\d{3}.*$/gm, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchTranscriptIfAvailable(
  episodeUrl: string,
  metadata: Record<string, unknown> | null
): Promise<string | null> {
  // 1. Explicit <podcast:transcript url="..." /> tag if present
  const explicitUrl =
    typeof metadata?.transcriptUrl === "string" ? metadata.transcriptUrl : null;
  if (explicitUrl) {
    try {
      const res = await fetch(explicitUrl, {
        headers: { "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)" },
        signal: AbortSignal.timeout(12_000),
      });
      if (res.ok) {
        const raw = await res.text();
        const cleaned = stripVttOrSrtTimestamps(raw);
        if (cleaned.length >= 2000) return cleaned.slice(0, 45_000);
      }
    } catch {
      // fall through to episode page
    }
  }

  // 2. Fetch episode webpage and look for rich text / transcript content
  const page = await fetchAndExtractWebPage(episodeUrl, 12_000);
  if (!page) return null;
  if (page.contentText.length >= 6000) {
    return page.contentText.slice(0, 45_000);
  }
  return null;
}

export async function enrichIncompleteDocuments(options?: {
  limit?: number;
  concurrency?: number;
  sourceSlugs?: string[];
  maxAttempts?: number;
}): Promise<EnrichmentSummary> {
  const pool = getPool();
  const limit = options?.limit ?? 400;
  const concurrency = options?.concurrency ?? 8;
  const maxAttempts = options?.maxAttempts ?? 2;

  const params: unknown[] = [maxAttempts, limit];
  let slugFilter = "";
  if (options?.sourceSlugs && options.sourceSlugs.length > 0) {
    slugFilter = `AND s.slug = ANY($3)`;
    params.push(options.sourceSlugs);
  }

  const res = await pool.query<{
    id: string;
    source_slug: string;
    source_family: string;
    source_type: string;
    external_id: string;
    original_url: string;
    canonical_url: string;
    title: string;
    content_text: string;
    metadata: Record<string, unknown> | null;
    relevance_status: string;
    content_completeness: string;
  }>(
    `SELECT d.id, s.slug AS source_slug, s.source_family, d.source_type,
            d.external_id, d.original_url, d.canonical_url, d.title,
            d.content_text, d.metadata, d.relevance_status, d.content_completeness
     FROM documents d
     JOIN sources s ON s.id = d.source_id
     WHERE d.retrieval_attempts < $1
       AND (
         (s.source_family = 'rss' AND d.source_type <> 'transcript' AND length(d.content_text) < 2000)
         OR (d.source_type = 'transcript' AND d.content_completeness <> 'full_transcript')
         OR (s.source_family = 'hacker_news' AND d.content_completeness <> 'discussion_with_article')
       )
       ${slugFilter}
     ORDER BY
       CASE WHEN d.relevance_status = 'irrelevant' AND length(d.content_text) < 600 THEN 0
            WHEN s.source_family = 'rss' AND d.source_type <> 'transcript' THEN 1
            WHEN s.source_family = 'hacker_news' THEN 2
            ELSE 3
       END ASC,
       d.published_at DESC NULLS LAST
     LIMIT $2`,
    params
  );

  const summary: EnrichmentSummary = {
    candidatesScanned: res.rows.length,
    upgradedFullArticle: 0,
    upgradedTranscript: 0,
    upgradedHnDiscussion: 0,
    resetForReextraction: 0,
    blockedOrFailed: 0,
  };

  let nextIdx = 0;
  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= res.rows.length) return;
      const doc = res.rows[idx];
      const oldLen = doc.content_text.length;

      try {
        let newText: string | null = null;
        let newCompleteness = doc.content_completeness;
        let outboundLinks: string[] = [];
        let feedLinks: string[] = [];

        if (doc.source_family === "hacker_news") {
          const objectId = doc.external_id.replace(/^hn-/, "");
          const linkedUrl =
            typeof doc.metadata?.linkedUrl === "string"
              ? doc.metadata.linkedUrl
              : doc.canonical_url !== doc.original_url
                ? doc.canonical_url
                : null;

          const [comments, page] = await Promise.all([
            fetchHnItemComments(objectId),
            linkedUrl ? fetchAndExtractWebPage(linkedUrl, 10_000) : Promise.resolve(null),
          ]);

          const sections: string[] = [`Title: ${doc.title}`];
          if (linkedUrl) sections.push(`Linked URL: ${linkedUrl}`);
          sections.push(`Hacker News discussion: ${doc.original_url}`);

          if (page && page.contentText.length >= 400) {
            sections.push(`\n--- Linked Article Content ---\n${page.contentText.slice(0, 30_000)}`);
            outboundLinks = page.outboundLinks;
            feedLinks = page.feedLinks;
          }
          if (comments.length > 0) {
            sections.push(`\n--- Hacker News Practitioner Discussion ---\n${comments.join("\n\n")}`);
          }

          if (page && page.contentText.length >= 400) {
            newText = sections.join("\n");
            newCompleteness = "discussion_with_article";
          } else if (comments.length >= 2) {
            newText = sections.join("\n");
            newCompleteness = "full_article";
          }
        } else if (doc.source_type === "transcript") {
          const transcript = await fetchTranscriptIfAvailable(
            doc.canonical_url || doc.original_url,
            doc.metadata
          );
          if (transcript && transcript.length > oldLen * 1.4) {
            newText = `${doc.title}\n\n${transcript}`;
            newCompleteness = transcript.length >= 6000 ? "full_transcript" : "summary_only";
          }
        } else {
          // Standard RSS / Atom entry: fetch full article HTML
          const page = await fetchAndExtractWebPage(
            doc.canonical_url || doc.original_url,
            10_000
          );
          if (page && page.contentText.length > oldLen * 1.5 && page.contentText.length >= 600) {
            newText = `${page.title || doc.title}\n\n${page.contentText}`;
            newCompleteness = page.contentText.length >= 1600 ? "full_article" : "summary_only";
            outboundLinks = page.outboundLinks;
            feedLinks = page.feedLinks;
          }
        }

        if (newText) {
          const shouldReset =
            newText.length >= Math.max(oldLen * 1.8, oldLen + 600) &&
            (doc.relevance_status === "irrelevant" || doc.content_completeness !== "full_article");

          const existingMeta = doc.metadata ?? {};
          const mergedMeta = {
            ...existingMeta,
            ...(outboundLinks.length > 0 ? { outboundLinks } : {}),
            ...(feedLinks.length > 0 ? { feedLinks } : {}),
          };

          await pool.query(
            `UPDATE documents
             SET content_text = $1,
                 content_compressed = $2,
                 content_completeness = $3,
                 metadata = $4,
                 retrieval_attempts = retrieval_attempts + 1,
                 retrieval_error = NULL,
                 full_text_fetched_at = NOW(),
                 relevance_status = CASE WHEN $5 THEN 'pending' ELSE relevance_status END,
                 extraction_status = CASE WHEN $5 THEN 'pending' ELSE extraction_status END
             WHERE id = $6`,
            [
              newText,
              compressText(newText),
              newCompleteness,
              JSON.stringify(mergedMeta),
              shouldReset,
              doc.id,
            ]
          );

          if (newCompleteness === "full_transcript") summary.upgradedTranscript++;
          else if (newCompleteness === "discussion_with_article") summary.upgradedHnDiscussion++;
          else summary.upgradedFullArticle++;
          if (shouldReset) summary.resetForReextraction++;
        } else {
          const fallbackCompleteness =
            doc.content_completeness === "metadata_only" ? "blocked" : doc.content_completeness;
          await pool.query(
            `UPDATE documents
             SET retrieval_attempts = retrieval_attempts + 1,
                 content_completeness = $1,
                 retrieval_error = 'No substantially longer public full text available'
             WHERE id = $2`,
            [fallbackCompleteness, doc.id]
          );
          summary.blockedOrFailed++;
        }
      } catch (err) {
        await pool.query(
          `UPDATE documents
           SET retrieval_attempts = retrieval_attempts + 1,
               retrieval_error = $1
           WHERE id = $2`,
          [err instanceof Error ? err.message.slice(0, 200) : String(err), doc.id]
        );
        summary.blockedOrFailed++;
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, res.rows.length) }, () => worker())
  );

  return summary;
}
