import fs from "node:fs";
import path from "node:path";
import { closePool, getPool, query } from "@/db/pool";
import { slugify } from "@/pipeline/text-utils";

interface PracticeRow {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  disciplines: string[];
  observation_count: number;
  independent_source_count: number;
}

interface ObjectiveGroup {
  canonical_name: string;
  disciplines: Array<"product" | "design" | "engineering">;
  editorial_summary: string;
  match: RegExp;
  exclude?: RegExp;
}

/**
 * Refined objective-separated consolidation groups:
 * Different implementations of the SAME activity are consolidated;
 * activities with DIFFERENT objectives remain separate practices.
 */
const OBJECTIVE_GROUPS: ObjectiveGroup[] = [
  {
    canonical_name: "Run coding agents in parallel",
    disciplines: ["engineering"],
    editorial_summary:
      "Rather than waiting for one coding agent to finish, developers are running several at once in isolated Git worktrees, each tackling a separate task.",
    match: /worktree|parallel coding agent|parallel workflow/i,
  },
  {
    canonical_name: "Review pull requests with AI",
    disciplines: ["engineering"],
    editorial_summary:
      "Engineering teams are running AI agents on incoming pull requests to catch edge cases, security flaws and architecture drift before human reviewers step in.",
    match: /reviewing pull requests|security and architecture code reviews/i,
  },
  {
    canonical_name: "Automate pull request summaries",
    disciplines: ["engineering"],
    editorial_summary:
      "Teams are generating daily digests and plain-English summaries of merged pull requests so colleagues can follow codebase changes without reading every diff.",
    match: /pull request summaries/i,
  },
  {
    canonical_name: "Triage customer feedback",
    disciplines: ["product", "engineering"],
    editorial_summary:
      "Product teams are routing incoming support tickets, reviews and user comments into structured themes and prioritised product issues automatically.",
    match: /triage customer feedback|customer feedback analysis|product review monitoring|identifying user frustrations|collecting customer feedback/i,
  },
  {
    canonical_name: "Extract design tokens",
    disciplines: ["design", "engineering"],
    editorial_summary:
      "Designers and front-end engineers are pulling colour, spacing and typography tokens straight from Figma files or live websites and syncing them into code.",
    match: /design token|extracting design systems from websites/i,
  },
  {
    canonical_name: "Automate front-end and visual QA",
    disciplines: ["engineering", "design"],
    editorial_summary:
      "Teams are using browser-driving agents and visual diffing tools to catch layout regressions, broken flows and UI bugs automatically on every change.",
    match: /front-end quality assurance|visual quality assurance|visual verification of web|browser agent testing|automated smoke tests/i,
  },
  {
    canonical_name: "Generate eval datasets from traces and context",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Instead of writing test cases by hand, teams are turning production agent traces, clustered failure signals and repository context files into repeatable evaluation datasets.",
    match: /evaluation dataset|starter evaluation cases|clustering signal events from agent traces|eval datasets with user input|ai evaluation criteria|evaluate skills/i,
  },
  {
    canonical_name: "Evaluate AI responses with automated judges",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Teams building AI features are running live LLM judges and automated detectors over model outputs to score quality and catch regressions in production.",
    match: /live judges|error detection in agent traces/i,
  },
  {
    canonical_name: "Generate production code from Figma designs",
    disciplines: ["design", "engineering"],
    editorial_summary:
      "Designers and engineers are connecting Figma directly to coding agents and MCP servers to turn design frames into working React components and pages.",
    match: /react components from figma|transforming figma designs|extracting source code from figma|integrating code with figma|design ui screens from chat/i,
  },
  {
    canonical_name: "Audit and maintain design systems with AI",
    disciplines: ["design", "engineering"],
    editorial_summary:
      "Design system teams are using automated checks to spot off-spec Figma components, stale documentation and component drift before handoff.",
    match: /auditing figma designs|design system documentation|design system quality|ai into design systems|ai with design systems|design context kit|alternative workflows for design systems/i,
  },
  {
    canonical_name: "Audit designs and apps for accessibility",
    disciplines: ["design", "engineering"],
    editorial_summary:
      "Product teams are annotating designs earlier and running automated keyboard and screen-reader checks so accessibility issues are caught before release.",
    match: /accessibility|live region announcements/i,
  },
  {
    canonical_name: "Prototype with production components",
    disciplines: ["product", "design", "engineering"],
    editorial_summary:
      "Product managers and designers are building interactive prototypes using real UI components rather than static wireframes, testing realistic behaviour earlier.",
    match: /accelerated prototyping with ui|building ai prototypes for product|prototyping ai-powered|using pots for prototype/i,
  },
  {
    canonical_name: "Prototype live in meetings",
    disciplines: ["product", "design", "engineering"],
    editorial_summary:
      "Instead of writing up meeting notes and waiting a week for mock-ups, teams are generating and iterating on working prototypes live during discussions.",
    match: /real-time prototype development/i,
  },
  {
    canonical_name: "Run AI-led customer interviews",
    disciplines: ["product", "design"],
    editorial_summary:
      "Some research teams are using conversational AI interviewers to run exploratory user interviews asynchronously at wider scale.",
    match: /user interviews with ai|customer interviews for outcomes/i,
  },
  {
    canonical_name: "Synthesise customer research findings",
    disciplines: ["product", "design"],
    editorial_summary:
      "Researchers and product managers are feeding interview transcripts and discovery notes into structured AI workflows to draft summaries and surface recurring themes.",
    match: /interview transcripts|research summary drafting|synthesising research findings/i,
  },
  {
    canonical_name: "Map and prioritise product opportunities",
    disciplines: ["product"],
    editorial_summary:
      "Product teams are turning customer discovery evidence into structured opportunity trees to decide which problems to tackle next.",
    match: /opportunity space|mapping the discovery path/i,
  },
  {
    canonical_name: "Embed product UI in AI assistants",
    disciplines: ["product", "design", "engineering"],
    editorial_summary:
      "Product teams are rendering interactive product cards and mini-interfaces directly inside conversational assistants rather than forcing users to switch apps.",
    match: /embedding product user interfaces|ai assistant product cards/i,
  },
  {
    canonical_name: "Automate code cleanup",
    disciplines: ["engineering"],
    editorial_summary:
      "Developers are scheduling persistent background agent loops to refactor dead code, resolve lint debt and keep repositories tidy without interrupting feature work.",
    match: /persistent mode for code cleanup|code optimisation|on-demand codebase audit/i,
  },
  {
    canonical_name: "Automate security scanning",
    disciplines: ["engineering"],
    editorial_summary:
      "Engineering teams are wiring static analysis and repository security checks directly into pull requests so vulnerabilities are caught automatically.",
    match: /codeql|repository security settings/i,
  },
  {
    canonical_name: "Build software factories",
    disciplines: ["engineering"],
    editorial_summary:
      "Some engineering teams are chaining specialised agents across planning, implementation, testing and review to turn well-scoped specs into merged code.",
    match: /software factories|autonomous feature development|structured workflows in claude code/i,
  },
  {
    canonical_name: "Use eval rubrics in PRDs",
    disciplines: ["product", "engineering"],
    editorial_summary:
      "Product managers building AI features are adding concrete evaluation criteria and scoring rubrics directly inside product specs so quality is testable from day one.",
    match: /eval rubrics in prds|personalization rubric for ai/i,
  },
  {
    canonical_name: "Create product videos from changelogs",
    disciplines: ["product", "design"],
    editorial_summary:
      "Teams are turning release notes and merged changes into short product walkthrough videos automatically, keeping customers informed without manual editing.",
    match: /product videos from changelogs|video asset recreation/i,
  },
  {
    canonical_name: "Connect task trackers to coding agents",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Teams are connecting Linear, Jira and GitHub Issues straight to coding agents so well-defined tickets can trigger implementation branches and status updates.",
    match: /integrating task systems with ai agents|feedback mechanisms for coding agents/i,
  },
  {
    canonical_name: "Send push notifications from coding agents",
    disciplines: ["engineering"],
    editorial_summary:
      "Developers running long-lived agent tasks are wiring mobile and desktop notifications so agents alert them only when input or review is needed.",
    match: /push notifications for coding agents/i,
  },
  {
    canonical_name: "Run real tickets as daily regression tests",
    disciplines: ["engineering"],
    editorial_summary:
      "Teams are replaying real historical bug tickets against their agent and application stack every day to catch silent regressions.",
    match: /real tickets daily for regression/i,
  },
  {
    canonical_name: "Lint and validate agent skill files",
    disciplines: ["engineering"],
    editorial_summary:
      "Engineering teams are running automated linters over SKILL.md and agent instruction files to keep prompts consistent and prevent broken tool invocations.",
    match: /linting skill\.md/i,
  },
  {
    canonical_name: "Maintain shared context stores for coding agents",
    disciplines: ["engineering"],
    editorial_summary:
      "Developers are curating local knowledge stores, context plugins and conversation logs so coding agents retain architectural decisions across sessions.",
    match: /local knowledge store for coding agents|context steering|documentation of coding conversations|screen and audio for ai context|managing llm context/i,
  },
  {
    canonical_name: "Generate PRDs from brief requirements",
    disciplines: ["product"],
    editorial_summary:
      "Product managers are using structured prompts and templates to expand rough problem statements into first-draft specifications ready for team critique.",
    match: /generating prds from one-line/i,
  },
  {
    canonical_name: "Non-engineers contributing to production code",
    disciplines: ["product", "design", "engineering"],
    editorial_summary:
      "Designers and product managers are using coding agents to ship copy changes, UI polish and small bug fixes directly as pull requests.",
    match: /non-engineers contributing to codebase/i,
  },
  {
    canonical_name: "Use deterministic simulation testing",
    disciplines: ["engineering"],
    editorial_summary:
      "Distributed systems engineers are running deterministic simulations that replay thousands of fault scenarios in seconds to uncover rare race conditions before production.",
    match: /deterministic simulation testing|formal models for code verification/i,
  },
  {
    canonical_name: "Generate tests with AI",
    disciplines: ["engineering"],
    editorial_summary:
      "Engineers are using coding agents to scaffold feature tests and regression coverage from existing specifications and bug reports.",
    match: /generating pest feature tests|testing ai models against engineering tasks/i,
  },
  {
    canonical_name: "Automate competitive research",
    disciplines: ["product", "design"],
    editorial_summary:
      "Product teams are using research agents to monitor competitor pricing, product changes and positioning shifts on a recurring cadence.",
    match: /competitor research|custom research agent/i,
  },
  {
    canonical_name: "Run demand and assumption tests for product ideas",
    disciplines: ["product"],
    editorial_summary:
      "Product teams are running rapid assumption and demand tests before investing engineering effort, validating whether customers care about a concept.",
    match: /demand testing for product ideas|assumption tests/i,
  },
  {
    canonical_name: "Automate database migration checks",
    disciplines: ["engineering"],
    editorial_summary:
      "Teams are automating schema migration checks to catch locking queries and breaking changes before they hit production.",
    match: /safe database migrations/i,
  },
  {
    canonical_name: "Run staged rollouts with feature flags",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Engineering and product teams are decoupling deployment from release using progressive feature flags to limit blast radius.",
    match: /staged rollouts with feature flags/i,
  },
  {
    canonical_name: "Train small open-weight models on production traces",
    disciplines: ["engineering"],
    editorial_summary:
      "Teams with high-volume AI features are fine-tuning smaller open-weight models on curated production traces to cut latency and inference costs.",
    match: /training small open-weight models|training proprietary ai models/i,
  },
];

