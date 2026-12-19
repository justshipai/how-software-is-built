/**
 * Live source discovery prober for Builder Trends.
 * Tests candidate RSS, Atom, Substack Archive, Podcast RSS, and Reddit feeds,
 * records real ingestion mechanism, historical coverage, category, and status
 * in PostgreSQL `sources`, and outputs a structured audit report.
 */
import { closePool, getPool } from "@/db/pool";
import { parseFeedXml } from "@/pipeline/sources/rss";

interface CandidateSource {
  slug: string;
  name: string;
  sourceFamily: "rss" | "substack" | "podcast" | "reddit";
  sourceCategory:
    | "product_blog"
    | "design_blog"
    | "engineering_blog"
    | "newsletter"
    | "podcast_transcript"
    | "community_forum";
  disciplines: Array<"product" | "design" | "engineering">;
  reliabilityTier: "high" | "standard" | "community";
  feedUrl: string;
  baseUrl: string;
  substackArchiveUrl?: string;
}

const CANDIDATE_SOURCES: CandidateSource[] = [
  // --- Product & Independent PM Practitioners ---
  {
    slug: "rss-john-cutler",
    name: "The Beautiful Mess (John Cutler)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product"],
    reliabilityTier: "high",
    feedUrl: "https://cutlefish.substack.com/feed",
    baseUrl: "https://cutlefish.substack.com",
    substackArchiveUrl: "https://cutlefish.substack.com/api/v1/archive?sort=new&limit=40",
  },
  {
    slug: "rss-product-compass",
    name: "The Product Compass (Pawel Huryn)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product"],
    reliabilityTier: "high",
    feedUrl: "https://www.productcompass.pm/feed",
    baseUrl: "https://www.productcompass.pm",
    substackArchiveUrl: "https://www.productcompass.pm/api/v1/archive?sort=new&limit=40",
  },
  {
    slug: "rss-one-useful-thing",
    name: "One Useful Thing (Ethan Mollick)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product", "design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://www.oneusefulthing.org/feed",
    baseUrl: "https://www.oneusefulthing.org",
    substackArchiveUrl: "https://www.oneusefulthing.org/api/v1/archive?sort=new&limit=40",
  },
  {
    slug: "rss-posthog-blog",
    name: "PostHog Blog",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://posthog.com/rss.xml",
    baseUrl: "https://posthog.com/blog",
  },
  {
    slug: "rss-first-round-review",
    name: "First Round Review",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product", "design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://review.firstround.com/feed.xml",
    baseUrl: "https://review.firstround.com",
  },
  {
    slug: "rss-reforge-blog",
    name: "Reforge Blog",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product"],
    reliabilityTier: "high",
    feedUrl: "https://www.reforge.com/blog/rss.xml",
    baseUrl: "https://www.reforge.com/blog",
  },
  {
    slug: "rss-product-coalition",
    name: "Product Coalition",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product", "design"],
    reliabilityTier: "standard",
    feedUrl: "https://productcoalition.com/feed",
    baseUrl: "https://productcoalition.com",
  },
  {
    slug: "rss-amplitude-blog",
    name: "Amplitude Blog",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product"],
    reliabilityTier: "standard",
    feedUrl: "https://amplitude.com/blog/rss.xml",
    baseUrl: "https://amplitude.com/blog",
  },
  {
    slug: "rss-linear-blog",
    name: "Linear Blog",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product", "design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://linear.app/rss.xml",
    baseUrl: "https://linear.app/now",
  },
  {
    slug: "rss-notion-blog",
    name: "Notion Blog",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product", "design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://www.notion.com/blog/rss.xml",
    baseUrl: "https://www.notion.com/blog",
  },
  {
    slug: "rss-how-i-ai",
    name: "How I AI (Claire Vo)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product", "design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://chatprd.substack.com/feed",
    baseUrl: "https://chatprd.substack.com",
    substackArchiveUrl: "https://chatprd.substack.com/api/v1/archive?sort=new&limit=30",
  },
  {
    slug: "rss-tal-raviv",
    name: "Tal Raviv (AI Product Management)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product"],
    reliabilityTier: "high",
    feedUrl: "https://talraviv.substack.com/feed",
    baseUrl: "https://talraviv.substack.com",
    substackArchiveUrl: "https://talraviv.substack.com/api/v1/archive?sort=new&limit=30",
  },
  {
    slug: "rss-untangling-product",
    name: "Product Strategy (Melissa Perri)",
    sourceFamily: "rss",
    sourceCategory: "product_blog",
    disciplines: ["product"],
    reliabilityTier: "high",
    feedUrl: "https://melissaperri.com/blog?format=rss",
    baseUrl: "https://melissaperri.com/blog",
  },

  // --- Design & Design Engineering ---
  {
    slug: "rss-josh-comeau",
    name: "Josh W. Comeau",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://www.joshwcomeau.com/rss.xml",
    baseUrl: "https://www.joshwcomeau.com",
  },
  {
    slug: "rss-ahmad-shadeed",
    name: "Ahmad Shadeed",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://ishadeed.com/feed.xml",
    baseUrl: "https://ishadeed.com",
  },
  {
    slug: "rss-codrops",
    name: "Codrops",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://tympanus.net/codrops/feed/",
    baseUrl: "https://tympanus.net/codrops",
  },
  {
    slug: "rss-ux-planet",
    name: "UX Planet",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design"],
    reliabilityTier: "standard",
    feedUrl: "https://uxplanet.org/feed",
    baseUrl: "https://uxplanet.org",
  },
  {
    slug: "rss-ux-booth",
    name: "UX Matters",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design"],
    reliabilityTier: "standard",
    feedUrl: "https://www.uxmatters.com/index.xml",
    baseUrl: "https://www.uxmatters.com",
  },
  {
    slug: "rss-web-dev",
    name: "web.dev",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://web.dev/static/blog/feed.xml",
    baseUrl: "https://web.dev/blog",
  },
  {
    slug: "rss-design-systems-surf",
    name: "Design Systems Collective",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "standard",
    feedUrl: "https://www.designsystemscollective.com/feed",
    baseUrl: "https://www.designsystemscollective.com",
  },
  {
    slug: "rss-dive-club",
    name: "Dive Club (Ridd)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["design"],
    reliabilityTier: "high",
    feedUrl: "https://www.dive.club/rss.xml",
    baseUrl: "https://www.dive.club",
  },
  {
    slug: "rss-emil-kowalski",
    name: "Emil Kowalski (Design Engineering)",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://emilkowal.ski/rss.xml",
    baseUrl: "https://emilkowal.ski",
  },
  {
    slug: "rss-adrian-roselli",
    name: "Adrian Roselli (Accessibility)",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "engineering"],
    reliabilityTier: "high",
    feedUrl: "https://adrianroselli.com/feed",
    baseUrl: "https://adrianroselli.com",
  },
  {
    slug: "rss-sarah-drasner",
    name: "UX Magazine",
    sourceFamily: "rss",
    sourceCategory: "design_blog",
    disciplines: ["design", "product"],
    reliabilityTier: "standard",
    feedUrl: "https://uxmag.com/feed",
    baseUrl: "https://uxmag.com",
  },
  {
    slug: "rss-ai-ux-design",
    name: "Proof of Concept (Peter Yang)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["product", "design"],
    reliabilityTier: "high",
    feedUrl: "https://creatoreconomy.so/feed",
    baseUrl: "https://creatoreconomy.so",
    substackArchiveUrl: "https://creatoreconomy.so/api/v1/archive?sort=new&limit=40",
  },

  // --- AI-Native Startups & Engineering Practitioners ---
  {
    slug: "rss-openai-blog",
    name: "OpenAI News & Engineering",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://openai.com/news/rss.xml",
    baseUrl: "https://openai.com/news",
  },
  {
    slug: "rss-cursor-blog",
    name: "Cursor Blog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://cursor.com/rss.xml",
    baseUrl: "https://cursor.com/blog",
  },
  {
    slug: "rss-hamel-husain",
    name: "Hamel Husain (AI Evals & Engineering)",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://hamel.dev/index.xml",
    baseUrl: "https://hamel.dev",
  },
  {
    slug: "rss-eugene-yan",
    name: "Eugene Yan (Applied AI Systems)",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://eugeneyan.com/rss/",
    baseUrl: "https://eugeneyan.com",
  },
  {
    slug: "rss-chip-huyen",
    name: "Chip Huyen",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://huyenchip.com/feed.xml",
    baseUrl: "https://huyenchip.com",
  },
  {
    slug: "rss-latent-space",
    name: "Latent Space (AI Engineering)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://www.latent.space/feed",
    baseUrl: "https://www.latent.space",
    substackArchiveUrl: "https://www.latent.space/api/v1/archive?sort=new&limit=40",
  },
  {
    slug: "rss-will-larson",
    name: "Irrational Exuberance (Will Larson)",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://lethain.com/feeds/",
    baseUrl: "https://lethain.com",
  },
  {
    slug: "rss-cloudflare-blog",
    name: "Cloudflare Blog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://blog.cloudflare.com/rss/",
    baseUrl: "https://blog.cloudflare.com",
  },
  {
    slug: "rss-netflix-techblog",
    name: "Netflix TechBlog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://netflixtechblog.com/feed",
    baseUrl: "https://netflixtechblog.com",
  },
  {
    slug: "rss-airbnb-tech",
    name: "Airbnb Tech Blog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "design", "product"],
    reliabilityTier: "high",
    feedUrl: "https://medium.com/feed/airbnb-engineering",
    baseUrl: "https://medium.com/airbnb-engineering",
  },
  {
    slug: "rss-shopify-engineering",
    name: "Shopify Engineering",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://shopify.engineering/blog.atom",
    baseUrl: "https://shopify.engineering",
  },
  {
    slug: "rss-sentry-blog",
    name: "Sentry Engineering Blog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://blog.sentry.io/feed.xml",
    baseUrl: "https://blog.sentry.io",
  },
  {
    slug: "rss-dropbox-tech",
    name: "Dropbox Tech",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://dropbox.tech/feed",
    baseUrl: "https://dropbox.tech",
  },
  {
    slug: "rss-sourcegraph-blog",
    name: "Sourcegraph Blog",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://sourcegraph.com/blog/rss.xml",
    baseUrl: "https://sourcegraph.com/blog",
  },
  {
    slug: "rss-mitchell-hashimoto",
    name: "Mitchell Hashimoto",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://mitchellh.com/feed.xml",
    baseUrl: "https://mitchellh.com",
  },
  {
    slug: "rss-thorsten-ball",
    name: "Register Spill (Thorsten Ball)",
    sourceFamily: "rss",
    sourceCategory: "newsletter",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://registerspill.thorstenball.com/feed",
    baseUrl: "https://registerspill.thorstenball.com",
    substackArchiveUrl: "https://registerspill.thorstenball.com/api/v1/archive?sort=new&limit=30",
  },
  {
    slug: "rss-armin-ronacher",
    name: "Armin Ronacher's Thoughts",
    sourceFamily: "rss",
    sourceCategory: "engineering_blog",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://lucumr.pocoo.org/feed.atom",
    baseUrl: "https://lucumr.pocoo.org",
  },

  // --- Podcasts & Transcripts ---
  {
    slug: "podcast-lennys-podcast",
    name: "Lenny's Podcast",
    sourceFamily: "podcast",
    sourceCategory: "podcast_transcript",
    disciplines: ["product", "design"],
    reliabilityTier: "high",
    feedUrl: "https://api.substack.com/feed/podcast/10845.rss",
    baseUrl: "https://www.lennyspodcast.com",
  },
  {
    slug: "podcast-practical-ai",
    name: "Practical AI Podcast (Changelog)",
    sourceFamily: "podcast",
    sourceCategory: "podcast_transcript",
    disciplines: ["engineering", "product"],
    reliabilityTier: "high",
    feedUrl: "https://changelog.com/practicalai/feed",
    baseUrl: "https://changelog.com/practicalai",
  },
  {
    slug: "podcast-changelog",
    name: "The Changelog Podcast",
    sourceFamily: "podcast",
    sourceCategory: "podcast_transcript",
    disciplines: ["engineering"],
    reliabilityTier: "high",
    feedUrl: "https://changelog.com/podcast/feed",
    baseUrl: "https://changelog.com/podcast",
  },
  {
    slug: "podcast-design-better",
    name: "Design Better Podcast",
    sourceFamily: "podcast",
    sourceCategory: "podcast_transcript",
    disciplines: ["design", "product"],
    reliabilityTier: "high",
    feedUrl: "https://feeds.megaphone.fm/designbetter",
    baseUrl: "https://designbetterpodcast.com",
  },

  // --- Independent Practitioner Communities (Reddit RSS) ---
  {
    slug: "reddit-productmanagement",
    name: "Reddit r/ProductManagement",
    sourceFamily: "reddit",
    sourceCategory: "community_forum",
    disciplines: ["product"],
    reliabilityTier: "community",
    feedUrl: "https://www.reddit.com/r/ProductManagement/top/.rss?t=year",
    baseUrl: "https://www.reddit.com/r/ProductManagement",
  },
  {
    slug: "reddit-uxdesign",
    name: "Reddit r/UXDesign",
    sourceFamily: "reddit",
    sourceCategory: "community_forum",
    disciplines: ["design"],
    reliabilityTier: "community",
    feedUrl: "https://www.reddit.com/r/UXDesign/top/.rss?t=year",
    baseUrl: "https://www.reddit.com/r/UXDesign",
  },
  {
    slug: "reddit-experienceddevs",
    name: "Reddit r/ExperiencedDevs",
    sourceFamily: "reddit",
    sourceCategory: "community_forum",
    disciplines: ["engineering"],
    reliabilityTier: "community",
    feedUrl: "https://www.reddit.com/r/ExperiencedDevs/top/.rss?t=year",
    baseUrl: "https://www.reddit.com/r/ExperiencedDevs",
  },
];

