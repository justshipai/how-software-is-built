import { getPool } from "@/db/pool";
import {
  ADOPTION_STAGE_LEVEL,
  PracticeResolutionDecisionSchema,
  type AdoptionStage,
} from "@/lib/types";
import {
  callStructuredLlm,
  formatPgVector,
  generateEmbedding,
} from "./llm";
import { slugify } from "./text-utils";

const RESOLUTION_SYSTEM_PROMPT = `You are an editorial entity-resolution specialist for Builder Trends.

Your task is to match a newly extracted observation against existing canonical practices BEFORE creating a new one.

MATCHING & SEPARATION RULES:
- Different implementations of the SAME activity should be attached to the existing canonical practice (e.g. "Triage customer feedback using n8n" attaches to "Triage customer feedback"; "Running Claude Code in Git worktrees" attaches to "Run coding agents in parallel").
- Activities with DIFFERENT objectives MUST remain separate even if they share a domain (e.g. "Run AI-led customer interviews" is distinct from "Synthesise customer research findings"; "Generate eval datasets from traces" is distinct from "Evaluate AI responses with automated judges").
- When creating a new canonical practice, use a concise, tool-independent activity name in UK English sentence case (3–7 words).
- If genuinely uncertain, choose "needs_review".

Decisions:
- "attach": Same underlying practice as target_practice_id.
- "create_new": Genuinely distinct practice; provide a clean, granular canonical_name and plain-English short_description (UK English).
- "related_new": Distinct new practice, AND strongly related to target_practice_id (provide both target_practice_id and new canonical_name/short_description).
- "needs_review": Borderline duplicate that requires human editorial judgement.

Return JSON matching:
{
  "decision": "attach" | "create_new" | "related_new" | "needs_review",
  "target_practice_id": string | null,
  "canonical_name": string | null,
  "short_description": string | null,
  "rationale": string,
  "confidence": number (0..1)
}`;

interface UnresolvedObservation {
  id: string;
  candidate_name: string;
  description: string;
  disciplines: string[];
  activity_category: string | null;
  inputs: string[];
  outputs: string[];
  method: string | null;
  replaces: string[];
  tools: string[];
  adoption_stage: AdoptionStage;
  published_at: Date | null;
  source_url: string;
}

interface CandidatePractice {
  id: string;
  slug: string;
  name: string;
  short_description: string;
  disciplines: string[];
  inputs: string[];
  outputs: string[];
  methods: string[];
  similarity: number;
}

export interface ResolutionBatchSummary {
  observationsProcessed: number;
  attached: number;
  created: number;
  flaggedForReview: number;
  totalCostUsd: number;
}

async function ensureUniqueSlug(baseSlug: string): Promise<string> {
  const pool = getPool();
  const clean = baseSlug || "practice";
  let candidate = clean;
  let suffix = 2;
  while (true) {
    const exists = await pool.query(
      `SELECT 1 FROM practices WHERE slug = $1
       UNION
       SELECT 1 FROM practice_slug_redirects WHERE old_slug = $1
       LIMIT 1`,
      [candidate]
    );
    if (exists.rows.length === 0) return candidate;
    candidate = `${clean}-${suffix++}`;
  }
}

async function syncObservationTools(practiceId: string, tools: string[]): Promise<void> {
  if (!tools.length) return;
  const pool = getPool();
  for (const rawName of tools) {
    const name = rawName.trim();
    if (name.length < 2) continue;
    const slug = slugify(name);
    if (!slug) continue;

    const toolRes = await pool.query<{ id: string }>(
      `INSERT INTO tools (slug, name)
       VALUES ($1, $2)
       ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
       RETURNING id`,
      [slug, name]
    );
    const toolId = toolRes.rows[0].id;

    await pool.query(
      `INSERT INTO practice_tools (practice_id, tool_id, observation_count, independent_source_count)
       VALUES ($1, $2, 1, 1)
       ON CONFLICT (practice_id, tool_id) DO UPDATE SET
         observation_count = practice_tools.observation_count + 1`,
      [practiceId, toolId]
    );
  }
}

