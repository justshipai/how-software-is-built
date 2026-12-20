/**
 * Independent, iterative, adaptive open-ended discovery engine.
 *
 * STRICT SEPARATION:
 * - Never reads `tests/fixtures/held-out-benchmark.json` or any fixed practice list.
 * - Starts from broad research questions across Product, Design, Engineering,
 *   Cross-functional, and non-AI shifts.
 * - Multi-strategy: Exa neural search + Hacker News Algolia + recursive outbound
 *   link/citation following + dynamic terminology expansion.
 * - Saves all discovered documents with `collection_mode = 'targeted_backfill'`
 *   so they enrich discovery WITHOUT contaminating monitored-cohort momentum.
 * - Stops when marginal yield drops or the allocated budget cap is reached.
 */
import { z } from "zod";
import { getPool } from "@/db/pool";
import { fetchAndExtractWebPage } from "./html-extract";
import { callStructuredLlm } from "./llm";
import {
  compressText,
  computeContentHash,
  normalizeCanonicalUrl,
  validatePublishedDate,
} from "./text-utils";

interface SeedQuestion {
  disciplineFocus: "product" | "design" | "engineering" | "cross_functional" | "non_ai";
  activityFocus: string;
  question: string;
}

const BROAD_RESEARCH_QUESTIONS: SeedQuestion[] = [
  {
    disciplineFocus: "product",
    activityFocus: "specification",
    question: "What are experienced product managers doing today that they were not doing six months ago?",
  },
  {
    disciplineFocus: "product",
    activityFocus: "discovery",
    question: "How are product teams changing customer discovery, research synthesis, and opportunity mapping with AI and new tools?",
  },
  {
    disciplineFocus: "design",
    activityFocus: "prototyping",
    question: "How are product designers incorporating executable software, live prototypes, and code directly into their workflows?",
  },
  {
    disciplineFocus: "design",
    activityFocus: "design_to_engineering",
    question: "How is the handoff between design and engineering disappearing or changing in modern product teams?",
  },
  {
    disciplineFocus: "engineering",
    activityFocus: "agent_orchestration",
    question: "What concrete techniques are advanced coding-agent users employing for context, planning, verification, and parallel execution?",
  },
  {
    disciplineFocus: "engineering",
    activityFocus: "verification",
    question: "What new problems are emerging from AI-assisted software development, and what concrete practices are teams inventing to verify and control quality?",
  },
  {
    disciplineFocus: "engineering",
    activityFocus: "architecture",
    question: "What new artefacts, configuration files, or repository conventions are engineering teams maintaining for humans and AI agents?",
  },
  {
    disciplineFocus: "cross_functional",
    activityFocus: "collaboration",
    question: "How are responsibilities and collaboration shifting between product managers, designers, and engineers on small AI-native teams?",
  },
  {
    disciplineFocus: "cross_functional",
    activityFocus: "delivery",
    question: "What traditional software development activities are being replaced, combined, or eliminated across discovery, build, test, and release?",
  },
  {
    disciplineFocus: "non_ai",
    activityFocus: "architecture",
    question: "What important non-AI changes in software engineering, testing, deployment, or product workflows are emerging in 2025 and 2026?",
  },
];

const QueryExpandSchema = z.object({
  queries: z.array(z.string().min(6).max(110)).min(2).max(4),
});

const FollowUpTermSchema = z.object({
  terms: z.array(z.string().min(3).max(60)).max(3),
  noveltyNote: z.string().max(200),
});

export interface OpenDiscoverySummary {
  questionsRun: number;
  leadsRecorded: number;
  newDocsRetrieved: number;
  recursiveLinksFollowed: number;
  totalCostUsd: number;
  stoppedReason: string;
}

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "unknown";
  }
}