interface ProbeResult {
  slug: string;
  name: string;
  status: "active" | "blocked";
  accessMethod: string;
  itemCount: number;
  earliestDate: string | null;
  latestDate: string | null;
  substackArchiveCount: number;
  error?: string;
}

async function probeCandidate(c: CandidateSource): Promise<ProbeResult> {
  let substackArchiveCount = 0;
  let archiveEarliest: Date | null = null;
  let archiveLatest: Date | null = null;

  if (c.substackArchiveUrl) {
    try {
      const r = await fetch(c.substackArchiveUrl, {
        headers: { "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)" },
        signal: AbortSignal.timeout(8000),
      });
      if (r.ok) {
        const json = (await r.json()) as Array<{ post_date?: string }>;
        if (Array.isArray(json) && json.length > 0) {
          substackArchiveCount = json.length;
          const dates = json
            .map((p) => (p.post_date ? new Date(p.post_date) : null))
            .filter((d): d is Date => Boolean(d && !Number.isNaN(d.getTime())))
            .sort((a, b) => a.getTime() - b.getTime());
          if (dates.length > 0) {
            archiveEarliest = dates[0];
            archiveLatest = dates[dates.length - 1];
          }
        }
      }
    } catch {
      // ignore archive probe failure, fall back to RSS
    }
  }

  try {
    const res = await fetch(c.feedUrl, {
      headers: {
        "User-Agent": "BuilderTrends/1.0 (+https://buildertrends.cloud.run)",
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml",
      },
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) {
      return {
        slug: c.slug,
        name: c.name,
        status: "blocked",
        accessMethod: "blocked",
        itemCount: 0,
        earliestDate: null,
        latestDate: null,
        substackArchiveCount,
        error: `HTTP ${res.status}`,
      };
    }

    const xml = await res.text();
    const isAtom = /<feed[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
    const docs = parseFeedXml(xml, c.slug);

    let accessMethod =
      c.sourceFamily === "podcast"
        ? "podcast_rss"
        : c.sourceFamily === "reddit"
          ? "reddit_rss"
          : isAtom
            ? "atom"
            : "rss";

    if (docs.length === 0 && substackArchiveCount === 0) {
      return {
        slug: c.slug,
        name: c.name,
        status: "blocked",
        accessMethod: "empty_feed",
        itemCount: 0,
        earliestDate: null,
        latestDate: null,
        substackArchiveCount,
        error: "0 items parsed from XML",
      };
    }

    const dates = docs
      .map((d) => d.publishedAt)
      .filter((d): d is Date => Boolean(d));

    if (archiveEarliest) dates.push(archiveEarliest);
    if (archiveLatest) dates.push(archiveLatest);
    dates.sort((a, b) => a.getTime() - b.getTime());

    const earliest = dates.length > 0 ? dates[0].toISOString().slice(0, 10) : null;
    const latest = dates.length > 0 ? dates[dates.length - 1].toISOString().slice(0, 10) : null;

    if (substackArchiveCount > docs.length) {
      accessMethod = "substack_archive+rss";
    }

    return {
      slug: c.slug,
      name: c.name,
      status: "active",
      accessMethod,
      itemCount: Math.max(docs.length, substackArchiveCount),
      earliestDate: earliest,
      latestDate: latest,
      substackArchiveCount,
    };
  } catch (err) {
    return {
      slug: c.slug,
      name: c.name,
      status: "blocked",
      accessMethod: "error",
      itemCount: 0,
      earliestDate: null,
      latestDate: null,
      substackArchiveCount,
      error: err instanceof Error ? err.message.slice(0, 80) : String(err),
    };
  }
}

async function main() {
  const pool = getPool();
  const results: ProbeResult[] = [];

  // Probe in batches of 8 for speed without hammering hosts
  for (let i = 0; i < CANDIDATE_SOURCES.length; i += 8) {
    const batch = CANDIDATE_SOURCES.slice(i, i + 8);
    const batchResults = await Promise.all(batch.map(probeCandidate));
    for (let j = 0; j < batch.length; j++) {
      const c = batch[j];
      const r = batchResults[j];
      results.push(r);

      const isActive = r.status === "active";
      const historicalCoverage =
        isActive && r.earliestDate && r.latestDate
          ? `${r.itemCount} items (${r.earliestDate} to ${r.latestDate})`
          : r.error ?? "Unavailable";

      // Store in sources table (active sources enabled, blocked sources disabled & recorded)
      const familyForAdapter = c.sourceFamily === "podcast" || c.sourceFamily === "reddit" ? "rss" : "rss";
      const config: Record<string, unknown> = { feedUrl: c.feedUrl };
      if (r.substackArchiveCount > 0 && c.substackArchiveUrl) {
        config.substackArchiveUrl = c.substackArchiveUrl;
      }

      await pool.query(
        `INSERT INTO sources (
          slug, name, source_family, access_method, base_url, config,
          ingestion_frequency, reliability_tier, discipline_coverage,
          historical_availability, licensing_notes, is_enabled,
          source_category, ingestion_status, earliest_published_at, latest_published_at,
          last_error_message
        ) VALUES ($1,$2,$3,$4,$5,$6,'daily',$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
        ON CONFLICT (slug) DO UPDATE SET
          name = EXCLUDED.name,
          access_method = EXCLUDED.access_method,
          config = EXCLUDED.config,
          discipline_coverage = EXCLUDED.discipline_coverage,
          historical_availability = EXCLUDED.historical_availability,
          is_enabled = EXCLUDED.is_enabled,
          source_category = EXCLUDED.source_category,
          ingestion_status = EXCLUDED.ingestion_status,
          earliest_published_at = COALESCE(EXCLUDED.earliest_published_at, sources.earliest_published_at),
          latest_published_at = COALESCE(EXCLUDED.latest_published_at, sources.latest_published_at),
          last_error_message = EXCLUDED.last_error_message,
          updated_at = NOW()`,
        [
          c.slug,
          c.name,
          familyForAdapter,
          r.accessMethod,
          c.baseUrl,
          JSON.stringify(config),
          c.reliabilityTier,
          c.disciplines,
          historicalCoverage,
          `Public ${r.accessMethod} feed`,
          isActive,
          c.sourceCategory,
          r.status,
          r.earliestDate ? `${r.earliestDate}T00:00:00Z` : null,
          r.latestDate ? `${r.latestDate}T00:00:00Z` : null,
          r.error ?? null,
        ]
      );
    }
  }

  const active = results.filter((r) => r.status === "active");
  const blocked = results.filter((r) => r.status !== "active");

  console.log(`\nProbed ${results.length} candidate sources: ${active.length} ACTIVE, ${blocked.length} BLOCKED/FAILED\n`);
  console.log("ACTIVE SOURCES:");
  for (const r of active) {
    console.log(
      `  [OK] ${r.slug.padEnd(28)} | ${r.accessMethod.padEnd(20)} | ${String(r.itemCount).padStart(3)} items | ${r.earliestDate ?? "?"} .. ${r.latestDate ?? "?"}`
    );
  }
  console.log("\nBLOCKED / FAILED:");
  for (const r of blocked) {
    console.log(`  [XX] ${r.slug.padEnd(28)} | ${r.error}`);
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
