/**
 * Independent discovery evaluation script.
 * Measures separately:
 * 1. Recall against the supplied Grok benchmark (43 items)
 * 2. Recall against the frozen held-out benchmark (20 items)
 * 3. Newly discovered practices outside both benchmarks
 */
import fs from "node:fs";
import path from "node:path";
import { closePool, query } from "@/db/pool";

const GROK_ITEMS: Array<{ name: string; discipline: string; keywords: string[] }> = [
  { name: "Vibe coding", discipline: "engineering", keywords: ["vibe coding", "natural language coding"] },
  { name: "Agentic multi-file editing", discipline: "engineering", keywords: ["multi-file", "agentic", "coding agent"] },
  { name: "Spec-driven development (SDD)", discipline: "engineering", keywords: ["spec-driven", "spec driven"] },
  { name: "Plan-first workflows", discipline: "engineering", keywords: ["plan-first", "plan first", "planning before code"] },
  { name: "Background / cloud agents opening PRs", discipline: "engineering", keywords: ["background agent", "cloud agent", "delegate task", "task tracker", "persistent ai agent", "software factor"] },
  { name: "Rules and steering files", discipline: "engineering", keywords: ["context store", "context engineering", "context window", "context delivery", "steering"] },
  { name: "MCP-connected agents", discipline: "engineering", keywords: ["mcp", "task tracker", "embed product ui", "cli", "messaging"] },
  { name: "Multi-agent / parallel orchestration", discipline: "engineering", keywords: ["parallel", "multi-agent", "worktree", "coordinate multi-agent"] },
  { name: "Test-driven agent loops", discipline: "engineering", keywords: ["test-driven", "test suite", "generate test"] },
  { name: "AI-assisted code review", discipline: "engineering", keywords: ["pull request", "code review"] },
  { name: "Large-scale refactoring and migrations", discipline: "engineering", keywords: ["refactoring", "code cleanup", "across repositories", "strangler"] },
  { name: "Diagnostic artifacts and temporary UIs", discipline: "engineering", keywords: ["diagnostic", "instant browser preview", "visual qa"] },
  { name: "Hooks and automated guardrails", discipline: "engineering", keywords: ["guardrail", "approval gate", "lint and validate", "agent permission", "ci pipeline"] },
  { name: "Context management for long sessions", discipline: "engineering", keywords: ["context window", "context engineering", "context delivery"] },
  { name: "Pair programming in terminal/CLI", discipline: "engineering", keywords: ["use cli", "real-time", "collaborative real-time"] },
  { name: "PRD / user story / AC drafting", discipline: "product", keywords: ["generate prd", "prd"] },
  { name: "Spec-to-working-prototype in hours", discipline: "product", keywords: ["prototype with production", "enhanced prototyping", "prototype live"] },
  { name: "Research synthesis", discipline: "product", keywords: ["synthesise customer", "customer insight", "feedback theme"] },
  { name: "Building internal tools themselves", discipline: "product", keywords: ["internal tool", "non-engineers contributing"] },
  { name: "Continuous prototype review", discipline: "product", keywords: ["prototype testing", "prototype live"] },
  { name: "AI as thought partner", discipline: "product", keywords: ["thought partner", "discovery workshop", "assumption test"] },
  { name: "Golden evaluation sets", discipline: "product", keywords: ["eval dataset", "eval rubric", "evaluation pipeline", "continuous evaluation"] },
  { name: "Living / dynamic specs", discipline: "product", keywords: ["documentation synchronisation", "spec-driven", "knowledge base"] },
  { name: "Backlog triage and prioritization", discipline: "product", keywords: ["triage customer", "prioritise", "opportunity"] },
  { name: "Competitor and market monitoring", discipline: "product", keywords: ["competitive research"] },
  { name: "Synthetic interviews or rehearsals", discipline: "product", keywords: ["ai-led customer interview", "synthetic"] },
  { name: "Prompt-to-UI generation", discipline: "design", keywords: ["generate ui", "design tool", "design files"] },
  { name: "Multiple variation exploration", discipline: "design", keywords: ["guide ai-generated design", "variation"] },
  { name: "Design-to-code pipelines", discipline: "design", keywords: ["figma", "design token", "generate ui from design"] },
  { name: "Clickable / interactive prototypes from prompts", discipline: "design", keywords: ["enhanced prototyping", "prototype with production", "design systems in prototypes"] },
  { name: "Component scaffolds aligned to design systems", discipline: "design", keywords: ["design system", "design token", "storybook"] },
  { name: "Designers editing production code", discipline: "design", keywords: ["non-engineers contributing", "production code"] },
  { name: "No-Figma / reduced-handoff flows", discipline: "design", keywords: ["prototype with production", "design systems in prototypes", "no-figma"] },
  { name: "Smaller T-shaped teams", discipline: "cross_functional", keywords: ["t-shaped", "ai-human collaboration", "non-engineers"] },
  { name: "Continuous experimentation loops", discipline: "cross_functional", keywords: ["continuous iteration", "demand and assumption", "builder experiments"] },
  { name: "Verification-first scaling", discipline: "cross_functional", keywords: ["verification loop", "verify ai-generated", "human approval gate", "human-in-the-loop"] },
  { name: "End-to-end agent flows", discipline: "cross_functional", keywords: ["chain agents", "agentic workflow", "agentic execution loop"] },
  { name: "Shared context workspaces", discipline: "cross_functional", keywords: ["shared context", "knowledge base"] },
  { name: "Agent / software factories", discipline: "cross_functional", keywords: ["software factories", "agent harness"] },
  { name: "PM/designer production-adjacent code", discipline: "cross_functional", keywords: ["non-engineers contributing"] },
  { name: "Automated release notes and updates", discipline: "cross_functional", keywords: ["changelogs", "release notes", "documentation synchronisation"] },
  { name: "Security and performance agent passes", discipline: "cross_functional", keywords: ["vulnerability", "security", "red-teaming", "optimise model inference"] },
  { name: "Self-improving agent systems", discipline: "cross_functional", keywords: ["feedback loop", "evaluate ai agent", "continuous evaluation"] },
];

