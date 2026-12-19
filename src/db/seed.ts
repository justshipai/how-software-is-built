import { getPool, closePool } from "./pool";

const INITIAL_CATEGORIES: Array<{
  slug: string;
  name: string;
  discipline: "product" | "design" | "engineering";
}> = [
  // Product
  { slug: "strategy", name: "Strategy", discipline: "product" },
  { slug: "discovery", name: "Discovery", discipline: "product" },
  { slug: "customer-research", name: "Customer research", discipline: "product" },
  { slug: "prioritisation", name: "Prioritisation", discipline: "product" },
  { slug: "specification", name: "Specification", discipline: "product" },
  { slug: "experimentation", name: "Experimentation", discipline: "product" },
  { slug: "analytics", name: "Analytics", discipline: "product" },
  { slug: "product-operations", name: "Product operations", discipline: "product" },
  { slug: "collaboration", name: "Collaboration", discipline: "product" },
  { slug: "leadership", name: "Leadership", discipline: "product" },
  // Design
  { slug: "user-research", name: "User research", discipline: "design" },
  { slug: "interaction-design", name: "Interaction design", discipline: "design" },
  { slug: "visual-design", name: "Visual design", discipline: "design" },
  { slug: "prototyping", name: "Prototyping", discipline: "design" },
  { slug: "design-systems", name: "Design systems", discipline: "design" },
  { slug: "accessibility", name: "Accessibility", discipline: "design" },
  { slug: "usability-testing", name: "Usability testing", discipline: "design" },
  { slug: "design-operations", name: "Design operations", discipline: "design" },
  { slug: "handoff", name: "Handoff", discipline: "design" },
  { slug: "design-engineering", name: "Design engineering", discipline: "design" },
  // Engineering
  { slug: "architecture", name: "Architecture", discipline: "engineering" },
  { slug: "implementation", name: "Implementation", discipline: "engineering" },
  { slug: "testing", name: "Testing", discipline: "engineering" },
  { slug: "code-review", name: "Code review", discipline: "engineering" },
  { slug: "debugging", name: "Debugging", discipline: "engineering" },
  { slug: "deployment", name: "Deployment", discipline: "engineering" },
  { slug: "observability", name: "Observability", discipline: "engineering" },
  { slug: "developer-experience", name: "Developer experience", discipline: "engineering" },
  { slug: "security", name: "Security", discipline: "engineering" },
  { slug: "maintenance", name: "Maintenance", discipline: "engineering" },
];

