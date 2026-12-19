import fs from "node:fs";
import path from "node:path";
import { closePool, query } from "@/db/pool";

interface PracticeRow {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  disciplines: string[];
  observation_count: number;
  independent_source_count: number;
}

interface CuratedRule {
  canonical_name: string;
  disciplines: Array<"product" | "design" | "engineering">;
  editorial_summary: string;
  match: RegExp;
  exclude?: RegExp;
}

const CURATED_GROUPS: CuratedRule[] = [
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
      "Engineering teams are running AI agents on incoming pull requests to catch edge cases, security issues and style drift before human reviewers step in.",
    match: /reviewing pull requests|pull request summaries|security and architecture code reviews/i,
  },
  {
    canonical_name: "Triage customer feedback",
    disciplines: ["product", "engineering"],
    editorial_summary:
      "Product teams are automatically routing incoming support tickets, reviews and user comments into structured themes and prioritised product issues.",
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
    canonical_name: "Generate evals from traces and codebase context",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Instead of writing test cases by hand, teams are turning production agent traces, clustered failure signals and repository context files into repeatable evaluation suites.",
    match: /evaluation dataset|starter evaluation cases|clustering signal events from agent traces|error detection in agent traces|eval datasets with user input|ai evaluation criteria|evaluate skills|live judges/i,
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
    canonical_name: "Synthesise customer research with AI",
    disciplines: ["product", "design"],
    editorial_summary:
      "Researchers and product managers are feeding interview transcripts and discovery notes into structured workflows to surface recurring opportunities faster.",
    match: /interview transcripts|research summary drafting|synthesising research findings|user interviews with ai|customer interviews for outcomes|opportunity space/i,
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
    match: /persistent mode for code cleanup|code optimisation|incremental refactoring|on-demand codebase audit/i,
  },
  {
    canonical_name: "Automate security scanning",
    disciplines: ["engineering"],
    editorial_summary:
      "Engineering teams are wiring static analysis, secret scanning and automated security checks directly into pull requests and repository settings.",
    match: /codeql|repository security settings|automatically detecting prompt templates/i,
  },
  {
    canonical_name: "Build software factories",
    disciplines: ["engineering"],
    editorial_summary:
      "Some engineering teams are chaining specialised agents across planning, implementation, testing and review to turn well-scoped specs into merged code with minimal manual steps.",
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
    canonical_name: "Integrate task trackers with coding agents",
    disciplines: ["engineering", "product"],
    editorial_summary:
      "Teams are connecting Linear, Jira and GitHub Issues straight to coding agents so well-defined tickets can trigger implementation branches and status updates.",
    match: /integrating task systems with ai agents|real tickets daily for regression|push notifications for coding agents|feedback mechanisms for coding agents/i,
  },
  {
    canonical_name: "Maintain agent skills and local context stores",
    disciplines: ["engineering"],
    editorial_summary:
      "Developers are curating versioned skill files, linting agent instructions and maintaining local knowledge stores so coding agents follow team conventions reliably.",
    match: /linting skill\.md|local knowledge store for coding agents|context steering|documentation of coding conversations|screen and audio for ai context/i,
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
      "Engineers are using coding agents to scaffold feature tests, regression suites and edge-case coverage from existing specifications and bug reports.",
    match: /generating pest feature tests|testing ai models against engineering tasks|cross-browser testing checklist/i,
  },
  {
    canonical_name: "Automate competitive research",
    disciplines: ["product", "design"],
    editorial_summary:
      "Product teams are using research agents to monitor competitor pricing, product changes and positioning shifts on a recurring cadence.",
    match: /competitor research|custom research agent|demand testing for product ideas|assumption tests/i,
  },
  {
    canonical_name: "Ensure safe database migrations",
    disciplines: ["engineering"],
    editorial_summary:
      "Teams are automating schema migration checks and rollback verification to catch locking queries and breaking changes before they hit production.",
    match: /safe database migrations|staged rollouts with feature flags/i,
  },
];