export async function refreshPracticeAggregates(practiceId: string): Promise<void> {
  const pool = getPool();
  const stats = await pool.query<{
    obs_count: string;
    source_count: string;
    practitioner_count: string;
    first_obs: Date | null;
    last_obs: Date | null;
    stages: AdoptionStage[] | null;
  }>(
    `SELECT
       COUNT(DISTINCT o.id)::text AS obs_count,
       COUNT(DISTINCT d.source_id)::text AS source_count,
       COUNT(DISTINCT COALESCE(NULLIF(o.organisation_name, ''), NULLIF(o.practitioner_name, ''), o.id::text))::text AS practitioner_count,
       MIN(o.published_at) AS first_obs,
       MAX(o.published_at) AS last_obs,
       ARRAY_AGG(DISTINCT o.adoption_stage) AS stages
     FROM practice_observations po
     JOIN observations o ON o.id = po.observation_id
     JOIN documents d ON d.id = o.document_id
     WHERE po.practice_id = $1 AND o.review_status <> 'rejected'`,
    [practiceId]
  );

  const row = stats.rows[0];
  const stages = (row?.stages ?? []).filter(Boolean) as AdoptionStage[];
  let highestStage: AdoptionStage = "attention";
  for (const s of stages) {
    if ((ADOPTION_STAGE_LEVEL[s] ?? 1) > ADOPTION_STAGE_LEVEL[highestStage]) {
      highestStage = s;
    }
  }

  await pool.query(
    `UPDATE practices
     SET observation_count = $1,
         independent_source_count = $2,
         practitioner_count = $3,
         first_observed_at = $4,
         last_observed_at = $5,
         highest_adoption_stage = $6,
         updated_at = NOW()
     WHERE id = $7`,
    [
      Number(row?.obs_count ?? 0),
      Number(row?.source_count ?? 0),
      Number(row?.practitioner_count ?? 0),
      row?.first_obs ?? null,
      row?.last_obs ?? null,
      highestStage,
      practiceId,
    ]
  );
}