const INITIAL_SOURCES = [
  {
    slug: "hacker-news-algolia",
    name: "Hacker News (Algolia Search)",
    sourceFamily: "hacker_news",
    accessMethod: "api",
    baseUrl: "https://hn.algolia.com/api/v1",
    ingestionFrequency: "daily",
    reliabilityTier: "community",
    disciplines: ["product", "design", "engineering"],
    historicalAvailability: "24+ months via Algolia timestamp filters",
    licensingNotes: "Public Algolia HN Search API",
    config: {
      queries: [
        "git worktree coding agent",
        "prototype instead of PRD",
        "evals from production traces",
        "SKILL.md agent workflow",
        "design tokens extract",
        "designing in code",
        "synthetic user research",
        "coding agent github issue",
        "automated regression test bug report",
        "CLAUDE.md AGENTS.md context",
        "autonomous browser testing playwright",
        "release notes pull requests",
      ],
    },
  },
  {
    slug: "github-skills-and-workflows",
    name: "GitHub Repositories & Agent Skills",
    sourceFamily: "github",
    accessMethod: "api",
    baseUrl: "https://api.github.com",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["product", "design", "engineering"],
    historicalAvailability: "24+ months via repository creation/push dates",
    licensingNotes: "GitHub REST Search API (public repositories)",
    config: {
      queries: [
        "SKILL.md product OR design OR engineering",
        "git worktree parallel coding agent",
        "prototype prd specification workflow",
        "design tokens extractor figma",
        "eval dataset traces llm",
        "playwright autonomous acceptance test",
        "mcp server product management OR design",
        "agentic code review migration",
      ],
    },
  },
  {
    slug: "devto-practitioner-articles",
    name: "DEV Community Practitioner Articles",
    sourceFamily: "devto",
    accessMethod: "api",
    baseUrl: "https://dev.to/api/articles",
    ingestionFrequency: "daily",
    reliabilityTier: "standard",
    disciplines: ["product", "design", "engineering"],
    historicalAvailability: "12+ months via tag/top endpoints",
    licensingNotes: "Public DEV.to REST API",
    config: {
      tags: [
        "ai",
        "productivity",
        "testing",
        "devops",
        "ux",
        "designsystems",
        "productmanagement",
        "architecture",
      ],
    },
  },
  {
    slug: "n8n-workflow-templates",
    name: "n8n Public Workflow Templates",
    sourceFamily: "n8n",
    accessMethod: "api",
    baseUrl: "https://api.n8n.io/api/templates/search",
    ingestionFrequency: "weekly",
    reliabilityTier: "high",
    disciplines: ["product", "design", "engineering"],
    historicalAvailability: "Current public template catalogue with creation dates",
    licensingNotes: "Public n8n workflow template metadata API",
    config: {
      queries: [
        "github pull request release notes",
        "customer feedback product roadmap",
        "bug report linear jira",
        "user interview transcript",
        "code review automated",
        "design accessibility",
      ],
    },
  },
  {
    slug: "rss-simon-willison",
    name: "Simon Willison's Weblog",
    sourceFamily: "rss",
    accessMethod: "atom",
    baseUrl: "https://simonwillison.net/atom/everything/",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["engineering", "product"],
    historicalAvailability: "Recent Atom entries",
    licensingNotes: "Public Atom feed",
    config: { feedUrl: "https://simonwillison.net/atom/everything/" },
  },
  {
    slug: "rss-martin-fowler",
    name: "Martin Fowler",
    sourceFamily: "rss",
    accessMethod: "atom",
    baseUrl: "https://martinfowler.com/feed.atom",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["engineering", "product"],
    historicalAvailability: "Recent Atom entries",
    licensingNotes: "Public Atom feed",
    config: { feedUrl: "https://martinfowler.com/feed.atom" },
  },
  {
    slug: "rss-github-blog",
    name: "The GitHub Blog (Engineering)",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://github.blog/engineering/feed/",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["engineering"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public RSS feed",
    config: { feedUrl: "https://github.blog/engineering/feed/" },
  },
  {
    slug: "rss-product-talk",
    name: "Product Talk (Teresa Torres)",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://www.producttalk.org/feed/",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["product", "design"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public RSS feed",
    config: { feedUrl: "https://www.producttalk.org/feed/" },
  },
  {
    slug: "rss-nngroup",
    name: "Nielsen Norman Group",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://www.nngroup.com/feed/rss/",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["design", "product"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public RSS feed",
    config: { feedUrl: "https://www.nngroup.com/feed/rss/" },
  },
  {
    slug: "rss-pragmatic-engineer",
    name: "The Pragmatic Engineer",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://newsletter.pragmaticengineer.com/feed",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["engineering", "product"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public Substack RSS feed",
    config: { feedUrl: "https://newsletter.pragmaticengineer.com/feed" },
  },
  {
    slug: "rss-lennys-newsletter",
    name: "Lenny's Newsletter",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://www.lennysnewsletter.com/feed",
    ingestionFrequency: "daily",
    reliabilityTier: "high",
    disciplines: ["product", "design"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public Substack RSS feed",
    config: { feedUrl: "https://www.lennysnewsletter.com/feed" },
  },
  {
    slug: "rss-ux-collective",
    name: "UX Collective",
    sourceFamily: "rss",
    accessMethod: "rss",
    baseUrl: "https://uxdesign.cc/feed",
    ingestionFrequency: "daily",
    reliabilityTier: "standard",
    disciplines: ["design", "product"],
    historicalAvailability: "Recent RSS entries",
    licensingNotes: "Public RSS feed",
    config: { feedUrl: "https://uxdesign.cc/feed" },
  },
];

const INITIAL_COLLECTIONS = [
  {
    slug: "the-changing-role-of-the-prd",
    title: "The changing role of the PRD",
    subtitle: "How teams are rethinking software specifications.",
    editorialIntro:
      "Product specifications are shifting from static prose documents towards executable prototypes, behaviour-derived acceptance criteria, and agent-readable context files. These practices capture the specific techniques teams are trialling and adopting.",
    displayOrder: 1,
  },
  {
    slug: "beyond-the-single-coding-agent",
    title: "Beyond the single coding agent",
    subtitle: "Emerging approaches to multi-agent development.",
    editorialIntro:
      "As coding agents become faster and cheaper, engineering teams are inventing new operational patterns: isolated Git worktrees, disposable sandboxes, structured repository context files, and trace-driven evaluations.",
    displayOrder: 2,
  },
  {
    slug: "always-on-customer-discovery",
    title: "Always-on customer discovery",
    subtitle: "New ways of continuously learning from customers.",
    editorialIntro:
      "Rather than treating discovery as an episodic research phase, product and design teams are wiring support tickets, sales transcripts, and behavioural analytics directly into continuous opportunity mapping and interview preparation.",
    displayOrder: 3,
  },
  {
    slug: "the-disappearing-design-handoff",
    title: "The disappearing design handoff",
    subtitle: "Practices bringing design and engineering closer together.",
    editorialIntro:
      "Designers are prototyping with production components, extracting tokens directly from live interfaces, and shipping changes straight into production repositories—blurring the boundary between design exploration and implementation.",
    displayOrder: 4,
  },
];

export async function seedDatabase(): Promise<{
  categories: number;
  sources: number;
  collections: number;
}> {
  const pool = getPool();

  for (const cat of INITIAL_CATEGORIES) {
    await pool.query(
      `INSERT INTO categories (slug, name, discipline)
       VALUES ($1, $2, $3)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, discipline = EXCLUDED.discipline`,
      [cat.slug, cat.name, cat.discipline]
    );
  }

  for (const src of INITIAL_SOURCES) {
    await pool.query(
      `INSERT INTO sources (
        slug, name, source_family, access_method, base_url, config,
        ingestion_frequency, reliability_tier, discipline_coverage,
        historical_availability, licensing_notes
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (slug) DO UPDATE SET
        name = EXCLUDED.name,
        config = EXCLUDED.config,
        base_url = EXCLUDED.base_url,
        updated_at = NOW()`,
      [
        src.slug,
        src.name,
        src.sourceFamily,
        src.accessMethod,
        src.baseUrl,
        JSON.stringify(src.config),
        src.ingestionFrequency,
        src.reliabilityTier,
        src.disciplines,
        src.historicalAvailability,
        src.licensingNotes,
      ]
    );
  }

  for (const col of INITIAL_COLLECTIONS) {
    await pool.query(
      `INSERT INTO collections (slug, title, subtitle, editorial_intro, display_order)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         editorial_intro = EXCLUDED.editorial_intro,
         display_order = EXCLUDED.display_order,
         updated_at = NOW()`,
      [col.slug, col.title, col.subtitle, col.editorialIntro, col.displayOrder]
    );
  }

  return {
    categories: INITIAL_CATEGORIES.length,
    sources: INITIAL_SOURCES.length,
    collections: INITIAL_COLLECTIONS.length,
  };
}

if (require.main === module) {
  seedDatabase()
    .then((counts) => {
      console.log("Seeded database:", counts);
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