const STANDALONE_CLEAN_TITLES: Record<string, { name: string; summary?: string }> = {
  "Establishing a UI Change Review Process": {
    name: "Run structured UI change reviews",
  },
  "Unmoderated Usability Testing": {
    name: "Run unmoderated usability tests",
  },
  "Creating a KPI tree from a product": {
    name: "Build product KPI trees",
  },
  "Utilising a discussion guide for product discovery": {
    name: "Use structured discovery discussion guides",
  },
  "Utilising a Structured Product Discovery Kit": {
    name: "Standardise product discovery kits",
  },
  "Rescoping AI Feature Releases": {
    name: "Rescope AI feature releases around reliability",
  },
  "Establishing AI Cost and Quality Metrics": {
    name: "Track AI cost alongside output quality",
  },
  "Enhancing Continuous Integration Systems with Agents": {
    name: "Add AI agents to CI pipelines",
  },
  "Automating GitHub Repository Maintenance": {
    name: "Automate repository maintenance",
  },
  "Generate workflows from OpenAPI specs": {
    name: "Generate automation workflows from OpenAPI specs",
  },
  "Live code editing with instant preview": {
    name: "Edit code live with instant browser previews",
  },
  "Public Coding Sessions for Collaboration": {
    name: "Run public coding sessions for collaboration",
  },
  "Using local cards as work ledger": {
    name: "Keep lightweight local work ledgers in repos",
  },
  "Designing multi-agent systems in a browser": {
    name: "Prototype multi-agent systems in the browser",
  },
};

