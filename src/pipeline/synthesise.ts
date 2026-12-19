import { z } from "zod";
import { getPool } from "@/db/pool";
import { callStructuredLlm } from "./llm";

const AnalystSynthesisSchema = z.object({
  short_description: z.string().min(20).max(220),
  description: z.string().min(60).max(1100),
  what_were_learning: z.string().max(1100).nullable().optional().default(null),
  insight_claims: z
    .array(
      z.object({
        insight: z.string().min(20).max(320),
        supporting_observation_ids: z.array(z.string().uuid()).min(1),
      })
    )
    .max(4)
    .default([]),
  workflow_shift: z
    .object({
      traditional: z.string().min(15).max(180),
      emerging: z.string().min(15).max(180),
    })
    .nullable()
    .optional()
    .default(null),
  examples: z
    .array(
      z.object({
        observation_id: z.string().uuid(),
        headline: z.string().min(8).max(120),
        what_they_did: z.string().min(20).max(420),
      })
    )
    .default([]),
});

const ANALYST_SYSTEM_PROMPT = `You are a sharp, sceptical industry analyst writing for Builder Trends, an intelligence publication for experienced product managers, designers and software engineers.

EDITORIAL STANDARD (CRITICAL):
- Write in plain UK English, sentence case, short sentences, concrete and analytical.
- NEVER use em dashes (—) or en dashes (–) as punctuation. Use commas, full stops or parentheses.
- NEVER use generic filler such as "improves efficiency", "streamlines workflows", "unlocks creativity", "saves time", "boosts productivity", "enhances collaboration" or "paradigm shift" unless quoting a concrete, verified metric from a supporting example.
- Do NOT merely describe what a practice is. Explain WHAT IS INTERESTING about how it is evolving:
  * How implementations diverge across practitioners.
  * Which previously manual activity or boundary between product, design and engineering is shifting.
  * Concrete trade-offs, limitations or scepticism visible in the evidence.
  * What new capability is enabling this now.
- Every item in "insight_claims" MUST cite exact supporting_observation_ids from the input. NEVER invent facts, metrics, tools or adoption claims.
- If there are fewer than 2 genuinely distinct examples or nothing substantive to analyse yet, set "what_were_learning" to null and "insight_claims" to []. Saying less is far better than manufacturing filler.
- Set "workflow_shift" ({ "traditional": "...", "emerging": "..." }) ONLY when the practice represents a clear structural shift in an established workflow (otherwise null).
- For each example in "examples", write a specific, approachable "headline" and a plain 1-2 sentence "what_they_did" grounded strictly in that example's source text. Clearly reflect whether it was a template/demo or real team usage without inflating it.

Return strictly valid JSON matching:
{
  "short_description": "...",
  "description": "...",
  "what_were_learning": string | null,
  "insight_claims": [{ "insight": "...", "supporting_observation_ids": ["uuid"] }],
  "workflow_shift": { "traditional": "...", "emerging": "..." } | null,
  "examples": [{ "observation_id": "uuid", "headline": "...", "what_they_did": "..." }]
}`;

const BANNED_FILLER_RE =
  /\b(enhances? workflow efficiency|streamlines? workflows?|unlocks? creativity|boosts? productivity|paradigm shift|game-?changer)\b/i;

function stripEmDashes(text: string): string {
  return text.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
}

export function containsEditorialFiller(text: string): boolean {
  return BANNED_FILLER_RE.test(text);
}

