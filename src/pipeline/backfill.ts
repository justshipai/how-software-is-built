/**
 * Targeted historical research & backfill engine for canonical practices (Jan 2023+).
 *
 * Historical integrity guarantees:
 * - Every document and observation collected via targeted research is tagged
 *   `collection_mode = 'targeted_backfill'` and NEVER contributes to ongoing
 *   monitored-cohort momentum calculations.
 * - Documents are cached by canonical_url and content_fingerprint so unchanged
 *   content is never re-fetched or re-processed.
 * - Uses a low-cost relevance screening stage before full extraction.
 * - Deduplicates against existing observations and underlying implementations
 *   before associating with the existing canonical practice (never creates new
 *   practices for individual implementations).
 */
import { z } from "zod";
import { getPool } from "@/db/pool";
import { callStructuredLlm } from "./llm";
import { fetchAndExtractWebPage } from "./html-extract";
import { screenDocumentRelevance } from "./screener";
import {
  compressText,
  computeContentHash,
  normalizeCanonicalUrl,
  validatePublishedDate,
} from "./text-utils";
import { validateAndCleanEvidence } from "./validate-evidence";

const JAN_2023_UNIX = Math.floor(new Date("2023-01-01T00:00:00Z").getTime() / 1000);

export interface SearchHit {
  url: string;
  title: string;
  snippet: string;
  publishedAt: Date | null;
  author: string | null;
  provider: string;
  sourceDomain: string;
}

export interface PracticeTarget {
  id: string;
  slug: string;
  name: string;
  shortDescription: string;
  disciplines: string[];
}

export interface BackfillPracticeResult {
  practiceId: string;
  practiceSlug: string;
  practiceName: string;
  disciplines: string[];
  queriesGenerated: string[];
  providersUsed: string[];
  docsDiscovered: number;
  docsRetrieved: number;
  docsCached: number;
  docsRelevant: number;
  observationsExtracted: number;
  observationsValidated: number;
  uniqueImplementations: number;
  earliestEvidenceDate: string | null;
  costUsd: number;
}

const QueryGenSchema = z.object({
  queries: z.array(z.string().min(4).max(90)).min(3).max(5),
});

const BackfillExtractionSchema = z.object({
  matchesPractice: z.boolean(),
  exampleHeadline: z.string().max(140).nullable().default(null),
  whatTheyDid: z.string().max(420).nullable().default(null),
  implementingPractitioner: z.string().max(100).nullable().default(null),
  implementingOrganisation: z.string().max(100).nullable().default(null),
  sourceAuthor: z.string().max(100).nullable().default(null),
  evidenceType: z
    .enum([
      "practitioner_account",
      "company_blog",
      "demonstration",
      "public_repo",
      "workflow_template",
      "podcast_interview",
      "community_discussion",
      "case_study",
    ])
    .default("practitioner_account"),
  adoptionStage: z
    .enum([
      "demonstrated",
      "experimented_with",
      "implemented",
      "regularly_used",
      "adopted_by_team",
    ])
    .default("demonstrated"),
  reportedOutcome: z.string().max(260).nullable().default(null),
  supportingExcerpt: z.string().max(450).default(""),
  tools: z.array(z.string().max(50)).max(6).default([]),
  confidence: z.number().min(0).max(1).default(0.75),
});

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "unknown";
  }
}

/**
 * Generates 4 diverse, tool-agnostic search queries for a canonical practice.
 */
export async function generateSemanticQueries(
  practice: PracticeTarget
): Promise<{ queries: string[]; costUsd: number }> {
  const res = await callStructuredLlm({
    tier: "fast",
    operation: "relevance",
    schema: QueryGenSchema,
    systemPrompt:
      "You are a research analyst generating concise 3-to-6-word search queries to find real practitioner accounts, engineering/product/design blog posts, and case studies from 2023 onwards. Return JSON with a `queries` array.",
    userPrompt: `Practice: "${practice.name}"
Description: ${practice.shortDescription}
Disciplines: ${practice.disciplines.join(", ")}

Generate 4 diverse, concise search queries (3 to 6 words each) covering:
1. Direct activity wording
2. Alternative practitioner terminology
3. A concrete workflow or implementation angle
4. A case study / lessons learned angle

Avoid boolean operators and quotes. Keep them natural for HN Algolia, GitHub, and web search.`,
  });

  return { queries: res.data.queries, costUsd: res.costUsd };
}

