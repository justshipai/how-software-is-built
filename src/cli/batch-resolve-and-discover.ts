/**
 * Fast, high-precision vector-first entity resolution & new practice discovery.
 *
 * 1. Batch-embeds unlinked approved observations via OpenAI text-embedding-3-small.
 * 2. Matches strong cosine neighbours (>= 0.72) against existing 70 canonical practices
 *    (strictly preserving existing canonical IDs, slugs, and redirects).
 * 3. Clusters remaining unlinked observations (greedy cosine >= 0.72) and promotes
 *    multi-document clusters (>= 3 docs) into newly discovered canonical practices
 *    via gpt-4o editorial validation (never merging distinct activities).
 * 4. Refreshes practice aggregates (deduplicated per canonical_url) and recalculates
 *    strictly monitored-cohort trends.
 */
import { z } from "zod";
import { closePool, getPool } from "@/db/pool";
import { callStructuredLlm } from "@/pipeline/llm";
import { recalculateAllTrends } from "@/pipeline/trends";
import { slugify } from "@/pipeline/text-utils";

const EMBED_MODEL = "text-embedding-3-small";

async function batchEmbed(texts: string[]): Promise<number[][]> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY missing");

  const results: number[][] = [];
  const batchSize = 100;
  for (let i = 0; i < texts.length; i += batchSize) {
    const slice = texts.slice(i, i + batchSize).map((t) => t.slice(0, 1200));
    const res = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: EMBED_MODEL, input: slice }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!res.ok) {
      throw new Error(`Embeddings HTTP ${res.status}: ${await res.text()}`);
    }
    const json = (await res.json()) as {
      data: Array<{ embedding: number[]; index: number }>;
    };
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    for (const item of sorted) results.push(item.embedding);
  }
  return results;
}

function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  return denom > 0 ? dot / denom : 0;
}

const ClusterVerdictSchema = z.object({
  isDistinctPractice: z.boolean(),
  canonicalName: z.string().max(110).nullable().default(null),
  shortDescription: z.string().max(260).nullable().default(null),
  description: z.string().max(900).nullable().default(null),
  disciplines: z
    .array(z.string())
    .nullable()
    .optional()
    .transform((arr) => {
      const mapped = (arr ?? [])
        .map((s) => s.trim().toLowerCase())
        .map((s) => {
          if (s.includes("prod")) return "product" as const;
          if (s.includes("des") || s.includes("ux") || s.includes("ui")) return "design" as const;
          if (s.includes("eng") || s.includes("dev") || s.includes("qa") || s.includes("sec") || s.includes("ops"))
            return "engineering" as const;
          return null;
        })
        .filter((x): x is "product" | "design" | "engineering" => x !== null);
      const unique = Array.from(new Set(mapped));
      return unique.length > 0 ? unique.slice(0, 3) : ["engineering" as const];
    }),
  whatWereLearning: z.string().max(700).nullable().default(null),
  workflowShiftTraditional: z.string().max(220).nullable().default(null),
  workflowShiftEmerging: z.string().max(220).nullable().default(null),
  duplicateOfExistingName: z.string().nullable().default(null),
  rejectReason: z.string().max(220).nullable().default(null),
});

async function ensureUniqueSlug(base: string): Promise<string> {
  const pool = getPool();
  const root = slugify(base).slice(0, 80) || "emerging-practice";
  let candidate = root;
  let n = 2;
  while (true) {
    const r = await pool.query(`SELECT 1 FROM practices WHERE slug = $1 LIMIT 1`, [candidate]);
    if (r.rows.length === 0) return candidate;
    candidate = `${root}-${n++}`;
  }
}