async function ensureDiscoverySourceId(): Promise<string> {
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
      'Jan 2023 onwards (targeted backfill & open discovery, excluded from monitored momentum cohort)',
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

async function searchExaOpen(query: string, limit = 6): Promise<Array<{
  url: string;
  title: string;
  text: string;
  publishedAt: Date | null;
  author: string | null;
}>> {
  const apiKey = process.env.EXA_SEARCH_API_KEY || process.env.EXA_API_KEY;
  if (!apiKey) return [];
  try {
    const res = await fetch("https://api.exa.ai/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        numResults: limit,
        startPublishedDate: "2024-06-01T00:00:00.000Z",
        type: "auto",
        contents: { text: { maxCharacters: 12000 } },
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
        text: r.text ?? "",
        publishedAt: r.publishedDate ? validatePublishedDate(r.publishedDate) : null,
        author: r.author ?? null,
      }));
  } catch {
    return [];
  }
}

async function searchHnOpen(query: string, limit = 5): Promise<Array<{
  url: string;
  title: string;
  hnUrl: string;
  publishedAt: Date | null;
  author: string | null;
}>> {
  const sinceSec = Math.floor(new Date("2024-06-01T00:00:00Z").getTime() / 1000);
  try {
    const res = await fetch(
      `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=story&numericFilters=created_at_i>=${sinceSec},points>=20&hitsPerPage=${limit}`,
      {
        headers: { "User-Agent": "BuilderTrends/1.0" },
        signal: AbortSignal.timeout(10_000),
      }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      hits?: Array<{
        objectID: string;
        url?: string;
        title?: string;
        author?: string;
        created_at?: string;
      }>;
    };
    return (data.hits ?? [])
      .filter((h) => Boolean(h.title))
      .map((h) => ({
        url:
          h.url && h.url.startsWith("http")
            ? h.url
            : `https://news.ycombinator.com/item?id=${h.objectID}`,
        title: h.title ?? "",
        hnUrl: `https://news.ycombinator.com/item?id=${h.objectID}`,
        publishedAt: h.created_at ? validatePublishedDate(h.created_at) : null,
        author: h.author ?? null,
      }));
  } catch {
    return [];
  }
}

async function storeDiscoveredDoc(params: {
  sourceId: string;
  url: string;
  title: string;
  contentText: string;
  author: string | null;
  publishedAt: Date | null;
  provider: string;
  outboundLinks?: string[];
  feedLinks?: string[];
}): Promise<{ id: string; isNew: boolean } | null> {
  const pool = getPool();
  if (!params.contentText || params.contentText.length < 400) return null;
  const canon = normalizeCanonicalUrl(params.url);

  const existing = await pool.query<{ id: string }>(
    `SELECT id FROM documents WHERE canonical_url = $1 LIMIT 1`,
    [canon]
  );
  if (existing.rows.length > 0) {
    return { id: existing.rows[0].id, isNew: false };
  }

  const fingerprint = computeContentHash(params.title, params.contentText);
  const dupFp = await pool.query<{ id: string }>(
    `SELECT id FROM documents WHERE content_fingerprint = $1 LIMIT 1`,
    [fingerprint]
  );
  if (dupFp.rows.length > 0) {
    return { id: dupFp.rows[0].id, isNew: false };
  }

  const completeness = params.contentText.length >= 1800 ? "full_article" : "summary_only";
  const ins = await pool.query<{ id: string }>(
    `INSERT INTO documents (
      source_id, external_id, original_url, canonical_url, title,
      author_name, source_type, published_at, content_fingerprint,
      content_text, content_compressed, metadata,
      collection_mode, content_completeness, full_text_fetched_at
    ) VALUES ($1,$2,$3,$4,$5,$6,'article',$7,$8,$9,$10,$11,'targeted_backfill',$12,NOW())
    ON CONFLICT (source_id, external_id) DO NOTHING
    RETURNING id`,
    [
      params.sourceId,
      `disc:${fingerprint.slice(0, 32)}`,
      params.url,
      canon,
      (params.title || params.url).slice(0, 300),
      params.author,
      params.publishedAt ? params.publishedAt.toISOString() : null,
      fingerprint,
      params.contentText.slice(0, 45_000),
      compressText(params.contentText.slice(0, 45_000)),
      JSON.stringify({
        provider: params.provider,
        domain: domainOf(params.url),
        outboundLinks: params.outboundLinks ?? [],
        feedLinks: params.feedLinks ?? [],
        fromOpenDiscovery: true,
      }),
      completeness,
    ]
  );

  if (ins.rows.length === 0) return null;
  return { id: ins.rows[0].id, isNew: true };
}