export async function resolveObservation(
  obs: UnresolvedObservation,
  runId?: string | null
): Promise<{
  outcome: "attached" | "created" | "review";
  practiceId: string | null;
  costUsd: number;
}> {
  const pool = getPool();
  const embedText = [
    obs.candidate_name,
    obs.description,
    obs.method ? `Method: ${obs.method}` : null,
    obs.inputs.length ? `Inputs: ${obs.inputs.join(", ")}` : null,
    obs.outputs.length ? `Outputs: ${obs.outputs.join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const vector = await generateEmbedding(embedText, runId);
  const pgVec = formatPgVector(vector);

  await pool.query(`UPDATE observations SET embedding = $1::vector WHERE id = $2`, [
    pgVec,
    obs.id,
  ]);

  // Retrieve top-5 candidate existing practices via pgvector cosine distance
  const candidatesRes = await pool.query<CandidatePractice>(
    `SELECT id, slug, name, short_description, disciplines, inputs, outputs, methods,
            (1 - (embedding <=> $1::vector))::float AS similarity
     FROM practices
     WHERE publication_status <> 'merged' AND embedding IS NOT NULL
     ORDER BY embedding <=> $1::vector ASC
     LIMIT 5`,
    [pgVec]
  );

  const candidates = candidatesRes.rows.filter((c) => c.similarity >= 0.52);

  // Fast path: no semantically close practice exists yet -> create directly
  if (candidates.length === 0) {
    const slug = await ensureUniqueSlug(slugify(obs.candidate_name));
    const created = await pool.query<{ id: string }>(
      `INSERT INTO practices (
        slug, name, short_description, description, disciplines,
        inputs, outputs, methods, replaces, publication_status, embedding
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',$10::vector)
      RETURNING id`,
      [
        slug,
        obs.candidate_name,
        obs.description.slice(0, 200),
        obs.description,
        obs.disciplines,
        obs.inputs,
        obs.outputs,
        obs.method ? [obs.method] : [],
        obs.replaces,
        pgVec,
      ]
    );
    const practiceId = created.rows[0].id;
    await linkObservationToPractice(obs, practiceId, 1.0, "embedding_llm");
    return { outcome: "created", practiceId, costUsd: 0 };
  }

  // LLM comparison against retrieved candidates
  const prompt = `New observation:
- Candidate name: ${obs.candidate_name}
- Description: ${obs.description}
- Disciplines: ${obs.disciplines.join(", ")}
- Inputs: ${obs.inputs.join(", ") || "None specified"}
- Method: ${obs.method || "None specified"}
- Outputs: ${obs.outputs.join(", ") || "None specified"}

Candidate existing practices (ranked by embedding similarity):
${candidates
  .map(
    (c, idx) =>
      `${idx + 1}. id=${c.id} | similarity=${c.similarity.toFixed(3)}
   Name: ${c.name}
   Description: ${c.short_description}
   Disciplines: ${c.disciplines.join(", ")}
   Inputs: ${c.inputs.join(", ") || "—"} | Outputs: ${c.outputs.join(", ") || "—"}`
  )
  .join("\n\n")}`;

  const decisionRes = await callStructuredLlm({
    tier: "fast",
    operation: "resolution",
    runId,
    systemPrompt: RESOLUTION_SYSTEM_PROMPT,
    userPrompt: prompt,
    schema: PracticeResolutionDecisionSchema,
  });

  const dec = decisionRes.data;

  if (
    dec.decision === "attach" &&
    dec.target_practice_id &&
    candidates.some((c) => c.id === dec.target_practice_id)
  ) {
    await linkObservationToPractice(
      obs,
      dec.target_practice_id,
      dec.confidence,
      "embedding_llm"
    );
    if (obs.candidate_name) {
      await pool.query(
        `INSERT INTO practice_aliases (practice_id, alias)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [dec.target_practice_id, obs.candidate_name]
      );
    }
    return {
      outcome: "attached",
      practiceId: dec.target_practice_id,
      costUsd: decisionRes.costUsd,
    };
  }

  if (dec.decision === "needs_review") {
    await pool.query(
      `INSERT INTO review_queue (item_type, entity_id, related_entity_id, reason, payload)
       VALUES ('suspected_duplicate', $1, $2, $3, $4)`,
      [
        obs.id,
        dec.target_practice_id ?? candidates[0]?.id ?? null,
        dec.rationale,
        JSON.stringify({
          candidateName: obs.candidate_name,
          topCandidate: candidates[0]?.name ?? null,
          confidence: dec.confidence,
        }),
      ]
    );
    return { outcome: "review", practiceId: null, costUsd: decisionRes.costUsd };
  }

  // create_new or related_new
  const canonicalName = dec.canonical_name?.trim() || obs.candidate_name;
  const shortDesc = dec.short_description?.trim() || obs.description.slice(0, 200);
  const slug = await ensureUniqueSlug(slugify(canonicalName));

  const created = await pool.query<{ id: string }>(
    `INSERT INTO practices (
      slug, name, short_description, description, disciplines,
      inputs, outputs, methods, replaces, publication_status, embedding
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'draft',$10::vector)
    RETURNING id`,
    [
      slug,
      canonicalName,
      shortDesc,
      obs.description,
      obs.disciplines,
      obs.inputs,
      obs.outputs,
      obs.method ? [obs.method] : [],
      obs.replaces,
      pgVec,
    ]
  );
  const newPracticeId = created.rows[0].id;
  await linkObservationToPractice(obs, newPracticeId, dec.confidence, "embedding_llm");

  if (
    dec.decision === "related_new" &&
    dec.target_practice_id &&
    candidates.some((c) => c.id === dec.target_practice_id)
  ) {
    await pool.query(
      `INSERT INTO practice_relationships (from_practice_id, to_practice_id, relationship_type, strength, rationale)
       VALUES ($1, $2, 'related', $3, $4)
       ON CONFLICT DO NOTHING`,
      [newPracticeId, dec.target_practice_id, dec.confidence, dec.rationale]
    );
  }

  return {
    outcome: "created",
    practiceId: newPracticeId,
    costUsd: decisionRes.costUsd,
  };
}