/**
 * Search Provider 1: Hacker News Algolia API (Jan 2023+, $0 cost).
 * Surfaces original practitioner blog posts, Show HN implementations, and discussions.
 */
async function searchHnAlgolia(query: string, limit = 8): Promise<SearchHit[]> {
  const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
    query
  )}&tags=story&numericFilters=created_at_i>=${JAN_2023_UNIX},points>=5&hitsPerPage=${limit}`;

  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "BuilderTrends/1.0" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{
        objectID: string;
        title?: string;
        url?: string;
        story_text?: string;
        author?: string;
        created_at?: string;
      }>;
    };

    const out: SearchHit[] = [];
    for (const h of data.hits ?? []) {
      const targetUrl =
        h.url && h.url.startsWith("http")
          ? h.url
          : `https://news.ycombinator.com/item?id=${h.objectID}`;
      out.push({
        url: targetUrl,
        title: h.title ?? "",
        snippet: (h.story_text ?? h.title ?? "").slice(0, 600),
        publishedAt: h.created_at ? validatePublishedDate(h.created_at) : null,
        author: h.author ?? null,
        provider: "hn_algolia",
        sourceDomain: domainOf(targetUrl),
      });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Search Provider 2: DEV Community public API ($0 cost).
 */
async function searchDevTo(query: string, limit = 5): Promise<SearchHit[]> {
  // DEV.to supports tag/top filtering; use first keyword as tag fallback if clean
  const tag = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, "")
    .split(/\s+/)
    .find((w) => w.length >= 4 && !["with", "from", "using", "into", "that", "this"].includes(w));
  if (!tag) return [];

  try {
    const res = await fetch(
      `https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&per_page=${limit}&top=365`,
      {
        headers: { "User-Agent": "BuilderTrends/1.0" },
        signal: AbortSignal.timeout(8000),
      }
    );
    if (!res.ok) return [];
    const items = (await res.json()) as Array<{
      url?: string;
      title?: string;
      description?: string;
      published_at?: string;
      user?: { name?: string };
    }>;
    const words = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 4);

    return items
      .filter((it) => {
        const text = `${it.title ?? ""} ${it.description ?? ""}`.toLowerCase();
        return words.some((w) => text.includes(w));
      })
      .map((it) => ({
        url: it.url ?? "",
        title: it.title ?? "",
        snippet: it.description ?? "",
        publishedAt: it.published_at ? validatePublishedDate(it.published_at) : null,
        author: it.user?.name ?? null,
        provider: "devto",
        sourceDomain: "dev.to",
      }))
      .filter((h) => Boolean(h.url));
  } catch {
    return [];
  }
}

/**
 * Search Provider 3 (Optional, activated when EXA_API_KEY is configured):
 * Exa neural search with native Jan 2023+ date filtering.
 */
async function searchExa(query: string, limit = 6): Promise<SearchHit[]> {
  const apiKey = process.env.EXA_SEARCH_API_KEY || process.env.EXA_API_KEY;
  if (!apiKey) return [];
  // Ensure Exa neural search stays anchored in software product/design/engineering
  const scopedQuery = /\b(software|code|coding|figma|prd|github|llm|ai|agent|developer|ux|ui|engineering|saas)\b/i.test(
    query
  )
    ? query
    : `${query} software engineering product design`;
  try {
    const res = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query: scopedQuery,
        numResults: limit,
        startPublishedDate: "2023-01-01T00:00:00.000Z",
        type: "auto",
        contents: { text: { maxCharacters: 4500 } },
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        url?: string;
        title?: string;
        text?: string;
        publishedDate?: string;
        author?: string;
      }>;
    };
    return (data.results ?? [])
      .filter((r) => Boolean(r.url))
      .map((r) => ({
        url: r.url!,
        title: r.title ?? "",
        snippet: (r.text ?? "").slice(0, 4000),
        publishedAt: r.publishedDate ? validatePublishedDate(r.publishedDate) : null,
        author: r.author ?? null,
        provider: "exa",
        sourceDomain: domainOf(r.url!),
      }));
  } catch {
    return [];
  }
}