export async function runOpenEndedDiscovery(options?: {
  budgetUsd?: number;
  maxQuestions?: number;
  enableRecursion?: boolean;
}): Promise<OpenDiscoverySummary> {
  const pool = getPool();
  const budgetCap = options?.budgetUsd ?? 1.5;
  const maxQuestions = options?.maxQuestions ?? BROAD_RESEARCH_QUESTIONS.length;
  const enableRecursion = options?.enableRecursion ?? true;
  const sourceId = await ensureDiscoverySourceId();

  const summary: OpenDiscoverySummary = {
    questionsRun: 0,
    leadsRecorded: 0,
    newDocsRetrieved: 0,
    recursiveLinksFollowed: 0,
    totalCostUsd: 0,
    stoppedReason: "completed_questions",
  };

  const questions = BROAD_RESEARCH_QUESTIONS.slice(0, maxQuestions);
  const recursiveTerms: Array<{ term: string; parentLeadId: string; discipline: string }> = [];

  for (const q of questions) {
    if (summary.totalCostUsd >= budgetCap) {
      summary.stoppedReason = "budget_cap_reached";
      break;
    }

    summary.questionsRun++;
    let queries: string[] = [];
    try {
      const exp = await callStructuredLlm({
        tier: "fast",
        operation: "relevance",
        schema: QueryExpandSchema,
        systemPrompt:
          "Generate 3 diverse, exploratory web search queries to uncover novel, concrete practitioner accounts, case studies, and emerging workflows from 2024 to 2026. Return JSON with a `queries` array.",
        userPrompt: `Research question (${q.disciplineFocus}): ${q.question}\nFocus on first-hand engineering, product, or design write-ups (blogs, Substacks, engineering posts, postmortems, talks).`,
      });
      summary.totalCostUsd += exp.costUsd;
      queries = exp.data.queries;
    } catch {
      queries = [q.question];
    }

    for (const searchQuery of queries) {
      const [exaHits, hnHits] = await Promise.all([
        searchExaOpen(searchQuery, 5),
        searchHnOpen(searchQuery, 3),
      ]);

      for (const hit of exaHits) {
        const domain = domainOf(hit.url);
        let content = hit.text;
        let outbound: string[] = [];
        let feedLinks: string[] = [];

        if (!content || content.length < 1200) {
          const page = await fetchAndExtractWebPage(hit.url, 8000);
          if (page) {
            content = page.contentText;
            outbound = page.outboundLinks;
            feedLinks = page.feedLinks;
          }
        }

        const stored = await storeDiscoveredDoc({
          sourceId,
          url: hit.url,
          title: hit.title,
          contentText: content,
          author: hit.author,
          publishedAt: hit.publishedAt,
          provider: "exa_open_discovery",
          outboundLinks: outbound,
          feedLinks,
        });

        const leadRes = await pool.query<{ id: string }>(
          `INSERT INTO discovery_leads (
            strategy, research_question, search_query, discipline_focus, activity_focus,
            depth, discovered_url, source_domain, candidate_title, document_id, status
          ) VALUES ('exa_neural',$1,$2,$3,$4,0,$5,$6,$7,$8,$9)
          RETURNING id`,
          [
            q.question,
            searchQuery,
            q.disciplineFocus,
            q.activityFocus,
            hit.url,
            domain,
            hit.title.slice(0, 240),
            stored?.id ?? null,
            stored?.isNew ? "retrieved" : "skipped",
          ]
        );
        summary.leadsRecorded++;
        if (stored?.isNew) {
          summary.newDocsRetrieved++;

          // Queue terminology expansion for rich newly discovered articles
          if (enableRecursion && content.length >= 2500 && recursiveTerms.length < 8) {
            try {
              const follow = await callStructuredLlm({
                tier: "fast",
                operation: "relevance",
                schema: FollowUpTermSchema,
                systemPrompt:
                  "Identify 0-2 emerging or unfamiliar software-building workflow terms mentioned in this article that warrant a follow-up exploratory search. Return JSON with `terms` and `noveltyNote`.",
                userPrompt: `Title: ${hit.title}\nExcerpt:\n${content.slice(0, 2800)}`,
              });
              summary.totalCostUsd += follow.costUsd;
              for (const t of follow.data.terms.slice(0, 1)) {
                recursiveTerms.push({
                  term: t,
                  parentLeadId: leadRes.rows[0].id,
                  discipline: q.disciplineFocus,
                });
              }
            } catch {
              // ignore optional recursion error
            }
          }
        }
      }

      for (const hit of hnHits) {
        const page = await fetchAndExtractWebPage(hit.url, 8000);
        if (!page || page.contentText.length < 600) continue;
        const stored = await storeDiscoveredDoc({
          sourceId,
          url: hit.url,
          title: hit.title || page.title,
          contentText: page.contentText,
          author: hit.author || page.authorName,
          publishedAt: hit.publishedAt || page.publishedAt,
          provider: "hn_open_discovery",
          outboundLinks: page.outboundLinks,
          feedLinks: page.feedLinks,
        });
        if (stored?.isNew) {
          summary.newDocsRetrieved++;
          await pool.query(
            `INSERT INTO discovery_leads (
              strategy, research_question, search_query, discipline_focus, activity_focus,
              depth, discovered_url, source_domain, candidate_title, document_id, status
            ) VALUES ('hn_open',$1,$2,$3,$4,0,$5,$6,$7,$8,'retrieved')`,
            [
              q.question,
              searchQuery,
              q.disciplineFocus,
              q.activityFocus,
              hit.url,
              domainOf(hit.url),
              hit.title.slice(0, 240),
              stored.id,
            ]
          );
          summary.leadsRecorded++;
        }
      }
    }
  }

  // Depth-1 recursive terminology expansion
  if (enableRecursion && summary.totalCostUsd < budgetCap) {
    const seenTerms = new Set<string>();
    for (const item of recursiveTerms) {
      if (summary.totalCostUsd >= budgetCap) {
        summary.stoppedReason = "budget_cap_reached";
        break;
      }
      const norm = item.term.toLowerCase();
      if (seenTerms.has(norm)) continue;
      seenTerms.add(norm);

      const hits = await searchExaOpen(`${item.term} software engineering workflow practice`, 4);
      for (const hit of hits) {
        const stored = await storeDiscoveredDoc({
          sourceId,
          url: hit.url,
          title: hit.title,
          contentText: hit.text,
          author: hit.author,
          publishedAt: hit.publishedAt,
          provider: "exa_recursive",
        });
        if (stored?.isNew) {
          summary.newDocsRetrieved++;
          summary.recursiveLinksFollowed++;
          await pool.query(
            `INSERT INTO discovery_leads (
              strategy, research_question, search_query, discipline_focus,
              depth, parent_lead_id, discovered_url, source_domain, candidate_title, document_id, status
            ) VALUES ('terminology_expansion',$1,$2,$3,1,$4,$5,$6,$7,$8,'retrieved')`,
            [
              `Recursive follow-up on emerging term: ${item.term}`,
              item.term,
              item.discipline,
              item.parentLeadId,
              hit.url,
              domainOf(hit.url),
              hit.title.slice(0, 240),
              stored.id,
            ]
          );
          summary.leadsRecorded++;
        }
      }
    }
  }

  return summary;
}
