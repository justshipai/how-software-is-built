import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { closePool, query } from "@/db/pool";
import { callStructuredLlm } from "@/pipeline/llm";

const ConsolidationPlanSchema = z.object({
  canonical_practices: z.array(
    z.object({
      canonical_name: z.string().min(4).max(100),
      disciplines: z.array(z.enum(["product", "design", "engineering"])).min(1).max(3),
      editorial_summary: z.string().min(15).max(260),
      source_practice_ids: z.array(z.string().uuid()).min(1),
      rationale: z.string().min(5).max(300),
    })
  ),
  removals: z.array(
    z.object({
      practice_id: z.string().uuid(),
      reason: z.string().min(5).max(240),
    })
  ),
});

type ConsolidationPlan = z.infer<typeof ConsolidationPlanSchema>;

const SYSTEM_PROMPT = `You are the lead editorial strategist for Builder Trends, an intelligence publication tracking how software is being built across product management, design, and engineering.

You are auditing an initial corpus of extracted practices. Many entries are overly tool-specific, duplicated under different phrasings, evergreen software basics, or irrelevant non-software tasks.

YOUR TASK:
Assign EVERY input practice_id to EITHER:
1. A canonical practice in \`canonical_practices\` (merging overlapping or tool-specific practices together), OR
2. \`removals\` if it is NOT meaningfully relevant to changing software development practices.

RULES FOR CANONICAL PRACTICES:
1. Tool-independent activity names in UK English, sentence case, concise and natural (3–7 words).
   Follow these exact conventions:
   - "Triage customer feedback" (NOT "Triage customer feedback using n8n and TypeSafe AI")
   - "Review pull requests with AI" (NOT "Reviewing pull requests with AI agents")
   - "Run coding agents in parallel" (NOT "Running AI coding agents in parallel using Git worktrees")
   - "Extract design tokens" (NOT "Extracting design tokens from Figma Make files")
   - "Build software factories" (NOT "Building Software Factories with Copilot SDK")
   - "Automate code cleanup" (NOT "Using Persistent Mode for code cleanup")
   - "Automate security scanning" (NOT "Using GitHub Actions for CodeQL analysis")
2. Do NOT over-generalise! Keep genuinely distinctive practices separate (e.g. "Generate evals from production traces", "Prototype with production components", "Generate synthetic research participants", "Use eval rubrics in PRDs", "Prototype live in meetings", "Audit designs for accessibility", "Embed product UI in AI assistants", "Create product videos from changelogs").
3. Editorial voice for \`editorial_summary\`: plain UK English, sentence case, short sentences, NO em dashes, NO corporate jargon ("enhance workflow efficiency", "streamline"). Say specifically what practitioners are doing and why it is interesting.

RULES FOR REMOVALS:
Remove ONLY practices that clearly fail relevance:
- Unrelated to building software (e.g. sports analytics, basketball shooting, social media marketing, personal job searching, personal finance, HR/recruiting).
- Basic evergreen commands/fundamentals that predate modern practice shifts (e.g. "git commit --amend", "git merge", basic SQL queries).
- Pure single-tool trivia or marketing copy with no transferable software-building workflow.

Keep ALL genuine, interesting emerging practices across product management, design, and engineering — consolidating tool-specific variants under clean, tool-independent canonical names.

CRITICAL: Every single input \`id\` MUST appear in either one \`canonical_practices[].source_practice_ids\` OR in \`removals[].practice_id\`. Do not invent UUIDs.

Return strictly valid JSON matching:
{
  "canonical_practices": [
    {
      "canonical_name": "...",
      "disciplines": ["product" | "design" | "engineering"],
      "editorial_summary": "...",
      "source_practice_ids": ["uuid", ...],
      "rationale": "..."
    }
  ],
  "removals": [
    {
      "practice_id": "uuid",
      "reason": "..."
    }
  ]
}`;