async function main() {
  const heldOutPath = path.resolve(process.cwd(), "tests/fixtures/held-out-benchmark.json");
  const heldOut = JSON.parse(fs.readFileSync(heldOutPath, "utf-8")) as {
    practices: Array<{ id: string; name: string; discipline: string; isAi: boolean; keywords: string[] }>;
  };

  const pracRes = await query<{
    name: string;
    short_description: string;
    description: string;
    disciplines: string[];
    observation_count: number;
  }>(
    `SELECT name, short_description, description, disciplines, observation_count
     FROM practices WHERE publication_status = 'published' ORDER BY name ASC`
  );
  const allPractices = pracRes.rows;

  const docsTextRes = await query<{ text: string }>(
    `SELECT lower(title || ' ' || left(content_text, 4000)) AS text FROM documents`
  );
  const obsNamesRes = await query<{ candidate_name: string }>(
    `SELECT lower(candidate_name) AS candidate_name FROM observations WHERE review_status <> 'rejected'`
  );

  const pracTexts = allPractices.map((p) => ({
    name: p.name,
    hay: `${p.name} ${p.short_description} ${p.description}`.toLowerCase(),
  }));

  function matchScore(keywords: string[]) {
    const matchedPracs = pracTexts.filter((p) =>
      keywords.some((kw) => p.hay.includes(kw.toLowerCase()))
    );
    const matchedObs = obsNamesRes.rows.filter((o) =>
      keywords.some((kw) => o.candidate_name.includes(kw.toLowerCase()))
    ).length;
    const matchedDocs = docsTextRes.rows.filter((d) =>
      keywords.some((kw) => d.text.includes(kw.toLowerCase()))
    ).length;
    return {
      covered: matchedPracs.length > 0,
      practiceMatches: matchedPracs.map((m) => m.name).slice(0, 3),
      obsMatches: matchedObs,
      docMatches: matchedDocs,
    };
  }

  let grokCovered = 0;
  let grokObsOnly = 0;
  const grokMissing: string[] = [];
  for (const item of GROK_ITEMS) {
    const m = matchScore(item.keywords);
    if (m.covered) grokCovered++;
    else if (m.obsMatches > 0) grokObsOnly++;
    else grokMissing.push(`${item.name} (${item.discipline}, docs=${m.docMatches})`);
  }

  let hoCovered = 0;
  let hoObsOnly = 0;
  const hoRows: string[] = [];
  for (const item of heldOut.practices) {
    const m = matchScore(item.keywords);
    if (m.covered) hoCovered++;
    else if (m.obsMatches > 0) hoObsOnly++;
    hoRows.push(
      `  [${m.covered ? "COV" : m.obsMatches > 0 ? "OBS" : "ABS"}] ${item.name.padEnd(46)} | ${item.discipline.padEnd(16)} | obs=${String(m.obsMatches).padStart(3)} docs=${String(m.docMatches).padStart(3)}${m.practiceMatches.length ? ` -> ${m.practiceMatches[0]}` : ""}`
    );
  }

  // Practices genuinely outside both Grok and held-out benchmarks
  const allBenchKw = [
    ...GROK_ITEMS.flatMap((g) => g.keywords),
    ...heldOut.practices.flatMap((h) => h.keywords),
  ].map((k) => k.toLowerCase());

  const novelPractices = allPractices.filter(
    (p) =>
      !allBenchKw.some((kw) =>
        `${p.name} ${p.short_description}`.toLowerCase().includes(kw)
      )
  );

  console.log("=== BENCHMARK EVALUATION REPORT ===");
  console.log(`Total published canonical practices: ${allPractices.length}`);
  console.log(`\n1. Grok benchmark (${GROK_ITEMS.length} items):`);
  console.log(`   Practice-level covered: ${grokCovered}/${GROK_ITEMS.length} (${((grokCovered / GROK_ITEMS.length) * 100).toFixed(1)}%)`);
  console.log(`   In observations only:   ${grokObsOnly}`);
  console.log(`   Absent:                 ${grokMissing.length}`);
  if (grokMissing.length > 0) {
    console.log("   Missing:", grokMissing.join("; "));
  }

  console.log(`\n2. Frozen held-out benchmark (${heldOut.practices.length} items, NEVER exposed to discovery):`);
  console.log(`   Practice-level covered: ${hoCovered}/${heldOut.practices.length} (${((hoCovered / heldOut.practices.length) * 100).toFixed(1)}%)`);
  console.log(`   In observations only:   ${hoObsOnly}`);
  console.log(`   Absent:                 ${heldOut.practices.length - hoCovered - hoObsOnly}`);
  console.log(hoRows.join("\n"));

  console.log(`\n3. Genuinely novel practices outside both benchmarks: ${novelPractices.length}`);
  for (const p of novelPractices.slice(0, 20)) {
    console.log(`   - ${p.name} [${p.disciplines.join("/")}] (${p.observation_count} obs)`);
  }
}

main()
  .catch((err) => {
    console.error("Eval failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
