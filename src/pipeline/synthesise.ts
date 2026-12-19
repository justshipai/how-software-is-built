import { z } from "zod";
import { getPool } from "@/db/pool";
import { callStructuredLlm } from "./llm";

const ProfileSynthesisSchema = z.object({
  short_description: z.string().min(20).max(200),
  description: z.string().min(80).max(1600),
  what_it_changes: z.string().min(40).max(900),
  workflow: z
    .array(
      z.object({
        step: z.number().int().min(1).max(12),
        title: z.string().min(4).max(100),
        detail: z.string().min(10).max(320),
        variant: z.string().max(60).optional(),
      })
    )
    .min(2)
    .max(8),
  benefits: z
    .array(
      z.object({
        claim: z.string().min(10).max(320),
        claimType: z
          .string()
          .transform((s): "reported_outcome" | "potential_benefit" =>
            s.toLowerCase().includes("report") ? "reported_outcome" : "potential_benefit"
          ),
        supportingObservationIds: z.array(z.string()).min(1),
      })
    )
    .max(6)
    .default([]),
  limitations: z
    .array(
      z.object({
        claim: z.string().min(10).max(320),
        claimType: z
          .string()
          .transform((s): "documented_challenge" | "trade_off" =>
            s.toLowerCase().includes("trade") ? "trade_off" : "documented_challenge"
          ),
        supportingObservationIds: z.array(z.string()).min(1),
      })
    )
    .max(6)
    .default([]),
});

const SYNTHESIS_SYSTEM_PROMPT = `You are a technical editor writing neutral, evidence-grounded practice profiles for a research intelligence platform ("How software is built").

CRITICAL RULES:
1. Write in plain UK English for an informed professional audience (product managers, designers, engineers). Avoid marketing hype, SaaS jargon, or vague generalities.
2. Every claim in benefits and limitations MUST reference only the exact observation IDs provided in the input. NEVER invent outcomes, metrics, or company names.
3. Distinguish "reported_outcome" (explicitly reported in an observation) from "potential_benefit" (implied by the workflow design).
4. "description" should be 100–200 words explaining what the practice is, its purpose, and when teams use it.
5. "workflow" should describe a clear 3–6 step representative workflow derived strictly from the observations.
6. "what_it_changes" should explain which existing activities it augments, replaces, or introduces, and implications for collaboration, quality, and ownership.

Return JSON matching:
{
  "short_description": "1-sentence plain-English summary (20-200 chars)",
  "description": "100-200 word explanation",
  "what_it_changes": "What existing work this changes (40-900 chars)",
  "workflow": [{ "step": 1, "title": "...", "detail": "..." }],
  "benefits": [{ "claim": "...", "claimType": "reported_outcome" | "potential_benefit", "supportingObservationIds": ["uuid"] }],
  "limitations": [{ "claim": "...", "claimType": "documented_challenge" | "trade_off", "supportingObservationIds": ["uuid"] }]
}`;

export async function synthesisePracticeProfiles(options?: {
  limit?: number;
  minObservations?: number;
}): Promise<{ updated: number; published: number; costUsd: number }> {
  const pool = getPool();
  const limit = options?.limit ?? 40;
  const minObs = options?.minObservations ?? 1;

  // Only regenerate when profile_version = 0 or meaningful new observations have arrived
  const practicesRes = await pool.query<{
    id: string;
    name: string;
    short_description: string;
    disciplines: string[];
    observation_count: number;
  }>(
    `SELECT id, name, short_description, disciplines, observation_count
     FROM practices
     WHERE publication_status IN ('draft', 'in_review', 'published')
       AND observation_count >= $1
       AND (profile_version = 0 OR observation_count >= profile_observation_count + 2)
     ORDER BY independent_source_count DESC, observation_count DESC
     LIMIT $2`,
    [minObs, limit]
  );

  let updated = 0;
  let published = 0;
  let totalCostUsd = 0;

  const queue = [...practicesRes.rows];
  const concurrency = 4;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const p = queue.shift();
      if (!p) break;
      try {
        const obsRes = await pool.query<{
          id: string;
          candidate_name: string;
          description: string;
          method: string | null;
          inputs: string[];
          outputs: string[];
          replaces: string[];
          tools: string[];
          adoption_stage: string;
          evidence_type: string;
          reported_outcome: string | null;
          supporting_excerpt: string;
        }>(
          `SELECT o.id, o.candidate_name, o.description, o.method, o.inputs, o.outputs,
                  o.replaces, o.tools, o.adoption_stage, o.evidence_type,
                  o.reported_outcome, o.supporting_excerpt
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           WHERE po.practice_id = $1 AND o.review_status <> 'rejected'
           ORDER BY o.extraction_confidence DESC, o.published_at DESC NULLS LAST
           LIMIT 12`,
          [p.id]
        );

        if (obsRes.rows.length === 0) continue;
        const validIds = new Set(obsRes.rows.map((o) => o.id));

        const userPrompt = `Practice: ${p.name}
Disciplines: ${p.disciplines.join(", ")}
Current summary: ${p.short_description}

Supporting observations (${obsRes.rows.length}):
${obsRes.rows
  .map(
    (o) => `- Observation ID: ${o.id}
  Candidate: ${o.candidate_name}
  Description: ${o.description}
  Method: ${o.method ?? "—"}
  Inputs: ${o.inputs.join(", ") || "—"} | Outputs: ${o.outputs.join(", ") || "—"} | Replaces: ${o.replaces.join(", ") || "—"}
  Tools: ${o.tools.join(", ") || "—"}
  Adoption stage: ${o.adoption_stage} (${o.evidence_type})
  Reported outcome: ${o.reported_outcome ?? "None reported"}
  Excerpt: "${o.supporting_excerpt}"`
  )
  .join("\n\n")}`;

        const res = await callStructuredLlm({
          tier: "fast",
          operation: "synthesis",
          systemPrompt: SYNTHESIS_SYSTEM_PROMPT,
          userPrompt,
          schema: ProfileSynthesisSchema,
        });
        totalCostUsd += res.costUsd;

        const cleanBenefits = res.data.benefits
          .map((b) => ({
            ...b,
            supportingObservationIds: b.supportingObservationIds.filter((id) =>
              validIds.has(id)
            ),
          }))
          .filter((b) => b.supportingObservationIds.length > 0);

        const cleanLimitations = res.data.limitations
          .map((l) => ({
            ...l,
            supportingObservationIds: l.supportingObservationIds.filter((id) =>
              validIds.has(id)
            ),
          }))
          .filter((l) => l.supportingObservationIds.length > 0);

        await pool.query(
          `UPDATE practices
           SET short_description = $1,
               description = $2,
               what_it_changes = $3,
               workflow = $4,
               benefits = $5,
               limitations = $6,
               profile_version = profile_version + 1,
               profile_observation_count = observation_count,
               publication_status = 'published',
               updated_at = NOW()
           WHERE id = $7`,
          [
            res.data.short_description.trim(),
            res.data.description.trim(),
            res.data.what_it_changes.trim(),
            JSON.stringify(res.data.workflow),
            JSON.stringify(cleanBenefits),
            JSON.stringify(cleanLimitations),
            p.id,
          ]
        );
        updated++;
        published++;
      } catch (err) {
        console.error(
          `Synthesis error on practice ${p.id} (${p.name}):`,
          err instanceof Error ? err.message : err
        );
      }
    }
  });
  await Promise.all(workers);

  return { updated, published, costUsd: totalCostUsd };
}