/**
 * Search Provider 4 (Optional, activated when TAVILY_API_KEY is configured):
 */
async function searchTavily(query: string, limit = 6): Promise<SearchHit[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) return [];
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        max_results: limit,
        search_depth: "basic",
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        url?: string;
        title?: string;
        content?: string;
        published_date?: string;
      }>;
    };
    return (data.results ?? [])
      .filter((r) => Boolean(r.url))
      .map((r) => ({
        url: r.url!,
        title: r.title ?? "",
        snippet: (r.content ?? "").slice(0, 3000),
        publishedAt: r.published_date ? validatePublishedDate(r.published_date) : null,
        author: null,
        provider: "tavily",
        sourceDomain: domainOf(r.url!),
      }));
  } catch {
    return [];
  }
}

/**
 * Search Provider 5: Local PostgreSQL full-text search over newly ingested
 * monitored archives (e.g. Lenny's Podcast, PostHog, Shopify, Eugene Yan, Design Better)
 * that have not yet been linked to this practice.
 */
async function searchLocalPendingCorpus(
  queries: string[],
  limit = 10
): Promise<Array<{ id: string; url: string; title: string; contentText: string; publishedAt: Date | null; authorName: string | null; sourceId: string; sourceName: string }>> {
  const pool = getPool();
  // Build strict per-query AND groups joined by OR, so a document must match all
  // significant words of at least one generated query (preventing loose OR drift)
  const stopWords = new Set([
    "with", "from", "using", "into", "that", "this", "your", "their", "about",
    "how", "for", "and", "the", "software", "teams", "team", "workflow", "workflows",
    "case", "study", "lessons", "learned", "tools", "tool",
  ]);
  const queryGroups = queries
    .map((q) =>
      q
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 4 && !stopWords.has(w))
        .slice(0, 4)
    )
    .filter((words) => words.length >= 2)
    .map((words) => `(${words.join(" & ")})`);

  if (queryGroups.length === 0) return [];
  const tsQueryExpr = queryGroups.join(" | ");

  const res = await pool.query<{
    id: string;
    canonical_url: string;
    title: string;
    content_text: string;
    published_at: Date | null;
    author_name: string | null;
    source_id: string;
    source_name: string;
  }>(
    `SELECT d.id, d.canonical_url, d.title, d.content_text, d.published_at,
            d.author_name, d.source_id, s.name AS source_name
     FROM documents d
     JOIN sources s ON s.id = d.source_id
     WHERE d.published_at >= '2023-01-01'::timestamptz
       AND s.source_family <> 'n8n'
       AND to_tsvector('english', d.title || ' ' || left(d.content_text, 2500))
           @@ to_tsquery('english', $1)
       AND NOT EXISTS (
         SELECT 1 FROM observations o WHERE o.document_id = d.id
       )
     ORDER BY ts_rank(
       to_tsvector('english', d.title || ' ' || left(d.content_text, 2500)),
       to_tsquery('english', $1)
     ) DESC
     LIMIT $2`,
    [tsQueryExpr, limit]
  );

  return res.rows.map((r) => ({
    id: r.id,
    url: r.canonical_url,
    title: r.title,
    contentText: r.content_text,
    publishedAt: r.published_at,
    authorName: r.author_name,
    sourceId: r.source_id,
    sourceName: r.source_name,
  }));
}

/**
 * Ensure the virtual source record for targeted historical web research exists.
 */
async function ensureTargetedResearchSourceId(): Promise<string> {
  const pool = getPool();
  const res = await pool.query<{ id: string }>(
    `INSERT INTO sources (
      slug, name, source_family, access_method, base_url, config,
      ingestion_frequency, reliability_tier, discipline_coverage,
      historical_availability, licensing_notes, is_enabled,
      source_category, ingestion_status
    ) VALUES (
      'targeted-historical-research',
      'Targeted Historical Research (2023+)',
      'targeted_web',
      'search_api+html',
      'https://hn.algolia.com',
      '{}'::jsonb,
      'manual',
      'standard',
      ARRAY['product','design','engineering'],
      'Jan 2023 onwards (targeted backfill, excluded from monitored momentum cohort)',
      'Public web articles and discussions retrieved via public APIs',
      FALSE,
      'targeted_web_research',
      'active'
    )
    ON CONFLICT (slug) DO UPDATE SET updated_at = NOW()
    RETURNING id`
  );
  return res.rows[0].id;
}