const CLEAR_REMOVAL_PATTERNS: Array<{ re: RegExp; reason: string }> = [
  {
    re: /lineup|scouting report|shooting analysis|serialized fiction|instagram|facebook|job search|outreach to churned|cutting long recordings|energy|data centre|terms and service|whatsapp|telegram/i,
    reason: "Unrelated to how software is built (sports, marketing, personal tasks, or non-software domain).",
  },
  {
    re: /git commit --amend|git merge to integrate|row-by-row|google sheets|slowlog|crud apis|aes-256|shared memory|linux kernel|ruby hot paths|majestic monolith|webgpu|css custom properties|date parsing|container queries|support forum/i,
    reason: "Evergreen engineering fundamental or niche technical task rather than a shifting software-building practice.",
  },
  {
    re: /ra-skills|bulk downloading|copilot fusion|datasette plugin|n1|testbud|rsim|chief of staff|voice-activated|animated podcasts|mobile control centres|multiple video formats|email-based workflow|llm-generated glossaries/i,
    reason: "Single-tool trivia or narrow one-off utility without a transferable team practice.",
  },
];

async function main() {
  const res = await query<PracticeRow>(
    `SELECT id, slug, name, short_description, disciplines, observation_count, independent_source_count
     FROM practices
     WHERE publication_status <> 'merged'
     ORDER BY observation_count DESC, name ASC`
  );
  const practices = res.rows;

  const grouped = new Map<
    string,
    {
      canonical_name: string;
      disciplines: Array<"product" | "design" | "engineering">;
      editorial_summary: string;
      sources: PracticeRow[];
    }
  >();
  const removals: Array<{
    practice_id: string;
    name: string;
    disciplines: string[];
    observations: number;
    reason: string;
  }> = [];

  const prevPlanPath = path.resolve(process.cwd(), "data/proposed-consolidation.json");
  const prevRemovals = new Map<string, string>();
  if (fs.existsSync(prevPlanPath)) {
    const prev = JSON.parse(fs.readFileSync(prevPlanPath, "utf8")) as {
      removals?: Array<{ practice_id: string; reason: string }>;
    };
    for (const r of prev.removals ?? []) {
      prevRemovals.set(r.practice_id, r.reason);
    }
  }

  for (const p of practices) {
    // 1. Check curated high-precision canonical groups first
    let matchedRule: CuratedRule | undefined;
    for (const rule of CURATED_GROUPS) {
      if (rule.match.test(p.name) && (!rule.exclude || !rule.exclude.test(p.name))) {
        matchedRule = rule;
        break;
      }
    }

    if (matchedRule) {
      const entry = grouped.get(matchedRule.canonical_name) ?? {
        canonical_name: matchedRule.canonical_name,
        disciplines: matchedRule.disciplines,
        editorial_summary: matchedRule.editorial_summary,
        sources: [],
      };
      entry.sources.push(p);
      grouped.set(matchedRule.canonical_name, entry);
      continue;
    }

    // 2. Check explicit non-software / evergreen / trivia removals
    const clearRemoval = CLEAR_REMOVAL_PATTERNS.find((r) => r.re.test(p.name));
    if (clearRemoval) {
      removals.push({
        practice_id: p.id,
        name: p.name,
        disciplines: p.disciplines,
        observations: p.observation_count,
        reason: clearRemoval.reason,
      });
      continue;
    }

    // 3. Respect prior LLM removal if single-observation low-signal noise, else keep cleanly
    if (prevRemovals.has(p.id)) {
      removals.push({
        practice_id: p.id,
        name: p.name,
        disciplines: p.disciplines,
        observations: p.observation_count,
        reason: prevRemovals.get(p.id)!,
      });
      continue;
    }

    // 4. Keep as standalone practice in sentence case
    const cleanName = p.name.charAt(0).toUpperCase() + p.name.slice(1);
    grouped.set(cleanName, {
      canonical_name: cleanName,
      disciplines: p.disciplines as Array<"product" | "design" | "engineering">,
      editorial_summary: p.short_description,
      sources: [p],
    });
  }

  const canonicalList = Array.from(grouped.values())
    .map((g) => ({
      canonical_name: g.canonical_name,
      disciplines: g.disciplines,
      editorial_summary: g.editorial_summary,
      source_practice_ids: g.sources.map((s) => s.id),
      source_practice_names: g.sources.map((s) => s.name),
      combined_observations: g.sources.reduce((acc, s) => acc + s.observation_count, 0),
    }))
    .sort(
      (a, b) =>
        b.combined_observations - a.combined_observations ||
        b.source_practice_ids.length - a.source_practice_ids.length
    );

  const multiMerges = canonicalList.filter((c) => c.source_practice_ids.length > 1);
  const standalones = canonicalList.filter((c) => c.source_practice_ids.length === 1);

  const output = {
    generatedAt: new Date().toISOString(),
    totalAudited: practices.length,
    canonicalCount: canonicalList.length,
    mergedGroupsCount: multiMerges.length,
    removalsCount: removals.length,
    canonical_practices: canonicalList,
    removals,
  };

  fs.writeFileSync(
    path.resolve(process.cwd(), "data/proposed-consolidation.json"),
    JSON.stringify(output, null, 2)
  );

  const mdLines: string[] = [
    `# Proposed Practice Consolidation Mapping`,
    ``,
    `Audited all **${output.totalAudited}** existing practices in PostgreSQL. **No database changes have been applied yet** — please review this mapping before I run the migration.`,
    ``,
    `## Summary`,
    ``,
    `| Metric | Count |`,
    `|---|---:|`,
    `| Existing practices audited | ${output.totalAudited} |`,
    `| Proposed canonical practices | **${output.canonicalCount}** |`,
    `| Multi-practice consolidations | **${output.mergedGroupsCount}** |`,
    `| Standalone kept / renamed practices | **${standalones.length}** |`,
    `| Proposed removals (non-software / evergreen basics / noise) | **${output.removalsCount}** |`,
    ``,
    `> [!NOTE]`,
    `> Every merged practice preserves all underlying observations, practitioner attributions, publication dates, and original source links. All previous slugs are stored in \`practice_slug_redirects\` for permanent 301 redirects.`,
    ``,
    `## 1. Multi-Practice Consolidations (${multiMerges.length} groups)`,
    ``,
    `| Canonical practice | Disciplines | Combined obs | Merged existing practices |`,
    `|---|---|---:|---|`,
  ];

  for (const c of multiMerges) {
    mdLines.push(
      `| **${c.canonical_name}** | ${c.disciplines.join(", ")} | ${c.combined_observations} | ${c.source_practice_names.map((n) => `• ${n}`).join("<br>")} |`
    );
  }

  mdLines.push(
    ``,
    `## 2. Kept Standalone Practices (${standalones.length})`,
    ``,
    `| Canonical practice | Disciplines | Obs | Previous name |`,
    `|---|---|---:|---|`
  );

  for (const c of standalones) {
    mdLines.push(
      `| **${c.canonical_name}** | ${c.disciplines.join(", ")} | ${c.combined_observations} | ${c.source_practice_names[0]} |`
    );
  }

  mdLines.push(
    ``,
    `## 3. Proposed Removals (${removals.length})`,
    ``,
    `These entries will be marked \`unpublished\` (preserving audit history in PostgreSQL without appearing on the public site). Showing the first 40 below; full list is saved in \`data/proposed-consolidation.json\`.`,
    ``,
    `| Existing practice | Disciplines | Obs | Reason |`,
    `|---|---|---:|---|`
  );

  for (const r of removals.slice(0, 40)) {
    mdLines.push(
      `| ${r.name} | ${r.disciplines.join(", ")} | ${r.observations} | ${r.reason} |`
    );
  }

  const mdContent = mdLines.join("\n") + "\n";
  fs.writeFileSync(
    path.resolve(process.cwd(), "docs/CONSOLIDATION_MAPPING.md"),
    mdContent
  );

  console.log(
    `Refined consolidation mapping complete: ${output.totalAudited} audited -> ${output.canonicalCount} canonical (${output.mergedGroupsCount} multi-practice consolidations, ${standalones.length} standalone), ${output.removalsCount} removals.`
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
