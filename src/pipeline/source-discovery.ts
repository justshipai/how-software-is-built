/**
 * Continuous source discovery engine.
 * Mines existing and backfilled documents for promising external domains
 * (author websites, linked engineering/product/design blogs, newsletters),
 * probes them for RSS/Atom feeds, evaluates relevance, originality, evidence
 * quality, and historical coverage, and records candidates in `discovered_sources`.
 */
import { getPool } from "@/db/pool";
import { parseHtmlPage } from "./html-extract";
import { parseFeedXml } from "./sources/rss";

const IGNORED_DOMAINS = new Set([
  "github.com",
  "gist.github.com",
  "news.ycombinator.com",
  "twitter.com",
  "x.com",
  "linkedin.com",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "medium.com",
  "dev.to",
  "n8n.io",
  "wikipedia.org",
  "en.wikipedia.org",
  "docs.google.com",
  "drive.google.com",
  "npmjs.com",
  "pypi.org",
  "apple.com",
  "apps.apple.com",
  "play.google.com",
  "spotify.com",
  "open.spotify.com",
  "amazon.com",
  "amzn.to",
  "bit.ly",
  "t.co",
  "tinyurl.com",
  "substack.com",
  "cdn.substack.com",
  "substackcdn.com",
  "camo.githubusercontent.com",
  "raw.githubusercontent.com",
  "discord.gg",
  "discord.com",
  "marketplace.visualstudio.com",
  "slack.com",
  "zoom.us",
  "calendly.com",
  "forms.gle",
  "localhost",
  "example.com",
]);

export interface DiscoveredSourceScore {
  relevanceScore: number;
  originalityScore: number;
  evidenceQualityScore: number;
  compositeScore: number;
  recommendedStatus: "approved" | "pending" | "rejected";
}

/**
 * Pure, testable scoring heuristic for evaluating a newly discovered source candidate
 * before adding it to the monitoring registry.
 */
export function evaluateDiscoveredSourceCandidate(params: {
  hasFeed: boolean;
  feedItemCount: number;
  monthsOfHistory: number;
  mentionCount: number;
  fromValidatedObservation: boolean;
  isIndependentDomain: boolean;
}): DiscoveredSourceScore {
  const relevanceScore = Math.min(
    1,
    Math.round(
      ((params.fromValidatedObservation ? 0.55 : 0.3) +
        Math.min(0.45, params.mentionCount * 0.15)) *
        1000
    ) / 1000
  );

  const originalityScore = params.isIndependentDomain ? 0.85 : 0.45;

  const historyBonus =
    params.monthsOfHistory >= 12
      ? 0.35
      : params.monthsOfHistory >= 3
        ? 0.2
        : 0.05;
  const evidenceQualityScore = Math.min(
    1,
    Math.round(
      ((params.hasFeed ? 0.45 : 0.1) +
        Math.min(0.2, params.feedItemCount * 0.02) +
        historyBonus) *
        1000
    ) / 1000
  );

  const compositeScore =
    Math.round(
      (relevanceScore * 0.4 +
        originalityScore * 0.25 +
        evidenceQualityScore * 0.35) *
        1000
    ) / 1000;

  let recommendedStatus: "approved" | "pending" | "rejected" = "pending";
  if (params.hasFeed && compositeScore >= 0.65 && params.feedItemCount >= 3) {
    recommendedStatus = "approved";
  } else if (!params.hasFeed && params.mentionCount < 2) {
    recommendedStatus = "rejected";
  }

  return {
    relevanceScore,
    originalityScore,
    evidenceQualityScore,
    compositeScore,
    recommendedStatus,
  };
}

function extractDomain(url: string): string | null {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "").toLowerCase();
    if (!host || !host.includes(".") || IGNORED_DOMAINS.has(host)) return null;
    if (host.endsWith(".png") || host.endsWith(".jpg") || host.endsWith(".svg")) return null;
    return host;
  } catch {
    return null;
  }
}