async function main() {
  const pool = getPool();

  // 1. Load all existing published practices
  const pracRes = await pool.query<{
    id: string;
    slug: string;
    name: string;
    short_description: string;
    disciplines: string[];
  }>(
    `SELECT id, slug, name, short_description, disciplines
     FROM practices
     WHERE publication_status = 'published'
     ORDER BY name ASC`
  );
  const existingPractices = pracRes.rows;
  console.log(`[1/4] Embedding ${existingPractices.length} existing canonical practices...`);
  const pracEmbeds = await batchEmbed(
    existingPractices.map((p) => `${p.name}. ${p.short_description}`)
  );

  // 2. Load unlinked approved observations (dedup by document_id + candidate_name)
  const obsRes = await pool.query<{
    id: string;
    document_id: string;
    candidate_name: string;
    description: string;
    method: string | null;
    disciplines: string[];
    source_id: string;
  }>(
    `SELECT o.id, o.document_id, o.candidate_name, o.description, o.method, o.disciplines, d.source_id
     FROM observations o
     JOIN documents d ON d.id = o.document_id
     WHERE o.review_status = 'approved'
       AND NOT EXISTS (SELECT 1 FROM practice_observations po WHERE po.observation_id = o.id)
     ORDER BY o.published_at DESC NULLS LAST`
  );
  const unlinked = obsRes.rows;
  console.log(`[2/4] Embedding ${unlinked.length} unlinked approved observations...`);
  const obsEmbeds = await batchEmbed(
    unlinked.map((o) => `${o.candidate_name}. ${o.description}. ${o.method ?? ""}`)
  );

  // Match strong neighbours (>= 0.66) to existing practices
  let attachedExisting = 0;
  const unmatchedIndices: number[] = [];

  for (let i = 0; i < unlinked.length; i++) {
    let bestIdx = -1;
    let bestSim = 0;
    for (let j = 0; j < existingPractices.length; j++) {
      const s = cosine(obsEmbeds[i], pracEmbeds[j]);
      if (s > bestSim) {
        bestSim = s;
        bestIdx = j;
      }
    }
    if (bestIdx !== -1 && bestSim >= 0.66) {
      await pool.query(
        `INSERT INTO practice_observations (practice_id, observation_id, match_method, match_confidence)
         VALUES ($1, $2, 'vector_match', $3)
         ON CONFLICT DO NOTHING`,
        [existingPractices[bestIdx].id, unlinked[i].id, Math.round(bestSim * 1000) / 1000]
      );
      attachedExisting++;
    } else {
      unmatchedIndices.push(i);
    }
  }
  console.log(`      Attached ${attachedExisting} obs to existing 70 practices; ${unmatchedIndices.length} remain for new-practice discovery.`);

  // 3. Greedy cosine clustering on unmatched observations (0.63 groups paraphrased descriptions of the same practice)
  interface Cluster {
    centroid: number[];
    indices: number[];
    docIds: Set<string>;
    sourceIds: Set<string>;
  }
  const clusters: Cluster[] = [];
  for (const idx of unmatchedIndices) {
    const vec = obsEmbeds[idx];
    let bestC = -1;
    let bestSim = 0;
    for (let c = 0; c < clusters.length; c++) {
      const s = cosine(vec, clusters[c].centroid);
      if (s > bestSim) {
        bestSim = s;
        bestC = c;
      }
    }
    if (bestC !== -1 && bestSim >= 0.63) {
      const cl = clusters[bestC];
      cl.indices.push(idx);
      cl.docIds.add(unlinked[idx].document_id);
      cl.sourceIds.add(unlinked[idx].source_id);
    } else {
      clusters.push({
        centroid: vec,
        indices: [idx],
        docIds: new Set([unlinked[idx].document_id]),
        sourceIds: new Set([unlinked[idx].source_id]),
      });
    }
  }

  // Promote clusters with >= 4 distinct documents across >= 2 sources (prioritising largest multi-source clusters)
  const candidateClusters = clusters
    .filter((c) => c.docIds.size >= 4 && c.sourceIds.size >= 2)
    .sort((a, b) => b.docIds.size - a.docIds.size)
    .slice(0, 100);

  console.log(`[3/4] Found ${clusters.length} total clusters; evaluating top ${candidateClusters.length} multi-source clusters with gpt-4o...`);

  const existingNamesList = existingPractices.map((p) => p.name).join("; ");
  let newPracticesCreated = 0;
  let mergedViaLlm = 0;
  let rejectedClusters = 0;
  const pracByLower = new Map(existingPractices.map((p) => [p.name.toLowerCase(), p.id]));

  const concurrency = 8;
  let nextC = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, candidateClusters.length) }, async () => {
      while (true) {
        const ci = nextC++;
        if (ci >= candidateClusters.length) return;
        const cl = candidateClusters[ci];
        const sampleObs = cl.indices.slice(0, 10).map((i) => unlinked[i]);
        const sampleText = sampleObs
          .map((o, k) => `${k + 1}. "${o.candidate_name}": ${o.description}`)
          .join("\n");

        try {
          const res = await callStructuredLlm({
            tier: "strong",
            operation: "resolution",
            schema: ClusterVerdictSchema,
            systemPrompt: `You are the chief editor of Builder Trends deciding whether a cluster of practitioner observations contains a DISTINCT, specific, repeatable software-building practice NOT already in our catalogue.
Use UK English, sentence case, zero em dashes, zero generic filler.
Return strict JSON with EXACT keys:
{
  "isDistinctPractice": true | false,
  "canonicalName": "2-7 word tool-independent activity name" | null,
  "shortDescription": "One plain-English sentence" | null,
  "description": "2-3 concise sentences explaining the practice and why teams use it" | null,
  "disciplines": ["product" | "design" | "engineering"],
  "whatWereLearning": "One sharp analytical insight grounded in these observations" | null,
  "workflowShiftTraditional": "Previous manual or established way" | null,
  "workflowShiftEmerging": "New emerging way" | null,
  "duplicateOfExistingName": "Exact existing practice name if duplicate" | null,
  "rejectReason": "Reason if rejected" | null
}`,
            userPrompt: `Existing published practices:\n${existingNamesList}\n\nNew observation cluster (${cl.docIds.size} docs, ${cl.sourceIds.size} sources):\n${sampleText}\n\nDecision guidelines:\n- If the cluster is clearly the SAME underlying activity as an existing practice, set isDistinctPractice=false and duplicateOfExistingName="<exact name>".\n- If a cluster describes a genuinely distinct, specific, repeatable software-building activity (across product, design, engineering, or cross-functional work, whether AI-enabled or non-AI) that is not already covered above, set isDistinctPractice=true and name the strongest coherent practice in the cluster.\n- Reject only pure generic boilerplate ("use agile", "write clean code") or noise.`,
          });

          const v = res.data;
          if (!v.isDistinctPractice) {
            if (v.duplicateOfExistingName) {
              const targetId = pracByLower.get(v.duplicateOfExistingName.toLowerCase());
              if (targetId) {
                for (const i of cl.indices) {
                  await pool.query(
                    `INSERT INTO practice_observations (practice_id, observation_id, match_method, match_confidence)
                     VALUES ($1, $2, 'llm_cluster_merge', 0.8) ON CONFLICT DO NOTHING`,
                    [targetId, unlinked[i].id]
                  );
                }
                mergedViaLlm++;
                continue;
              }
            }
            rejectedClusters++;
            if (rejectedClusters <= 10) {
              console.log(`  [REJ] (${cl.docIds.size} docs) ${v.rejectReason ?? "no reason"}`);
            }
            continue;
          }

          if (!v.canonicalName || !v.shortDescription) {
            rejectedClusters++;
            continue;
          }

          // Skip if exact name already created during this run
          const existingId = pracByLower.get(v.canonicalName.toLowerCase());
          if (existingId) {
            for (const i of cl.indices) {
              await pool.query(
                `INSERT INTO practice_observations (practice_id, observation_id, match_method, match_confidence)
                 VALUES ($1, $2, 'llm_cluster_merge', 0.85) ON CONFLICT DO NOTHING`,
                [existingId, unlinked[i].id]
              );
            }
            mergedViaLlm++;
            continue;
          }

          const slug = await ensureUniqueSlug(v.canonicalName);
          const shift =
            v.workflowShiftTraditional && v.workflowShiftEmerging
              ? { traditional: v.workflowShiftTraditional, emerging: v.workflowShiftEmerging }
              : null;

          const ins = await pool.query<{ id: string }>(
            `INSERT INTO practices (
              slug, name, short_description, description, what_it_changes,
              disciplines, what_were_learning, workflow_shift, publication_status
            ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'published')
            RETURNING id`,
            [
              slug,
              v.canonicalName,
              v.shortDescription,
              v.description ?? v.shortDescription,
              v.workflowShiftEmerging ?? "",
              v.disciplines,
              v.whatWereLearning ?? "",
              shift ? JSON.stringify(shift) : null,
            ]
          );
          const newId = ins.rows[0].id;
          pracByLower.set(v.canonicalName.toLowerCase(), newId);

          for (const i of cl.indices) {
            await pool.query(
              `INSERT INTO practice_observations (practice_id, observation_id, match_method, match_confidence)
               VALUES ($1, $2, 'open_discovery_cluster', 0.9) ON CONFLICT DO NOTHING`,
              [newId, unlinked[i].id]
            );
          }
          newPracticesCreated++;
          console.log(`  [NEW] ${v.canonicalName} (${cl.docIds.size} docs, ${cl.sourceIds.size} sources) [${v.disciplines.join("/")}]`);
        } catch (err) {
          console.error("Cluster eval error:", err instanceof Error ? err.message : err);
        }
      }
    })
  );

  // 4. Refresh aggregates & recalculate strictly monitored-cohort trends
  console.log(`[4/4] Refreshing aggregates & recalculating monitored-cohort trends...`);
  await pool.query(
    `UPDATE practices p
     SET observation_count = sub.obs_cnt,
         independent_source_count = sub.src_cnt,
         first_observed_at = sub.min_pub,
         last_observed_at = sub.max_pub,
         updated_at = NOW()
     FROM (
       SELECT po.practice_id,
              COUNT(DISTINCT o.id) AS obs_cnt,
              COUNT(DISTINCT COALESCE(o.source_publisher, d.source_id::text)) AS src_cnt,
              MIN(o.published_at) AS min_pub,
              MAX(o.published_at) AS max_pub
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       WHERE o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
       GROUP BY po.practice_id
     ) sub
     WHERE p.id = sub.practice_id`
  );
  const trends = await recalculateAllTrends();
  console.log("Summary:", {
    attachedExisting,
    newPracticesCreated,
    mergedViaLlm,
    rejectedClusters,
    trends,
  });
}

main()
  .catch((err) => {
    console.error("Batch resolve failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