function reclassifyEvidenceLevel(
  evidenceType: string,
  currentStage: string,
  sourceFamily: string,
  sourceUrl: string
): { stage: string; isVendor: boolean } {
  const isVendor =
    /n8n\.io\/workflows|github\.blog|figma\.com\/blog|linear\.app|intercom\.com\/blog/i.test(
      sourceUrl
    ) || sourceFamily === "n8n";

  // Spec §3: Never infer production adoption from a workflow template, repo, tutorial, or vendor announcement!
  if (
    evidenceType === "workflow_template" ||
    sourceFamily === "n8n" ||
    evidenceType === "skill_file" ||
    evidenceType === "demonstration"
  ) {
    return { stage: "demonstrated", isVendor };
  }

  if (evidenceType === "repository") {
    return {
      stage: currentStage === "organisational_adoption" || currentStage === "repeated_use"
        ? "implemented"
        : "demonstrated",
      isVendor,
    };
  }

  // Map legacy 5-level enum cleanly onto the new plain-English evidence levels
  switch (currentStage) {
    case "organisational_adoption":
      return { stage: isVendor ? "demonstrated" : "adopted_by_team", isVendor };
    case "repeated_use":
      return { stage: isVendor ? "demonstrated" : "regularly_used", isVendor };
    case "implementation":
      return { stage: isVendor ? "demonstrated" : "implemented", isVendor };
    case "experimentation":
      return { stage: "experimented_with", isVendor };
    default:
      return { stage: "demonstrated", isVendor };
  }
}