/**
 * Runs targeted historical research for a single canonical practice.
 */
export async function backfillSinglePractice(
  practice: PracticeTarget,
  options: {
    runBatch: string;
    maxExternalDocs?: number;
    maxLocalDocs?: number;
  }
): Promise<BackfillPracticeResult> {
  const pool = getPool();
  const maxExternal = options.maxExternalDocs ?? 8;
  const maxLocal = options.maxLocalDocs ?? 6;
  const targetedSourceId = await ensureTargetedResearchSourceId();

  const providersUsed = ["hn_algolia", "local_archive"];
  if (process.env.EXA_SEARCH_API_KEY || process.env.EXA_API_KEY) providersUsed.push("exa");
  if (process.env.TAVILY_API_KEY) providersUsed.push("tavily");

  const runRes = await pool.query<{ id: string }>(
    `INSERT INTO backfill_runs (run_batch, practice_id, search_providers, status)
     VALUES ($1, $2, $3, 'running') RETURNING id`,
    [options.runBatch, practice.id, providersUsed]
  );
  const runId = runRes.rows[0].id;

  let totalCost = 0;
  let docsDiscovered = 0;
  let docsRetrieved = 0;
  let docsCached = 0;
  let docsRelevant = 0;
  let observationsExtracted = 0;
  let observationsValidated = 0;
  let uniqueImplementations = 0;
  let earliestEvidenceDate: string | null = null;

  try {
    // 1. Generate diverse semantic queries
    const { queries, costUsd: qCost } = await generateSemanticQueries(practice);
    totalCost += qCost;

    // 2. Search across active providers (Jan 2023+)
    const rawHits: SearchHit[] = [];
    for (const q of queries) {
      const [hn, exa, tav] = await Promise.all([
        searchHnAlgolia(q, 5),
        searchExa(q, 4),
        searchTavily(q, 4),
      ]);
      rawHits.push(...hn, ...exa, ...tav);
    }

    // Deduplicate external hits by canonical URL & skip noisy domains
    const skipDomains = new Set([
      "twitter.com",
      "x.com",
      "youtube.com",
      "youtu.be",
      "pdf",
      "arxiv.org",
    ]);
    const uniqueHitsMap = new Map<string, SearchHit>();
    for (const hit of rawHits) {
      if (!hit.url || skipDomains.has(hit.sourceDomain)) continue;
      const canon = normalizeCanonicalUrl(hit.url);
      if (!uniqueHitsMap.has(canon)) {
        uniqueHitsMap.set(canon, hit);
      }
    }
    const externalHits = [...uniqueHitsMap.values()].slice(0, maxExternal * 2);
    const localHits = await searchLocalPendingCorpus(queries, maxLocal);
    docsDiscovered = externalHits.length + localHits.length;

    // 3. Retrieve, cache, screen, extract, validate & attach
    const candidateDocs: Array<{
      documentId: string;
      url: string;
      title: string;
      contentText: string;
      publishedAt: Date | null;
      authorName: string | null;
      sourceName: string;
      collectionMode: "monitored" | "targeted_backfill";
    }> = [];

    // 3a. Local archive docs (already retrieved & cached in DB, collection_mode = 'monitored')
    for (const loc of localHits) {
      docsCached++;
      candidateDocs.push({
        documentId: loc.id,
        url: loc.url,
        title: loc.title,
        contentText: loc.contentText,
        publishedAt: loc.publishedAt,
        authorName: loc.authorName,
        sourceName: loc.sourceName,
        collectionMode: "monitored",
      });
    }

    // 3b. External hits (check DB cache first, otherwise fetch HTML once)
    let fetchedExternal = 0;
    for (const hit of externalHits) {
      if (fetchedExternal >= maxExternal) break;
      const canon = normalizeCanonicalUrl(hit.url);

      const cached = await pool.query<{
        id: string;
        title: string;
        content_text: string;
        published_at: Date | null;
        author_name: string | null;
        collection_mode: string;
      }>(
        `SELECT id, title, content_text, published_at, author_name, collection_mode
         FROM documents WHERE canonical_url = $1 LIMIT 1`,
        [canon]
      );

      if (cached.rows.length > 0) {
        docsCached++;
        const c = cached.rows[0];
        // Check if already linked to this practice
        const linked = await pool.query(
          `SELECT 1 FROM observations o
           JOIN practice_observations po ON po.observation_id = o.id
           WHERE o.document_id = $1 AND po.practice_id = $2 LIMIT 1`,
          [c.id, practice.id]
        );
        if (linked.rows.length === 0) {
          candidateDocs.push({
            documentId: c.id,
            url: canon,
            title: c.title,
            contentText: c.content_text,
            publishedAt: c.published_at,
            authorName: c.author_name,
            sourceName: hit.sourceDomain,
            collectionMode: c.collection_mode === "monitored" ? "monitored" : "targeted_backfill",
          });
        }
        continue;
      }

      // Use Exa full text directly when rich (>= 800 chars), avoiding redundant HTML fetches
      const hasRichProviderText = hit.provider === "exa" && hit.snippet.length >= 800;
      const page = hasRichProviderText ? null : await fetchAndExtractWebPage(hit.url, 7000);
      const contentText = page?.contentText || hit.snippet;
      const title = page?.title || hit.title;
      const publishedAt = page?.publishedAt || hit.publishedAt;

      if (!contentText || contentText.length < 220) continue;
      if (publishedAt && publishedAt < new Date("2023-01-01T00:00:00Z")) continue;

      const fingerprint = computeContentHash(title, contentText);
      const dupFp = await pool.query<{ id: string }>(
        `SELECT id FROM documents WHERE content_fingerprint = $1 LIMIT 1`,
        [fingerprint]
      );
      if (dupFp.rows.length > 0) {
        docsCached++;
        continue;
      }

      const ins = await pool.query<{ id: string }>(
        `INSERT INTO documents (
          source_id, external_id, original_url, canonical_url, title,
          author_name, source_type, published_at, content_fingerprint,
          content_text, content_compressed, metadata,
          collection_mode, backfill_practice_id
        ) VALUES ($1,$2,$3,$4,$5,$6,'article',$7,$8,$9,$10,$11,'targeted_backfill',$12)
        ON CONFLICT (source_id, external_id) DO NOTHING
        RETURNING id`,
        [
          targetedSourceId,
          `bf:${fingerprint.slice(0, 32)}`,
          hit.url,
          canon,
          title.slice(0, 300),
          page?.authorName || hit.author || null,
          publishedAt ? publishedAt.toISOString() : null,
          fingerprint,
          contentText,
          compressText(contentText),
          JSON.stringify({
            provider: hit.provider,
            domain: hit.sourceDomain,
            outboundLinks: page?.outboundLinks ?? [],
            feedLinks: page?.feedLinks ?? [],
          }),
          practice.id,
        ]
      );

      if (ins.rows.length > 0) {
        docsRetrieved++;
        fetchedExternal++;
        candidateDocs.push({
          documentId: ins.rows[0].id,
          url: canon,
          title,
          contentText,
          publishedAt,
          authorName: page?.authorName || hit.author || null,
          sourceName: hit.sourceDomain,
          collectionMode: "targeted_backfill",
        });
      }
    }

    // 4. Low-cost relevance screening -> targeted extraction -> validation -> attach
    const existingUrlsRes = await pool.query<{ source_url: string }>(
      `SELECT o.source_url FROM observations o
       JOIN practice_observations po ON po.observation_id = o.id
       WHERE po.practice_id = $1`,
      [practice.id]
    );
    const seenPracticeUrls = new Set(
      existingUrlsRes.rows.map((r) => normalizeCanonicalUrl(r.source_url))
    );

    for (const doc of candidateDocs) {
      if (seenPracticeUrls.has(normalizeCanonicalUrl(doc.url))) continue;

      let screenRelevant = false;
      try {
        const { result: screen, costUsd: sCost } = await screenDocumentRelevance({
          title: doc.title,
          contentSnippet: doc.contentText,
          targetPracticeName: practice.name,
          targetPracticeDescription: practice.shortDescription,
        });
        totalCost += sCost;
        screenRelevant = screen.relevant;
      } catch {
        continue;
      }

      if (!screenRelevant) continue;
      docsRelevant++;

      // Extract a grounded observation specifically for this canonical practice
      let ext: z.infer<typeof BackfillExtractionSchema>;
      try {
        const extRes = await callStructuredLlm({
          tier: "fast",
          operation: "extraction",
          schema: BackfillExtractionSchema,
          systemPrompt:
            "You are a forensic research analyst for Builder Trends. Extract one concrete observation ONLY if the document provides genuine evidence of the target practice. Never invent outcomes, organisations, job titles, or adoption levels. Use UK English, sentence case, and zero em dashes. Return strict JSON.",
          userPrompt: `Target canonical practice: "${practice.name}" (${practice.shortDescription})
Document title: ${doc.title}
URL: ${doc.url}
Author: ${doc.authorName ?? "Unknown"}
Published: ${doc.publishedAt ? doc.publishedAt.toISOString().slice(0, 10) : "Unknown"}

Content:
${doc.contentText.slice(0, 4200)}

Extract JSON:
- matchesPractice: true ONLY if this document genuinely evidences the target practice.
- exampleHeadline: crisp, specific 6-12 word headline of what they actually did (no em dashes).
- whatTheyDid: 1-2 plain-English sentences describing the concrete implementation or workflow.
- implementingPractitioner / implementingOrganisation: who actually performed the work (null if unknown; do NOT confuse an article author with a company they are writing about).
- sourceAuthor: author of the article/post (if known).
- evidenceType: one of practitioner_account, company_blog, demonstration, public_repo, workflow_template, podcast_interview, community_discussion, case_study.
- adoptionStage: one of demonstrated, experimented_with, implemented, regularly_used, adopted_by_team (a template or tutorial is 'demonstrated').
- reportedOutcome: ONLY a concrete, measured result explicitly reported in the text, else null.
- supportingExcerpt: verbatim 1-2 sentence quote from the document.
- tools: array of concrete tools explicitly named.
- confidence: number 0 to 1.`,
        });
        totalCost += extRes.costUsd;
        ext = extRes.data;
      } catch {
        continue;
      }

      if (!ext.matchesPractice || !ext.whatTheyDid || ext.confidence < 0.65) {
        continue;
      }
      observationsExtracted++;

      // Deterministic evidence validation (strips theoretical outcomes, caps templates, classifies 7 origins)
      const validated = validateAndCleanEvidence({
        documentTitle: doc.title,
        sourceAuthor: ext.sourceAuthor || doc.authorName,
        sourceName: doc.sourceName,
        sourceFamily: doc.collectionMode === "targeted_backfill" ? "targeted_web" : "rss",
        sourceUrl: doc.url,
        documentText: doc.contentText,
        practitionerName: ext.implementingPractitioner,
        organisationName: ext.implementingOrganisation,
        evidenceType: ext.evidenceType,
        adoptionStage: ext.adoptionStage,
        reportedOutcome: ext.reportedOutcome,
        supportingExcerpt: ext.supportingExcerpt || doc.contentText.slice(0, 260),
      });

      const obsIns = await pool.query<{ id: string }>(
        `INSERT INTO observations (
          document_id, candidate_name, description, example_headline, what_they_did,
          practitioner_name, organisation_name,
          source_author, source_publisher,
          implementing_practitioner, implementing_organisation,
          evidence_type, evidence_origin, commercial_affiliation,
          adoption_stage, is_vendor_content, validation_flags,
          supporting_excerpt, source_url, published_at,
          tools, reported_outcome, extraction_confidence,
          review_status, collection_mode
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'approved',$24
        )
        RETURNING id`,
        [
          doc.documentId,
          practice.name,
          ext.whatTheyDid,
          ext.exampleHeadline,
          ext.whatTheyDid,
          validated.implementingPractitioner,
          validated.implementingOrganisation,
          validated.sourceAuthor || ext.sourceAuthor,
          validated.sourcePublisher,
          validated.implementingPractitioner,
          validated.implementingOrganisation,
          ext.evidenceType,
          validated.evidenceOrigin,
          validated.commercialAffiliation,
          validated.adoptionMaturity,
          validated.isVendorContent,
          validated.validationFlags,
          ext.supportingExcerpt || doc.contentText.slice(0, 260),
          doc.url,
          doc.publishedAt ? doc.publishedAt.toISOString() : null,
          ext.tools,
          validated.reportedOutcome,
          ext.confidence,
          doc.collectionMode,
        ]
      );

      if (obsIns.rows.length > 0) {
        const obsId = obsIns.rows[0].id;
        await pool.query(
          `INSERT INTO practice_observations (practice_id, observation_id, match_method, match_confidence)
           VALUES ($1, $2, 'targeted_backfill', $3)
           ON CONFLICT DO NOTHING`,
          [practice.id, obsId, ext.confidence]
        );
        seenPracticeUrls.add(normalizeCanonicalUrl(doc.url));
        observationsValidated++;
        uniqueImplementations++;

        if (doc.publishedAt) {
          const isoDate = doc.publishedAt.toISOString().slice(0, 10);
          if (!earliestEvidenceDate || isoDate < earliestEvidenceDate) {
            earliestEvidenceDate = isoDate;
          }
        }
      }
    }

    // Refresh practice-level observation_count, independent_source_count, first/last observed dates
    await pool.query(
      `UPDATE practices p
       SET observation_count = sub.obs_cnt,
           independent_source_count = sub.src_cnt,
           first_observed_at = LEAST(COALESCE(p.first_observed_at, sub.min_pub), COALESCE(sub.min_pub, p.first_observed_at)),
           last_observed_at = GREATEST(COALESCE(p.last_observed_at, sub.max_pub), COALESCE(sub.max_pub, p.last_observed_at)),
           updated_at = NOW()
       FROM (
         SELECT po.practice_id,
                COUNT(DISTINCT o.id) AS obs_cnt,
                COUNT(DISTINCT COALESCE(o.source_publisher, d.source_id::text)) AS src_cnt,
                MIN(o.published_at) AS min_pub,
                MAX(o.published_at) AS max_pub
         FROM practice_observations po
         JOIN observations o ON o.id = po.observation_id
         JOIN documents d ON d.id = o.document_id
         WHERE po.practice_id = $1
           AND o.duplicate_group_id IS NULL
           AND o.review_status <> 'rejected'
         GROUP BY po.practice_id
       ) sub
       WHERE p.id = sub.practice_id`,
      [practice.id]
    );

    await pool.query(
      `UPDATE backfill_runs
       SET queries_generated = $1,
           docs_discovered = $2,
           docs_retrieved = $3,
           docs_cached = $4,
           docs_relevant = $5,
           observations_extracted = $6,
           observations_validated = $7,
           unique_implementations = $8,
           earliest_evidence_date = $9,
           cost_usd = $10,
           status = 'completed',
           completed_at = NOW()
       WHERE id = $11`,
      [
        queries,
        docsDiscovered,
        docsRetrieved,
        docsCached,
        docsRelevant,
        observationsExtracted,
        observationsValidated,
        uniqueImplementations,
        earliestEvidenceDate,
        totalCost,
        runId,
      ]
    );

    return {
      practiceId: practice.id,
      practiceSlug: practice.slug,
      practiceName: practice.name,
      disciplines: practice.disciplines,
      queriesGenerated: queries,
      providersUsed,
      docsDiscovered,
      docsRetrieved,
      docsCached,
      docsRelevant,
      observationsExtracted,
      observationsValidated,
      uniqueImplementations,
      earliestEvidenceDate,
      costUsd: Math.round(totalCost * 100000) / 100000,
    };
  } catch (err) {
    await pool.query(
      `UPDATE backfill_runs SET status = 'failed', notes = $1, completed_at = NOW() WHERE id = $2`,
      [err instanceof Error ? err.message : String(err), runId]
    );
    throw err;
  }
}