async function main() {
  const res = await query<{
    id: string;
    slug: string;
    name: string;
    short_description: string;
    disciplines: string[];
    observation_count: number;
    independent_source_count: number;
  }>(
    `SELECT id, slug, name, short_description, disciplines, observation_count, independent_source_count
     FROM practices
     WHERE publication_status <> 'merged'
     ORDER BY observation_count DESC, name ASC`
  );

  const practices = res.rows;
  console.log(`Auditing ${practices.length} existing practices...`);

  // Process in batches of 50 so every practice receives careful editorial judgement within timeout limits
  const batchSize = 50;
  const batches: Array<typeof practices> = [];
  for (let i = 0; i < practices.length; i += batchSize) {
    batches.push(practices.slice(i, i + batchSize));
  }

  const mergedCanonical = new Map<
    string,
    {
      canonical_name: string;
      disciplines: Set<"product" | "design" | "engineering">;
      editorial_summary: string;
      source_practice_ids: Set<string>;
      rationales: string[];
    }
  >();
  const allRemovals: Array<{ practice_id: string; reason: string }> = [];
  const validIdSet = new Set(practices.map((p) => p.id));

  for (let i = 0; i < batches.length; i++) {
    const batch = batches[i];
    console.log(`Running strong-model audit on batch ${i + 1}/${batches.length} (${batch.length} practices)...`);
    const prompt = `Audit these ${batch.length} existing practices:\n\n${batch
      .map(
        (p) =>
          `id=${p.id} | obs=${p.observation_count} | src=${p.independent_source_count} | disc=${p.disciplines.join(",")} | name="${p.name}" | desc="${p.short_description.slice(0, 140)}"`
      )
      .join("\n")}`;

    const result = await callStructuredLlm({
      tier: "strong",
      operation: "resolution",
      systemPrompt: SYSTEM_PROMPT,
      userPrompt: prompt,
      schema: ConsolidationPlanSchema,
    });

    console.log(
      `Batch ${i + 1} complete: ${result.data.canonical_practices.length} canonical groups, ${result.data.removals.length} removals ($${result.costUsd.toFixed(4)})`
    );

    for (const cp of result.data.canonical_practices) {
      const key = cp.canonical_name.trim().toLowerCase();
      const existing = mergedCanonical.get(key);
      const validIds = cp.source_practice_ids.filter((id) => validIdSet.has(id));
      if (validIds.length === 0) continue;
      if (existing) {
        for (const d of cp.disciplines) existing.disciplines.add(d);
        for (const id of validIds) existing.source_practice_ids.add(id);
        existing.rationales.push(cp.rationale);
      } else {
        mergedCanonical.set(key, {
          canonical_name: cp.canonical_name.trim(),
          disciplines: new Set(cp.disciplines),
          editorial_summary: cp.editorial_summary.trim(),
          source_practice_ids: new Set(validIds),
          rationales: [cp.rationale],
        });
      }
    }

    for (const r of result.data.removals) {
      if (validIdSet.has(r.practice_id)) {
        allRemovals.push(r);
      }
    }
  }

  // Ensure no practice ID is accidentally in both or omitted
  const practiceById = new Map(practices.map((p) => [p.id, p]));
  const assigned = new Set<string>();
  const canonicalList = Array.from(mergedCanonical.values()).map((c) => {
    const ids = Array.from(c.source_practice_ids).filter((id) => {
      if (assigned.has(id)) return false;
      assigned.add(id);
      return true;
    });
    const totalObs = ids.reduce(
      (sum, id) => sum + (practiceById.get(id)?.observation_count ?? 0),
      0
    );
    return {
      canonical_name: c.canonical_name,
      disciplines: Array.from(c.disciplines),
      editorial_summary: c.editorial_summary,
      source_practice_ids: ids,
      source_practice_names: ids.map((id) => practiceById.get(id)?.name ?? id),
      combined_observations: totalObs,
      rationale: c.rationales[0] ?? "",
    };
  }).filter((c) => c.source_practice_ids.length > 0)
    .sort((a, b) => b.combined_observations - a.combined_observations || b.source_practice_ids.length - a.source_practice_ids.length);

  const removalsClean = allRemovals
    .filter((r) => {
      if (assigned.has(r.practice_id)) return false;
      assigned.add(r.practice_id);
      return true;
    })
    .map((r) => ({
      practice_id: r.practice_id,
      name: practiceById.get(r.practice_id)?.name ?? r.practice_id,
      disciplines: practiceById.get(r.practice_id)?.disciplines ?? [],
      observations: practiceById.get(r.practice_id)?.observation_count ?? 0,
      reason: r.reason,
    }));

  // Any unassigned practices (if LLM missed any) are explicitly listed for review
  const unassigned = practices
    .filter((p) => !assigned.has(p.id))
    .map((p) => ({
      practice_id: p.id,
      name: p.name,
      disciplines: p.disciplines,
      observations: p.observation_count,
    }));

  const output = {
    generatedAt: new Date().toISOString(),
    totalAudited: practices.length,
    canonicalCount: canonicalList.length,
    mergedGroupsCount: canonicalList.filter((c) => c.source_practice_ids.length > 1).length,
    removalsCount: removalsClean.length,
    unassignedCount: unassigned.length,
    canonical_practices: canonicalList,
    removals: removalsClean,
    unassigned,
  };

  fs.mkdirSync(path.resolve(process.cwd(), "data"), { recursive: true });
  fs.writeFileSync(
    path.resolve(process.cwd(), "data/proposed-consolidation.json"),
    JSON.stringify(output, null, 2)
  );

  // Build readable Markdown report for editorial review
  const mdLines: string[] = [
    `# Proposed Practice Consolidation Mapping`,
    ``,
    `Audited **${output.totalAudited}** existing practices in PostgreSQL (zero database changes have been applied yet).`,
    ``,
    `## Summary`,
    ``,
    `| Metric | Count |`,
    `|---|---:|`,
    `| Practices audited | ${output.totalAudited} |`,
    `| Proposed canonical practices | **${output.canonicalCount}** |`,
    `| Multi-practice merges | **${output.mergedGroupsCount}** |`,
    `| Proposed removals (irrelevant / evergreen / noise) | **${output.removalsCount}** |`,
    `| Unassigned (needs manual check) | ${output.unassignedCount} |`,
    ``,
    `## 1. Multi-Practice Consolidations (${output.mergedGroupsCount} groups)`,
    ``,
    `Old slugs for every merged practice will be preserved via permanent 301 redirects in \`practice_slug_redirects\`. All legitimate observations, attributions, dates, and original source links are preserved.`,
    ``,
    `| Proposed canonical practice | Disciplines | Obs | Merged existing practices |`,
    `|---|---|---:|---|`,
  ];

  for (const c of canonicalList.filter((x) => x.source_practice_ids.length > 1)) {
    mdLines.push(
      `| **${c.canonical_name}** | ${c.disciplines.join(", ")} | ${c.combined_observations} | ${c.source_practice_names.map((n) => `• ${n}`).join("<br>")} |`
    );
  }

  mdLines.push(
    ``,
    `## 2. Kept & Renamed Standalone Practices (${canonicalList.filter((x) => x.source_practice_ids.length === 1).length})`,
    ``,
    `| Proposed canonical practice | Disciplines | Obs | Previous name |`,
    `|---|---|---:|---|`
  );

  for (const c of canonicalList.filter((x) => x.source_practice_ids.length === 1)) {
    mdLines.push(
      `| **${c.canonical_name}** | ${c.disciplines.join(", ")} | ${c.combined_observations} | ${c.source_practice_names[0]} |`
    );
  }

  mdLines.push(
    ``,
    `## 3. Proposed Removals (${removalsClean.length})`,
    ``,
    `Practices that are unrelated to software development, baseline evergreen commands, or fail the editorial relevance bar:`,
    ``,
    `| Existing practice | Disciplines | Obs | Reason for removal |`,
    `|---|---|---:|---|`
  );

  for (const r of removalsClean) {
    mdLines.push(
      `| ${r.name} | ${r.disciplines.join(", ")} | ${r.observations} | ${r.reason} |`
    );
  }

  if (unassigned.length > 0) {
    mdLines.push(
      ``,
      `## 4. Unassigned (${unassigned.length})`,
      ``,
      ...unassigned.map((u) => `- ${u.name} (${u.disciplines.join(", ")}, ${u.observations} obs)`)
    );
  }

  const mdContent = mdLines.join("\n") + "\n";
  fs.writeFileSync(
    path.resolve(process.cwd(), "docs/CONSOLIDATION_MAPPING.md"),
    mdContent
  );

  console.log(
    `\nProposed consolidation mapping written to:\n  - data/proposed-consolidation.json\n  - docs/CONSOLIDATION_MAPPING.md\nSummary: ${output.totalAudited} audited -> ${output.canonicalCount} canonical (${output.mergedGroupsCount} multi-practice merges), ${output.removalsCount} removals, ${output.unassignedCount} unassigned.`
  );
}

main()
  .catch((err) => {
    console.error("Consolidation proposal failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
