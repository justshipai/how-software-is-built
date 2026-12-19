import { z } from "zod";
import { closePool, getPool } from "@/db/pool";
import { callStructuredLlm } from "@/pipeline/llm";

const CURATED_COLLECTION_MEMBERS: Array<{
  slug: string;
  title: string;
  subtitle: string;
  editorialIntro: string;
  howTheyRelate: string;
  emergingPatterns: string;
  practiceSlugs: string[];
}> = [
  {
    slug: "the-changing-role-of-the-prd",
    title: "The changing role of the PRD",
    subtitle: "How teams are rethinking software specifications.",
    editorialIntro:
      "Static prose requirements documents are losing their monopoly as the primary handoff artefact. Product teams are pairing shorter written briefs with clickable prototypes built from real components and explicit evaluation rubrics.",
    howTheyRelate:
      "These practices sit along the specification pipeline: teams draft lean problem briefs, build functional prototypes to validate interactions live with stakeholders, and embed evaluation rubrics directly into specs when shipping AI behaviour.",
    emergingPatterns:
      "Across the observed examples, teams are not abandoning written specs altogether. Instead, they are moving interaction details into executable prototypes while using written documents to lock down constraints, edge cases and acceptance rubrics.",
    practiceSlugs: [
      "prototype-with-production-components",
      "prototype-live-in-meetings",
      "use-eval-rubrics-in-prds",
      "generate-prds-from-brief-requirements",
      "generate-eval-datasets-from-traces-and-context",
    ],
  },
  {
    slug: "beyond-the-single-coding-agent",
    title: "Beyond the single coding agent",
    subtitle: "Emerging approaches to multi-agent development.",
    editorialIntro:
      "Using a single interactive coding assistant in one IDE window is already familiar. The newer shift is operational: supervising several autonomous agents at once across isolated worktrees, shared context stores and automated review pipelines.",
    howTheyRelate:
      "Running agents in parallel creates immediate coordination bottlenecks. Teams are pairing Git worktrees with ticket integrations, shared local knowledge stores, push notifications and automated AI pull-request reviews to keep parallel work manageable.",
    emergingPatterns:
      "Practitioners report that human review bandwidth quickly becomes the constraint when agents run concurrently. As a result, teams are investing heavily in pre-review automation, skill file linting and background cleanup loops.",
    practiceSlugs: [
      "run-coding-agents-in-parallel",
      "review-pull-requests-with-ai",
      "maintain-shared-context-stores-for-coding-agents",
      "connect-task-trackers-to-coding-agents",
      "build-software-factories",
      "automate-code-cleanup",
      "lint-and-validate-agent-skill-files",
      "send-push-notifications-from-coding-agents",
    ],
  },
  {
    slug: "always-on-customer-discovery",
    title: "Always-on customer discovery",
    subtitle: "New ways of continuously learning from customers.",
    editorialIntro:
      "Customer discovery is shifting from periodic research sprints towards continuous pipelines that triage incoming feedback, synthesise interview transcripts and test product assumptions on an ongoing cadence.",
    howTheyRelate:
      "Continuous feedback triage captures passive signals from support and reviews, AI-assisted synthesis condenses qualitative interviews into structured themes, and opportunity mapping connects those signals to roadmap decisions.",
    emergingPatterns:
      "While feedback routing templates are widespread, independent practitioner accounts show more caution around AI-led interviews. Teams are quickest to adopt AI for transcript synthesis and clustering, keeping humans closer to live customer conversations.",
    practiceSlugs: [
      "triage-customer-feedback",
      "synthesise-customer-research-findings",
      "run-ai-led-customer-interviews",
      "map-and-prioritise-product-opportunities",
      "automate-competitive-research",
      "run-demand-and-assumption-tests-for-product-ideas",
    ],
  },
  {
    slug: "the-disappearing-design-handoff",
    title: "The disappearing design handoff",
    subtitle: "Practices bringing design and engineering closer together.",
    editorialIntro:
      "The traditional boundary between Figma files and production repositories is thinning. Design and engineering teams are syncing tokens directly, generating component code from design frames, and letting non-engineers open pull requests.",
    howTheyRelate:
      "Token extraction and automated design system audits keep Figma and code aligned, Figma-to-code workflows speed up initial implementation, and automated visual QA plus accessibility checks catch regressions before release.",
    emergingPatterns:
      "Design system teams are discovering that AI tools amplify whatever inconsistencies already exist in their documentation. Several teams are auditing and restructuring design system docs specifically so both humans and coding agents interpret them reliably.",
    practiceSlugs: [
      "extract-design-tokens",
      "generate-production-code-from-figma-designs",
      "audit-and-maintain-design-systems-with-ai",
      "audit-designs-and-apps-for-accessibility",
      "automate-front-end-and-visual-qa",
      "non-engineers-contributing-to-production-code",
    ],
  },
];