export async function synthesisePracticeProfiles(options?: {
  limit?: number;
  minObservations?: number;
  forceAll?: boolean;
}): Promise<{ updated: number; published: number; costUsd: number }> {
  const pool = getPool();
  const limit = options?.limit ?? 40;
  const minObs = options?.minObservations ?? 1;

  const practicesRes = await pool.query<{
    id: string;
    name: string;
    short_description: string;
    disciplines: string[];
    observation_count: number;
  }>(
    `SELECT id, name, short_description, disciplines, observation_count
     FROM practices
     WHERE publication_status = 'published'
       AND observation_count >= $1
       AND ($3::boolean = TRUE OR profile_version = 0 OR observation_count >= profile_observation_count + 2)
     ORDER BY observation_count DESC, independent_source_count DESC
     LIMIT $2`,
    [minObs, limit, Boolean(options?.forceAll)]
  );

  let updated = 0;
  let published = 0;
  let totalCostUsd = 0;

  const queue = [...practicesRes.rows];
  const concurrency = 6;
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
          tools: string[];
          adoption_stage: string;
          evidence_origin: string;
          implementing_practitioner: string | null;
          implementing_organisation: string | null;
          source_author: string | null;
          source_publisher: string | null;
          reported_outcome: string | null;
          supporting_excerpt: string;
          document_title: string;
        }>(
          `SELECT o.id, o.candidate_name, o.description, o.method, o.tools,
                  o.adoption_stage, o.evidence_origin,
                  o.implementing_practitioner, o.implementing_organisation,
                  o.source_author, o.source_publisher, o.reported_outcome,
                  o.supporting_excerpt, d.title AS document_title
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           JOIN documents d ON d.id = o.document_id
           WHERE po.practice_id = $1
             AND o.duplicate_group_id IS NULL
             AND o.review_status <> 'rejected'
           ORDER BY o.is_vendor_content ASC, o.extraction_confidence DESC, o.published_at DESC NULLS LAST
           LIMIT 12`,
          [p.id]
        );

        if (obsRes.rows.length === 0) continue;
        const validIds = new Set(obsRes.rows.map((o) => o.id));

        const userPrompt = `Practice: ${p.name}
Disciplines: ${p.disciplines.join(", ")}

Supporting examples (${obsRes.rows.length}):
${obsRes.rows
  .map(
    (o) => `- observation_id: ${o.id}
  Source title: ${o.document_title} (${o.source_publisher ?? "Public source"}${o.source_author ? `, written by ${o.source_author}` : ""})
  Evidence origin: ${o.evidence_origin}
  Adoption maturity: ${o.adoption_stage}
  Implementing practitioner/org: ${[o.implementing_practitioner, o.implementing_organisation].filter(Boolean).join(", ") || "Not explicitly named"}
  Tools: ${o.tools.join(", ") || "None named"}
  What was observed: ${o.description}
  Verified reported outcome: ${o.reported_outcome ?? "None verified"}
  Excerpt: "${o.supporting_excerpt}"`
  )
  .join("\n\n")}`;

        const res = await callStructuredLlm({
          tier: "fast",
          operation: "synthesis",
          systemPrompt: ANALYST_SYSTEM_PROMPT,
          userPrompt,
          schema: AnalystSynthesisSchema,
        });
        totalCostUsd += res.costUsd;

        const cleanClaims = res.data.insight_claims
          .map((c) => ({
            insight: stripEmDashes(c.insight),
            supportingObservationIds: c.supporting_observation_ids.filter((id) =>
              validIds.has(id)
            ),
          }))
          .filter(
            (c) =>
              c.supportingObservationIds.length > 0 &&
              !containsEditorialFiller(c.insight)
          );

        const whatWereLearning =
          obsRes.rows.length >= 2 &&
          res.data.what_were_learning &&
          !containsEditorialFiller(res.data.what_were_learning)
            ? stripEmDashes(res.data.what_were_learning)
            : "";

        const workflowShift = res.data.workflow_shift
          ? {
              traditional: stripEmDashes(res.data.workflow_shift.traditional),
              emerging: stripEmDashes(res.data.workflow_shift.emerging),
            }
          : null;

        await pool.query(
          `UPDATE practices
           SET short_description = $1,
               description = $2,
               what_were_learning = $3,
               insight_claims = $4,
               workflow_shift = $5,
               profile_version = profile_version + 1,
               profile_observation_count = observation_count,
               updated_at = NOW()
           WHERE id = $6`,
          [
            stripEmDashes(res.data.short_description),
            stripEmDashes(res.data.description),
            whatWereLearning,
            JSON.stringify(cleanClaims),
            workflowShift ? JSON.stringify(workflowShift) : null,
            p.id,
          ]
        );

        for (const ex of res.data.examples) {
          if (!validIds.has(ex.observation_id)) continue;
          await pool.query(
            `UPDATE observations
             SET example_headline = $1, what_they_did = $2
             WHERE id = $3`,
            [
              stripEmDashes(ex.headline),
              stripEmDashes(ex.what_they_did),
              ex.observation_id,
            ]
          );
        }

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