async function probeDomainForFeed(domain: string): Promise<{
  siteUrl: string;
  name: string;
  feedUrl: string | null;
  accessMethod: string;
  itemCount: number;
  monthsOfHistory: number;
  historicalCoverage: string | null;
}> {
  const siteUrl = `https://${domain}`;
  let name = domain;
  const candidateFeeds: string[] = [];

  try {
    const res = await fetch(siteUrl, {
      headers: { "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)" },
      redirect: "follow",
      signal: AbortSignal.timeout(7000),
    });
    if (res.ok) {
      const html = await res.text();
      const parsed = parseHtmlPage(html, res.url || siteUrl);
      if (parsed.title && parsed.title !== siteUrl) {
        name = parsed.title.split(/[|\-–—]/)[0].trim().slice(0, 80) || domain;
      }
      candidateFeeds.push(...parsed.feedLinks);
    }
  } catch {
    // ignore homepage fetch error, still test common feed paths
  }

  candidateFeeds.push(
    `https://${domain}/feed`,
    `https://${domain}/rss.xml`,
    `https://${domain}/feed.xml`,
    `https://${domain}/atom.xml`,
    `https://${domain}/index.xml`,
    `https://${domain}/blog/rss.xml`
  );

  for (const feedUrl of [...new Set(candidateFeeds)].slice(0, 6)) {
    try {
      const fr = await fetch(feedUrl, {
        headers: {
          "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)",
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!fr.ok) continue;
      const xml = await fr.text();
      if (!/<(rss|feed)[\s>]/i.test(xml)) continue;
      const docs = parseFeedXml(xml, domain);
      if (docs.length === 0) continue;

      const dates = docs
        .map((d) => d.publishedAt)
        .filter((d): d is Date => Boolean(d))
        .sort((a, b) => a.getTime() - b.getTime());

      const monthsOfHistory =
        dates.length >= 2
          ? Math.max(
              1,
              Math.round(
                (dates[dates.length - 1].getTime() - dates[0].getTime()) /
                  (30 * 86400_000)
              )
            )
          : 1;

      const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
      return {
        siteUrl,
        name,
        feedUrl,
        accessMethod: isAtom ? "atom" : "rss",
        itemCount: docs.length,
        monthsOfHistory,
        historicalCoverage:
          dates.length > 0
            ? `${docs.length} items (${dates[0].toISOString().slice(0, 10)} to ${dates[dates.length - 1].toISOString().slice(0, 10)})`
            : `${docs.length} items`,
      };
    } catch {
      // try next feed candidate
    }
  }

  return {
    siteUrl,
    name,
    feedUrl: null,
    accessMethod: "html_archive",
    itemCount: 0,
    monthsOfHistory: 0,
    historicalCoverage: null,
  };
}

/**
 * Discovers candidate new sources from existing documents, outbound links, and backfilled
 * articles, probes top candidates for RSS/Atom feeds, scores them, and saves to `discovered_sources`.
 */
export async function runContinuousSourceDiscovery(options?: {
  maxCandidatesToProbe?: number;
}): Promise<{
  domainsScanned: number;
  candidatesProbed: number;
  approvedCount: number;
  pendingCount: number;
}> {
  const pool = getPool();
  const maxProbe = options?.maxCandidatesToProbe ?? 25;

  // Already-monitored domains
  const existingSourcesRes = await pool.query<{ base_url: string }>(
    `SELECT base_url FROM sources`
  );
  const knownDomains = new Set<string>();
  for (const s of existingSourcesRes.rows) {
    const d = extractDomain(s.base_url);
    if (d) knownDomains.add(d);
  }

  // Mine domains from document URLs and metadata.outboundLinks
  const docsRes = await pool.query<{
    id: string;
    canonical_url: string;
    metadata: Record<string, unknown> | null;
    has_obs: boolean;
  }>(
    `SELECT d.id, d.canonical_url, d.metadata,
            EXISTS (SELECT 1 FROM observations o WHERE o.document_id = d.id AND o.review_status <> 'rejected') AS has_obs
     FROM documents d
     ORDER BY d.ingested_at DESC
     LIMIT 600`
  );

  const candidateMap = new Map<
    string,
    {
      domain: string;
      mentionCount: number;
      fromValidatedObs: boolean;
      sampleDocId: string;
      discoveryMethod: "backfill_result" | "outbound_link";
    }
  >();

  for (const doc of docsRes.rows) {
    const docDomain = extractDomain(doc.canonical_url);
    if (docDomain && !knownDomains.has(docDomain)) {
      const cur = candidateMap.get(docDomain);
      if (cur) {
        cur.mentionCount++;
        if (doc.has_obs) cur.fromValidatedObs = true;
      } else {
        candidateMap.set(docDomain, {
          domain: docDomain,
          mentionCount: 1,
          fromValidatedObs: doc.has_obs,
          sampleDocId: doc.id,
          discoveryMethod: "backfill_result",
        });
      }
    }

    const outbound = Array.isArray(doc.metadata?.outboundLinks)
      ? (doc.metadata!.outboundLinks as string[])
      : [];
    for (const link of outbound) {
      const d = extractDomain(link);
      if (!d || knownDomains.has(d)) continue;
      const cur = candidateMap.get(d);
      if (cur) {
        cur.mentionCount++;
        if (doc.has_obs) cur.fromValidatedObs = true;
      } else {
        candidateMap.set(d, {
          domain: d,
          mentionCount: 1,
          fromValidatedObs: doc.has_obs,
          sampleDocId: doc.id,
          discoveryMethod: "outbound_link",
        });
      }
    }
  }

  // Rank candidates by validated observation backing + mention frequency
  const ranked = [...candidateMap.values()]
    .sort(
      (a, b) =>
        Number(b.fromValidatedObs) - Number(a.fromValidatedObs) ||
        b.mentionCount - a.mentionCount
    )
    .slice(0, maxProbe);

  let approvedCount = 0;
  let pendingCount = 0;

  for (let i = 0; i < ranked.length; i += 6) {
    const batch = ranked.slice(i, i + 6);
    const probed = await Promise.all(
      batch.map(async (c) => ({
        candidate: c,
        probe: await probeDomainForFeed(c.domain),
      }))
    );

    for (const { candidate, probe } of probed) {
      const score = evaluateDiscoveredSourceCandidate({
        hasFeed: Boolean(probe.feedUrl),
        feedItemCount: probe.itemCount,
        monthsOfHistory: probe.monthsOfHistory,
        mentionCount: candidate.mentionCount,
        fromValidatedObservation: candidate.fromValidatedObs,
        isIndependentDomain: !candidate.domain.endsWith(".substack.com"),
      });

      if (score.recommendedStatus === "approved") approvedCount++;
      else if (score.recommendedStatus === "pending") pendingCount++;

      await pool.query(
        `INSERT INTO discovered_sources (
          domain, site_url, feed_url, name, discovery_method,
          discovered_from_document_id, access_method, historical_coverage,
          mention_count, relevance_score, originality_score,
          evidence_quality_score, composite_score, evaluation_status, evaluation_notes
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (domain) DO UPDATE SET
          feed_url = COALESCE(EXCLUDED.feed_url, discovered_sources.feed_url),
          mention_count = GREATEST(discovered_sources.mention_count, EXCLUDED.mention_count),
          relevance_score = EXCLUDED.relevance_score,
          originality_score = EXCLUDED.originality_score,
          evidence_quality_score = EXCLUDED.evidence_quality_score,
          composite_score = EXCLUDED.composite_score,
          evaluation_status = EXCLUDED.evaluation_status,
          historical_coverage = COALESCE(EXCLUDED.historical_coverage, discovered_sources.historical_coverage),
          updated_at = NOW()`,
        [
          candidate.domain,
          probe.siteUrl,
          probe.feedUrl,
          probe.name,
          candidate.discoveryMethod,
          candidate.sampleDocId,
          probe.accessMethod,
          probe.historicalCoverage,
          candidate.mentionCount,
          score.relevanceScore,
          score.originalityScore,
          score.evidenceQualityScore,
          score.compositeScore,
          score.recommendedStatus,
          probe.feedUrl
            ? `Verified ${probe.accessMethod} feed (${probe.historicalCoverage ?? "active"})`
            : "No standard RSS/Atom feed detected; requires HTML/sitemap adapter",
        ]
      );
    }
  }

  return {
    domainsScanned: candidateMap.size,
    candidatesProbed: ranked.length,
    approvedCount,
    pendingCount,
  };
}
