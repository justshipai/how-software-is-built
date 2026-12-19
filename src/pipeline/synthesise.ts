import { z } from "zod";
import { getPool } from "@/db/pool";
import { callStructuredLlm } from "./llm";

const EditorialSynthesisSchema = z.object({
  short_description: z.string().min(20).max(220),
  description: z.string().min(60).max(1200),
  what_were_learning: z.string().max(900).nullable().optional().default(null),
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

const SYNTHESIS_SYSTEM_PROMPT = `You are a curious, knowledgeable practitioner writing for Builder Trends, an industry publication sharing real, interesting ways product managers, designers and engineers are changing how software is built.

TONE OF VOICE (CRITICAL):
- Write in plain UK English, sentence case, short sentences and everyday language.
- NEVER use em dashes (—) or en dashes (–) as punctuation. Use commas, full stops or parentheses instead.
- NEVER use corporate jargon, academic phrasing, or AI-generated filler ("enhance workflow efficiency", "streamline", "leverage", "utilising", "paradigm shift").
- Be specific. Explain what is genuinely interesting or different about how people are doing this work.
- For "short_description": 1–2 punchy, concrete sentences (max 200 chars). Example: "Rather than waiting for one coding agent to finish, developers are running several at once, each working on a different task."
- For "description": A short, conversational 2–3 sentence introduction explaining how this activity is changing and why someone might find it worth exploring.
- For "what_were_learning": Interesting patterns, differences between approaches, trade-offs and lessons emerging across the examples. Return null if there is only 1 example or nothing genuinely substantive to say yet.
- For "examples": For each provided observation_id, write an approachable "headline" (sentence case, e.g. "Running three Claude Code sessions on separate Git worktrees") and a crisp "what_they_did" (1–3 plain sentences explaining what the person or team actually built or did, without inventing results or tools not in the source).

Return strictly valid JSON matching:
{
  "short_description": "...",
  "description": "...",
  "what_were_learning": string | null,
  "examples": [
    { "observation_id": "uuid", "headline": "...", "what_they_did": "..." }
  ]
}`;

function stripEmDashes(text: string): string {
  return text.replace(/\s*[—–]\s*/g, ", ").replace(/\s+/g, " ").trim();
}

export async function synthesisePracticeProfiles(options?: {
  limit?: number;
  minObservations?: number;
}): Promise<{ updated: number; published: number; costUsd: number }> {
  const pool = getPool();
  const limit = options?.limit ?? 80;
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
       AND (profile_version = 0 OR observation_count >= profile_observation_count + 2)
     ORDER BY observation_count DESC, independent_source_count DESC
     LIMIT $2`,
    [minObs, limit]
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
          evidence_type: string;
          is_vendor_content: boolean;
          practitioner_name: string | null;
          organisation_name: string | null;
          reported_outcome: string | null;
          supporting_excerpt: string;
          document_title: string;
        }>(
          `SELECT o.id, o.candidate_name, o.description, o.method, o.tools,
                  o.adoption_stage, o.evidence_type, o.is_vendor_content,
                  o.practitioner_name, o.organisation_name, o.reported_outcome,
                  o.supporting_excerpt, d.title AS document_title
           FROM practice_observations po
           JOIN observations o ON o.id = po.observation_id
           JOIN documents d ON d.id = o.document_id
           WHERE po.practice_id = $1
             AND o.duplicate_group_id IS NULL
             AND o.review_status <> 'rejected'
           ORDER BY o.extraction_confidence DESC, o.published_at DESC NULLS LAST
           LIMIT 12`,
          [p.id]
        );

        if (obsRes.rows.length === 0) continue;

        const userPrompt = `Practice: ${p.name}
Disciplines: ${p.disciplines.join(", ")}
Current summary: ${p.short_description}

Documented examples (${obsRes.rows.length}):
${obsRes.rows
  .map(
    (o) => `- observation_id: ${o.id}
  Source title: ${o.document_title}
  Practitioner: ${o.practitioner_name ?? "Unknown"} (${o.organisation_name ?? "Independent"})
  Origin: ${o.is_vendor_content ? "Vendor or template" : "Independent practitioner"}
  Usage evidence: ${o.adoption_stage} (${o.evidence_type})
  Tools: ${o.tools.join(", ") || "None named"}
  Description: ${o.description}
  Reported outcome: ${o.reported_outcome ?? "None reported"}
  Excerpt: "${o.supporting_excerpt}"`
  )
  .join("\n\n")}`;

        const res = await callStructuredLlm({
          tier: "fast",
          operation: "synthesis",
          systemPrompt: SYNTHESIS_SYSTEM_PROMPT,
          userPrompt,
          schema: EditorialSynthesisSchema,
        });
        totalCostUsd += res.costUsd;

        const whatWereLearning =
          obsRes.rows.length >= 2 && res.data.what_were_learning
            ? stripEmDashes(res.data.what_were_learning)
            : "";

        await pool.query(
          `UPDATE practices
           SET short_description = $1,
               description = $2,
               what_were_learning = $3,
               profile_version = profile_version + 1,
               profile_observation_count = observation_count,
               updated_at = NOW()
           WHERE id = $4`,
          [
            stripEmDashes(res.data.short_description),
            stripEmDashes(res.data.description),
            whatWereLearning,
            p.id,
          ]
        );

        for (const ex of res.data.examples) {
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