const BriefingGenerationSchema = z.object({
  title: z.string().min(10).max(110),
  summary: z.string().min(30).max(320),
  items: z
    .array(
      z.object({
        observation_id: z.string().uuid(),
        category: z.enum([
          "new_practice",
          "new_evidence",
          "notable_implementation",
          "emerging_approach",
          "enabling_capability",
          "assumption_challenged",
        ]),
        headline: z.string().min(10).max(110),
        what_happened: z.string().min(25).max(360),
        why_it_matters: z.string().min(25).max(360),
      })
    )
    .min(3)
    .max(5),
});

function stripEmDashes(text: string): string {
  return text.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
}

async function main() {
  const pool = getPool();

  // 1. Curate all 4 editorial collections with explicit practice memberships
  for (let i = 0; i < CURATED_COLLECTION_MEMBERS.length; i++) {
    const c = CURATED_COLLECTION_MEMBERS[i];
    const colRes = await pool.query<{ id: string }>(
      `INSERT INTO collections (slug, title, subtitle, editorial_intro, how_they_relate, emerging_patterns, display_order, curated_updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
       ON CONFLICT (slug) DO UPDATE SET
         title = EXCLUDED.title,
         subtitle = EXCLUDED.subtitle,
         editorial_intro = EXCLUDED.editorial_intro,
         how_they_relate = EXCLUDED.how_they_relate,
         emerging_patterns = EXCLUDED.emerging_patterns,
         display_order = EXCLUDED.display_order,
         curated_updated_at = NOW(),
         updated_at = NOW()
       RETURNING id`,
      [
        c.slug,
        c.title,
        c.subtitle,
        c.editorialIntro,
        c.howTheyRelate,
        c.emergingPatterns,
        i + 1,
      ]
    );
    const colId = colRes.rows[0].id;

    await pool.query(`DELETE FROM collection_practices WHERE collection_id = $1`, [colId]);

    let order = 1;
    for (const pSlug of c.practiceSlugs) {
      const pRes = await pool.query<{ id: string }>(
        `SELECT id FROM practices WHERE slug = $1 AND publication_status = 'published' LIMIT 1`,
        [pSlug]
      );
      if (pRes.rows.length > 0) {
        await pool.query(
          `INSERT INTO collection_practices (collection_id, practice_id, display_order)
           VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
          [colId, pRes.rows[0].id, order++]
        );
      }
    }
    console.log(`Curated collection '${c.slug}': ${order - 1} practices linked.`);
  }

  // 2. Generate Weekly Intelligence Briefing #1 strictly from REAL observations published in the last 7 days
  // (2026-12-12 to 2026-12-19 — NEVER old articles merely indexed this week!)
  const recentObsRes = await pool.query<{
    id: string;
    practice_id: string;
    practice_name: string;
    practice_slug: string;
    disciplines: string[];
    example_headline: string | null;
    what_they_did: string | null;
    description: string;
    evidence_origin: string;
    adoption_stage: string;
    source_url: string;
    source_name: string;
    published_at: Date;
    supporting_excerpt: string;
    document_title: string;
  }>(
    `SELECT o.id, p.id AS practice_id, p.name AS practice_name, p.slug AS practice_slug,
            p.disciplines, o.example_headline, o.what_they_did, o.description,
            o.evidence_origin, o.adoption_stage, o.source_url,
            s.name AS source_name, o.published_at, o.supporting_excerpt,
            d.title AS document_title
     FROM observations o
     JOIN practice_observations po ON po.observation_id = o.id
     JOIN practices p ON p.id = po.practice_id
     JOIN documents d ON d.id = o.document_id
     JOIN sources s ON s.id = d.source_id
     WHERE p.publication_status = 'published'
       AND o.duplicate_group_id IS NULL
       AND o.review_status <> 'rejected'
       AND o.published_at >= NOW() - INTERVAL '7 days'
       AND o.published_at <= NOW()
     ORDER BY o.is_vendor_content ASC, o.published_at DESC
     LIMIT 18`
  );

  console.log(
    `Found ${recentObsRes.rows.length} real observations genuinely published in the last 7 days.`
  );

  if (recentObsRes.rows.length < 3) {
    console.log("Fewer than 3 observations published in the last 7 days; skipping briefing generation.");
    return;
  }

  const obsById = new Map(recentObsRes.rows.map((r) => [r.id, r]));

  const briefingPrompt = `Select the 4 most genuinely interesting, distinct developments published in the last 7 days (12 Dec to 19 Dec 2026) for Builder Trends Weekly Briefing #1.

Prefer independent practitioner accounts and concrete shifts across product, design and engineering over generic templates.
Use UK English, sentence case, sharp analytical tone, zero em dashes, zero generic filler.

Recent published observations (all dated within the last 7 days):
${recentObsRes.rows
  .map(
    (o) => `- observation_id: ${o.id}
  Published: ${o.published_at.toISOString().slice(0, 10)}
  Practice: ${o.practice_name} (${o.disciplines.join(", ")})
  Origin: ${o.evidence_origin} | Adoption: ${o.adoption_stage}
  Source: ${o.source_name} — ${o.document_title}
  Summary: ${o.what_they_did || o.description}
  Excerpt: "${o.supporting_excerpt}"`
  )
  .join("\n\n")}

Return JSON matching:
{
  "title": "Short editorial title for this week's briefing",
  "summary": "1-2 sentence overview of the week's key signals",
  "items": [
    {
      "observation_id": "uuid",
      "category": "new_practice" | "new_evidence" | "notable_implementation" | "emerging_approach" | "enabling_capability" | "assumption_challenged",
      "headline": "Specific headline (10-110 chars)",
      "what_happened": "Concrete factual summary of what was published or built (1-2 sentences)",
      "why_it_matters": "Analytical explanation of why practitioners should pay attention (1-2 sentences)"
    }
  ]
}`;

  const generated = await callStructuredLlm({
    tier: "fast",
    operation: "synthesis",
    systemPrompt:
      "You are the editor of Builder Trends Weekly Briefing. Write concise, analytical UK English with zero em dashes and zero marketing filler. Never fabricate facts.",
    userPrompt: briefingPrompt,
    schema: BriefingGenerationSchema,
  });

  const validItems = generated.data.items.filter((it) => obsById.has(it.observation_id));
  if (validItems.length < 3) {
    throw new Error("Briefing generation did not return at least 3 valid grounded items.");
  }

  const bRes = await pool.query<{ id: string }>(
    `INSERT INTO weekly_briefings (slug, edition_number, edition_date, week_start, week_end, title, summary, status, published_at)
     VALUES ('2026-w51', 1, '2026-12-19', '2026-12-12', '2026-12-19', $1, $2, 'published', NOW())
     ON CONFLICT (slug) DO UPDATE SET
       title = EXCLUDED.title,
       summary = EXCLUDED.summary,
       published_at = NOW()
     RETURNING id`,
    [stripEmDashes(generated.data.title), stripEmDashes(generated.data.summary)]
  );
  const briefingId = bRes.rows[0].id;

  await pool.query(`DELETE FROM briefing_items WHERE briefing_id = $1`, [briefingId]);

  for (let i = 0; i < validItems.length; i++) {
    const it = validItems[i];
    const obs = obsById.get(it.observation_id)!;
    await pool.query(
      `INSERT INTO briefing_items (
        briefing_id, category, headline, what_happened, why_it_matters,
        practice_id, observation_id, source_url, source_name, source_published_at, display_order
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        briefingId,
        it.category,
        stripEmDashes(it.headline),
        stripEmDashes(it.what_happened),
        stripEmDashes(it.why_it_matters),
        obs.practice_id,
        obs.id,
        obs.source_url,
        obs.source_name,
        obs.published_at.toISOString(),
        i + 1,
      ]
    );
  }

  console.log(
    `Published Weekly Briefing #1 (2026-w51): "${stripEmDashes(generated.data.title)}" with ${validItems.length} recent verified items.`
  );
}

main()
  .catch((err) => {
    console.error("Curation & briefing generation failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