const STAGE_RANK: Record<string, number> = {
  demonstrated: 1,
  experimented_with: 2,
  implemented: 3,
  regularly_used: 4,
  adopted_by_team: 5,
};

async function ensureUniqueSlug(
  client: import("pg").PoolClient,
  desired: string,
  selfId: string
): Promise<string> {
  const base = slugify(desired) || "practice";
  let candidate = base;
  let n = 2;
  while (true) {
    const res = await client.query(
      `SELECT 1 FROM practices WHERE slug = $1 AND id <> $2 LIMIT 1`,
      [candidate, selfId]
    );
    if (res.rows.length === 0) return candidate;
    candidate = `${base}-${n++}`;
  }
}

async function main() {
  const pool = getPool();

  // Load previously flagged removals so clear non-software/evergreen/trivia items are unpublished
  const prevPlanPath = path.resolve(process.cwd(), "data/proposed-consolidation.json");
  const prevRemovals = new Set<string>();
  if (fs.existsSync(prevPlanPath)) {
    const prev = JSON.parse(fs.readFileSync(prevPlanPath, "utf8")) as {
      removals?: Array<{ practice_id: string }>;
    };
    for (const r of prev.removals ?? []) prevRemovals.add(r.practice_id);
  }

  const allRes = await pool.query<PracticeRow>(
    `SELECT id, slug, name, short_description, disciplines, observation_count, independent_source_count
     FROM practices
     WHERE publication_status <> 'merged'
     ORDER BY observation_count DESC, name ASC`
  );
  const allPractices = allRes.rows;

  const grouped = new Map<
    string,
    {
      canonical_name: string;
      disciplines: Array<"product" | "design" | "engineering">;
      editorial_summary: string;
      sources: PracticeRow[];
    }
  >();
  const toUnpublish: PracticeRow[] = [];

  for (const p of allPractices) {
    let matched: ObjectiveGroup | undefined;
    for (const g of OBJECTIVE_GROUPS) {
      if (g.match.test(p.name) && (!g.exclude || !g.exclude.test(p.name))) {
        matched = g;
        break;
      }
    }

    if (matched) {
      const entry = grouped.get(matched.canonical_name) ?? {
        canonical_name: matched.canonical_name,
        disciplines: matched.disciplines,
        editorial_summary: matched.editorial_summary,
        sources: [],
      };
      entry.sources.push(p);
      grouped.set(matched.canonical_name, entry);
      continue;
    }

    if (STANDALONE_CLEAN_TITLES[p.name]) {
      const clean = STANDALONE_CLEAN_TITLES[p.name];
      grouped.set(clean.name, {
        canonical_name: clean.name,
        disciplines: p.disciplines as Array<"product" | "design" | "engineering">,
        editorial_summary: clean.summary ?? p.short_description,
        sources: [p],
      });
      continue;
    }

    // Anything else that was in removals or is clearly tool-specific trivia -> unpublish
    if (
      prevRemovals.has(p.id) ||
      /pluqqy|superset|mini-coder|claude skills|whatsapp|telegram|lineup|scouting|instagram|git commit|git merge/i.test(
        p.name
      )
    ) {
      toUnpublish.push(p);
      continue;
    }

    // Keep genuinely interesting standalone software practices in sentence case
    const sentenceCase = p.name.charAt(0).toUpperCase() + p.name.slice(1);
    grouped.set(sentenceCase, {
      canonical_name: sentenceCase,
      disciplines: p.disciplines as Array<"product" | "design" | "engineering">,
      editorial_summary: p.short_description,
      sources: [p],
    });
  }

  const client = await pool.connect();
  let mergedCount = 0;
  let survivingCount = 0;
  let unpublishedCount = 0;

  try {
    await client.query("BEGIN");

    // 1. Apply merges & canonical renames, preserving old slugs as permanent 301 redirects
    for (const group of grouped.values()) {
      const [survivor, ...duplicates] = group.sources;
      const newSlug = await ensureUniqueSlug(client, group.canonical_name, survivor.id);

      if (survivor.slug !== newSlug) {
        await client.query(
          `INSERT INTO practice_slug_redirects (old_slug, target_practice_id)
           VALUES ($1, $2)
           ON CONFLICT (old_slug) DO UPDATE SET target_practice_id = EXCLUDED.target_practice_id`,
          [survivor.slug, survivor.id]
        );
      }

      await client.query(
        `UPDATE practices
         SET name = $1,
             slug = $2,
             short_description = $3,
             disciplines = $4,
             publication_status = 'published',
             updated_at = NOW()
         WHERE id = $5`,
        [
          group.canonical_name,
          newSlug,
          group.editorial_summary,
          group.disciplines,
          survivor.id,
        ]
      );
      survivingCount++;

      for (const dup of duplicates) {
        await client.query(
          `INSERT INTO practice_observations (practice_id, observation_id, match_confidence, match_method)
           SELECT $1, observation_id, match_confidence, 'merge'
           FROM practice_observations WHERE practice_id = $2
           ON CONFLICT DO NOTHING`,
          [survivor.id, dup.id]
        );
        await client.query(
          `UPDATE observations SET practice_id = $1 WHERE practice_id = $2`,
          [survivor.id, dup.id]
        );
        await client.query(
          `INSERT INTO practice_aliases (practice_id, alias)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [survivor.id, dup.name]
        );
        await client.query(
          `INSERT INTO practice_slug_redirects (old_slug, target_practice_id)
           VALUES ($1, $2)
           ON CONFLICT (old_slug) DO UPDATE SET target_practice_id = EXCLUDED.target_practice_id`,
          [dup.slug, survivor.id]
        );
        // Merge tools
        await client.query(
          `INSERT INTO practice_tools (practice_id, tool_id, observation_count, independent_source_count)
           SELECT $1, tool_id, observation_count, independent_source_count
           FROM practice_tools WHERE practice_id = $2
           ON CONFLICT (practice_id, tool_id) DO UPDATE SET
             observation_count = practice_tools.observation_count + EXCLUDED.observation_count`,
          [survivor.id, dup.id]
        );
        await client.query(
          `UPDATE practices
           SET publication_status = 'merged', merged_into_id = $1, updated_at = NOW()
           WHERE id = $2`,
          [survivor.id, dup.id]
        );
        mergedCount++;
      }
    }

    // 2. Unpublish irrelevant/evergreen practices (preserving audit history)
    for (const rem of toUnpublish) {
      await client.query(
        `UPDATE practices SET publication_status = 'unpublished', updated_at = NOW() WHERE id = $1`,
        [rem.id]
      );
      unpublishedCount++;
    }

    // 3. Reclassify observations to the 5 plain-English evidence levels + vendor flag
    const obsRows = await client.query<{
      id: string;
      evidence_type: string;
      adoption_stage: string;
      source_url: string;
      source_family: string;
    }>(
      `SELECT o.id, o.evidence_type, o.adoption_stage, o.source_url, s.source_family
       FROM observations o
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id`
    );

    for (const o of obsRows.rows) {
      const { stage, isVendor } = reclassifyEvidenceLevel(
        o.evidence_type,
        o.adoption_stage,
        o.source_family,
        o.source_url
      );
      await client.query(
        `UPDATE observations
         SET adoption_stage = $1, is_vendor_content = $2
         WHERE id = $3`,
        [stage, isVendor, o.id]
      );
    }

    // 4. Deduplicate same-implementation observations per practice and recompute honest counts!
    // Observations sharing the same canonical_url or same document_id within one practice
    // are NOT double-counted as independent evidence.
    const pubPractices = await client.query<{ id: string }>(
      `SELECT id FROM practices WHERE publication_status = 'published'`
    );

    for (const { id: practiceId } of pubPractices.rows) {
      const pObs = await client.query<{
        id: string;
        document_id: string;
        canonical_url: string;
        source_id: string;
        source_family: string;
        adoption_stage: string;
        published_at: Date | null;
        practitioner_name: string | null;
        organisation_name: string | null;
      }>(
        `SELECT o.id, o.document_id, d.canonical_url, d.source_id, s.source_family,
                o.adoption_stage, o.published_at, o.practitioner_name, o.organisation_name
         FROM practice_observations po
         JOIN observations o ON o.id = po.observation_id
         JOIN documents d ON d.id = o.document_id
         JOIN sources s ON s.id = d.source_id
         WHERE po.practice_id = $1 AND o.review_status <> 'rejected'
         ORDER BY o.extraction_confidence DESC, o.published_at DESC NULLS LAST`,
        [practiceId]
      );

      // Deduplicate by canonical_url AND document_id so same underlying implementation counts once
      const seenKeys = new Map<string, string>();
      const uniqueObs: typeof pObs.rows = [];
      for (const row of pObs.rows) {
        const key = (row.canonical_url || row.document_id).toLowerCase().replace(/\/$/, "");
        if (seenKeys.has(key)) {
          // Link to duplicate_group_id of the primary observation
          await client.query(
            `UPDATE observations SET duplicate_group_id = $1 WHERE id = $2`,
            [seenKeys.get(key), row.id]
          );
          continue;
        }
        seenKeys.set(key, row.id);
        await client.query(
          `UPDATE observations SET duplicate_group_id = NULL WHERE id = $1`,
          [row.id]
        );
        uniqueObs.push(row);
      }

      const distinctSources = new Set(uniqueObs.map((r) => r.source_id)).size;
      const distinctPractitioners = new Set(
        uniqueObs.map(
          (r) => r.organisation_name || r.practitioner_name || r.canonical_url
        )
      ).size;

      const dated = uniqueObs
        .map((r) => r.published_at)
        .filter((d): d is Date => d !== null)
        .sort((a, b) => a.getTime() - b.getTime());

      let highestStage = "demonstrated";
      for (const r of uniqueObs) {
        if ((STAGE_RANK[r.adoption_stage] ?? 1) > (STAGE_RANK[highestStage] ?? 1)) {
          highestStage = r.adoption_stage;
        }
      }

      await client.query(
        `UPDATE practices
         SET observation_count = $1,
             independent_source_count = $2,
             practitioner_count = $3,
             first_observed_at = $4,
             last_observed_at = $5,
             highest_adoption_stage = $6,
             profile_version = 0,
             updated_at = NOW()
         WHERE id = $7`,
        [
          uniqueObs.length,
          distinctSources,
          distinctPractitioners,
          dated[0] ?? null,
          dated[dated.length - 1] ?? null,
          highestStage,
          practiceId,
        ]
      );
    }

    // 5. Compute strictly semantic workflow-relevant related practices using pgvector cosine similarity >= 0.45
    await client.query(`DELETE FROM practice_relationships`);
    await client.query(`
      INSERT INTO practice_relationships (from_practice_id, to_practice_id, relationship_type, strength)
      SELECT p1.id, p2.id, 'related', (1 - (p1.embedding <=> p2.embedding))::numeric(4,3)
      FROM practices p1
      JOIN LATERAL (
        SELECT p2.id, p2.embedding
        FROM practices p2
        WHERE p2.id <> p1.id
          AND p2.publication_status = 'published'
          AND p2.embedding IS NOT NULL
          AND p1.embedding IS NOT NULL
          AND (1 - (p1.embedding <=> p2.embedding)) >= 0.42
        ORDER BY p1.embedding <=> p2.embedding ASC
        LIMIT 4
      ) p2 ON TRUE
      WHERE p1.publication_status = 'published'
      ON CONFLICT DO NOTHING
    `);

    await client.query("COMMIT");
    console.log(
      `Consolidation migration complete: ${survivingCount} published canonical practices, ${mergedCount} merged (with 301 redirects), ${unpublishedCount} unpublished.`
    );
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error("Consolidation migration failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