async function linkObservationToPractice(
  obs: UnresolvedObservation,
  practiceId: string,
  confidence: number,
  method: string
): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE observations SET practice_id = $1 WHERE id = $2`,
    [practiceId, obs.id]
  );
  await pool.query(
    `INSERT INTO practice_observations (practice_id, observation_id, match_confidence, match_method)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (practice_id, observation_id) DO NOTHING`,
    [practiceId, obs.id, confidence, method]
  );
  await syncObservationTools(practiceId, obs.tools);

  if (obs.activity_category) {
    const catSlug = slugify(obs.activity_category);
    await pool.query(
      `INSERT INTO practice_categories (practice_id, category_id)
       SELECT $1, id FROM categories WHERE slug = $2
       ON CONFLICT DO NOTHING`,
      [practiceId, catSlug]
    );
  }

  await refreshPracticeAggregates(practiceId);
}

/**
 * Safely merges duplicate practice `sourceId` into `targetId`, preserving all
 * observations, aliases, tools, and recording a permanent slug redirect (Spec §20).
 */
export async function mergePractices(
  sourceId: string,
  targetId: string
): Promise<void> {
  if (sourceId === targetId) {
    throw new Error("Cannot merge a practice into itself.");
  }
  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const srcRes = await client.query<{ slug: string; name: string }>(
      `SELECT slug, name FROM practices WHERE id = $1`,
      [sourceId]
    );
    if (srcRes.rows.length === 0) {
      throw new Error(`Source practice ${sourceId} not found.`);
    }

    await client.query(
      `INSERT INTO practice_observations (practice_id, observation_id, match_confidence, match_method)
       SELECT $1, observation_id, match_confidence, 'merge'
       FROM practice_observations WHERE practice_id = $2
       ON CONFLICT DO NOTHING`,
      [targetId, sourceId]
    );

    await client.query(
      `UPDATE observations SET practice_id = $1 WHERE practice_id = $2`,
      [targetId, sourceId]
    );

    await client.query(
      `INSERT INTO practice_aliases (practice_id, alias)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [targetId, srcRes.rows[0].name]
    );

    await client.query(
      `INSERT INTO practice_slug_redirects (old_slug, target_practice_id)
       VALUES ($1, $2)
       ON CONFLICT (old_slug) DO UPDATE SET target_practice_id = EXCLUDED.target_practice_id`,
      [srcRes.rows[0].slug, targetId]
    );

    await client.query(
      `UPDATE practices
       SET publication_status = 'merged', merged_into_id = $1, updated_at = NOW()
       WHERE id = $2`,
      [targetId, sourceId]
    );

    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }

  await refreshPracticeAggregates(targetId);
}

export async function runResolutionBatch(options?: {
  limit?: number;
}): Promise<ResolutionBatchSummary> {
  const pool = getPool();
  const limit = options?.limit ?? 100;

  const runRes = await pool.query<{ id: string }>(
    `INSERT INTO ingestion_runs (run_type, status) VALUES ('resolve', 'running') RETURNING id`
  );
  const runId = runRes.rows[0].id;

  const obsRes = await pool.query<UnresolvedObservation>(
    `SELECT id, candidate_name, description, disciplines, activity_category,
            inputs, outputs, method, replaces, tools, adoption_stage, published_at, source_url
     FROM observations
     WHERE practice_id IS NULL AND review_status IN ('approved', 'pending')
     ORDER BY extracted_at ASC
     LIMIT $1`,
    [limit]
  );

  const summary: ResolutionBatchSummary = {
    observationsProcessed: 0,
    attached: 0,
    created: 0,
    flaggedForReview: 0,
    totalCostUsd: 0,
  };

  try {
    for (const obs of obsRes.rows) {
      const res = await resolveObservation(obs, runId);
      summary.observationsProcessed++;
      summary.totalCostUsd += res.costUsd;
      if (res.outcome === "attached") summary.attached++;
      else if (res.outcome === "created") summary.created++;
      else summary.flaggedForReview++;
    }

    await pool.query(
      `UPDATE ingestion_runs
       SET status = 'completed',
           practices_created = $1,
           practices_updated = $2,
           estimated_cost_usd = $3,
           metadata = $4,
           completed_at = NOW()
       WHERE id = $5`,
      [
        summary.created,
        summary.attached,
        summary.totalCostUsd,
        JSON.stringify(summary),
        runId,
      ]
    );
  } catch (err) {
    await pool.query(
      `UPDATE ingestion_runs
       SET status = 'failed',
           error_message = $1,
           completed_at = NOW()
       WHERE id = $2`,
      [err instanceof Error ? err.message : String(err), runId]
    );
    throw err;
  }

  return summary;
}
