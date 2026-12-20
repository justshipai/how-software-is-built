/**
 * End-to-end Evidence Integrity, Deduplication, Editorial Nature Review,
 * Independence Metric Refresh, and Momentum Integrity Overhaul.
 */
import { z } from "zod";
import { closePool, getPool } from "@/db/pool";
import { callStructuredLlm } from "@/pipeline/llm";
import { recalculateAllTrends } from "@/pipeline/trends";
import { verifyLinkedObservation } from "@/pipeline/verify-evidence";

const EditorialVerdictSchema = z.object({
  practiceNature: z.enum(["emerging", "evolving", "established"]),
  editorialStatus: z.enum(["primary", "archived_established"]),
  normalisedName: z.string().min(4).max(90),
  natureRationale: z.string().max(320),
});

async function deduplicateSamePracticeUrls(): Promise<number> {
  const pool = getPool();
  // Group by (practice_id, normalised canonical_url) and mark extras with duplicate_group_id
  const dups = await pool.query<{
    practice_id: string;
    canonical_url: string;
    ids: string[];
  }>(
    `SELECT po.practice_id,
            lower(regexp_replace(split_part(d.canonical_url, '?', 1), '/+$', '')) AS canonical_url,
            array_agg(o.id ORDER BY (o.collection_mode = 'monitored') DESC, length(COALESCE(o.supporting_excerpt,'')) DESC, o.extracted_at ASC) AS ids
     FROM practice_observations po
     JOIN observations o ON o.id = po.observation_id
     JOIN documents d ON d.id = o.document_id
     WHERE o.duplicate_group_id IS NULL
       AND o.review_status <> 'rejected'
     GROUP BY 1, 2
     HAVING count(*) > 1`
  );

  let marked = 0;
  for (const row of dups.rows) {
    const keepId = row.ids[0];
    const extraIds = row.ids.slice(1);
    if (extraIds.length > 0) {
      await pool.query(
        `UPDATE observations SET duplicate_group_id = $1 WHERE id = ANY($2::uuid[])`,
        [keepId, extraIds]
      );
      marked += extraIds.length;
    }
  }
  return marked;
}

async function runVerificationPass(): Promise<{
  total: number;
  accepted: number;
  reclassified: number;
  rejected: number;
  needsReview: number;
  costUsd: number;
}> {
  const pool = getPool();
  const rowsRes = await pool.query<{
    observation_id: string;
    practice_id: string;
    practice_name: string;
    practice_short: string;
    adoption_stage: string;
    evidence_type: string;
    reported_outcome: string | null;
    candidate_name: string;
    supporting_excerpt: string;
    doc_title: string;
    doc_context: string;
    source_name: string;
    source_url: string;
  }>(
    `SELECT DISTINCT ON (o.id)
            o.id AS observation_id,
            po.practice_id,
            p.name AS practice_name,
            p.short_description AS practice_short,
            o.adoption_stage,
            o.evidence_type,
            o.reported_outcome,
            o.candidate_name,
            COALESCE(o.supporting_excerpt, '') AS supporting_excerpt,
            d.title AS doc_title,
            left(d.content_text, 12000) AS doc_context,
            COALESCE(o.source_publisher, s.name) AS source_name,
            o.source_url
     FROM practice_observations po
     JOIN observations o ON o.id = po.observation_id
     JOIN practices p ON p.id = po.practice_id
     JOIN documents d ON d.id = o.document_id
     JOIN sources s ON s.id = d.source_id
     WHERE p.publication_status = 'published'
       AND o.duplicate_group_id IS NULL
       AND o.verification_status = 'pending'
     ORDER BY o.id, (p.slug = 'run-unmoderated-usability-tests') DESC`
  );

  const items = rowsRes.rows;
  console.log(`[2/5] Independently verifying ${items.length} unique linked observations (concurrency=16)...`);

  let accepted = 0;
  let reclassified = 0;
  let rejected = 0;
  let needsReview = 0;
  let costUsd = 0;
  let nextIdx = 0;

  await Promise.all(
    Array.from({ length: Math.min(16, Math.max(1, items.length)) }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= items.length) return;
        const it = items[idx];
        try {
          const out = await verifyLinkedObservation({
            observationId: it.observation_id,
            practiceId: it.practice_id,
            practiceName: it.practice_name,
            practiceShortDescription: it.practice_short,
            originalAdoptionStage: it.adoption_stage,
            originalEvidenceType: it.evidence_type,
            originalReportedOutcome: it.reported_outcome,
            candidateName: it.candidate_name,
            supportingExcerpt: it.supporting_excerpt,
            documentTitle: it.doc_title,
            documentContext: it.doc_context,
            sourceName: it.source_name,
            sourceUrl: it.source_url,
          });
          costUsd += out.costUsd;
          if (out.decision.decision === "accepted") accepted++;
          else if (out.decision.decision === "reclassified") reclassified++;
          else if (out.decision.decision === "rejected") rejected++;
          else needsReview++;
        } catch (err) {
          console.error(`Verify error ${it.observation_id}:`, err instanceof Error ? err.message : err);
        }
      }
    })
  );

  return { total: items.length, accepted, reclassified, rejected, needsReview, costUsd };
}

async function runEditorialNatureReview(): Promise<{
  reviewed: number;
  emerging: number;
  evolving: number;
  establishedArchived: number;
  renamed: number;
  costUsd: number;
}> {
  const pool = getPool();
  const pracsRes = await pool.query<{
    id: string;
    name: string;
    short_description: string;
    disciplines: string[];
    verified_cnt: string;
    impl_cnt: string;
  }>(
    `SELECT p.id, p.name, p.short_description, p.disciplines,
            COUNT(DISTINCT d.canonical_url) FILTER (
              WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected'
                AND COALESCE(o.verification_status,'pending') <> 'rejected'
            )::text AS verified_cnt,
            COUNT(DISTINCT d.canonical_url) FILTER (
              WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected'
                AND COALESCE(o.verification_category,'') IN ('experiment','actual_implementation','repeated_usage','documented_outcome')
            )::text AS impl_cnt
     FROM practices p
     LEFT JOIN practice_observations po ON po.practice_id = p.id
     LEFT JOIN observations o ON o.id = po.observation_id
     LEFT JOIN documents d ON d.id = o.document_id
     WHERE p.publication_status = 'published'
     GROUP BY p.id
     ORDER BY p.name ASC`
  );

  console.log(`[3/5] Running editorial nature & UK sentence-case review across ${pracsRes.rows.length} practices...`);
  let emerging = 0;
  let evolving = 0;
  let establishedArchived = 0;
  let renamed = 0;
  let costUsd = 0;
  let nextIdx = 0;

  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= pracsRes.rows.length) return;
        const p = pracsRes.rows[idx];
        try {
          const res = await callStructuredLlm({
            tier: "strong",
            operation: "synthesis",
            schema: EditorialVerdictSchema,
            systemPrompt: `You are the chief editor of Builder Trends. Our mission is to surface EMERGING and meaningfully EVOLVING ways of building software — NOT an encyclopaedia of standard textbook practices.
Classify each practice:
- "emerging" (editorialStatus="primary"): genuinely new way of working (e.g. building custom agent harnesses, spec-driven development, context engineering, prompt regression testing, AI red-teaming).
- "evolving" (editorialStatus="primary"): established activity being performed in a materially different way (e.g. replacing PRDs with executable prototypes, AI-assisted PR review, extracting design tokens with AI, Figma-to-code pipelines).
- "established" (editorialStatus="archived_established"): conventional, well-known practice without material change in method (e.g. conventional field studies, cross-browser checklists, canary releases, feature flags, strangler refactoring, IaC provisioning, unmoderated usability testing). Keep underlying data; archive from primary feed.
Also normalise "normalisedName" to crisp UK English sentence case (active verb + object, 2-7 words, no em dashes).
Return strict JSON with EXACT keys: practiceNature, editorialStatus, normalisedName, natureRationale.`,
            userPrompt: `Practice: "${p.name}"
Description: ${p.short_description}
Disciplines: ${p.disciplines.join(", ")}
Verified examples: ${p.verified_cnt} (${p.impl_cnt} verified usage/experiments)`,
          });
          costUsd += res.costUsd;
          const v = res.data;
          if (v.practiceNature === "emerging") emerging++;
          else if (v.practiceNature === "evolving") evolving++;
          else establishedArchived++;

          const cleanName = v.normalisedName.trim();
          const shouldRename = cleanName.length >= 4 && cleanName !== p.name;
          if (shouldRename) renamed++;

          await pool.query(
            `UPDATE practices
             SET practice_nature = $1,
                 editorial_status = $2,
                 nature_rationale = $3,
                 name = CASE WHEN $4 THEN $5 ELSE name END,
                 updated_at = NOW()
             WHERE id = $6`,
            [
              v.practiceNature,
              v.editorialStatus,
              v.natureRationale,
              shouldRename,
              cleanName,
              p.id,
            ]
          );
        } catch (err) {
          console.error(`Editorial error on ${p.name}:`, err instanceof Error ? err.message : err);
        }
      }
    })
  );

  return { reviewed: pracsRes.rows.length, emerging, evolving, establishedArchived, renamed, costUsd };
}

async function refreshIndependenceMetrics() {
  const pool = getPool();
  // First reset counts to 0 for safety
  await pool.query(
    `UPDATE practices
     SET observation_count = 0,
         verified_example_count = 0,
         verified_implementation_count = 0,
         unique_document_count = 0,
         independent_source_count = 0,
         independent_publisher_count = 0,
         independent_org_count = 0,
         highest_adoption_stage = 'demonstrated'
     WHERE publication_status = 'published'`
  );

  await pool.query(
    `UPDATE practices p
     SET observation_count = sub.uniq_docs,
         verified_example_count = sub.uniq_docs,
         verified_implementation_count = sub.impl_docs,
         unique_document_count = sub.uniq_docs,
         independent_source_count = sub.ind_pubs,
         independent_publisher_count = sub.ind_pubs,
         independent_org_count = sub.ind_orgs,
         first_observed_at = sub.min_pub,
         last_observed_at = sub.max_pub,
         highest_adoption_stage = CASE
           WHEN sub.has_team THEN 'adopted_by_team'
           WHEN sub.has_regular THEN 'regularly_used'
           WHEN sub.has_impl THEN 'implemented'
           WHEN sub.has_exp THEN 'experimented_with'
           ELSE 'demonstrated'
         END,
         updated_at = NOW()
     FROM (
       SELECT po.practice_id,
              COUNT(DISTINCT d.canonical_url) AS uniq_docs,
              COUNT(DISTINCT d.canonical_url) FILTER (
                WHERE COALESCE(o.verification_category,'') IN ('experiment','actual_implementation','repeated_usage','documented_outcome')
              ) AS impl_docs,
              COUNT(DISTINCT COALESCE(NULLIF(o.source_publisher,''), s.name)) AS ind_pubs,
              COUNT(DISTINCT NULLIF(o.implementing_organisation,'')) AS ind_orgs,
              MIN(o.published_at) AS min_pub,
              MAX(o.published_at) AS max_pub,
              bool_or(o.adoption_stage = 'adopted_by_team' AND COALESCE(o.verification_category,'') IN ('repeated_usage','documented_outcome')) AS has_team,
              bool_or(o.adoption_stage = 'regularly_used' AND COALESCE(o.verification_category,'') IN ('repeated_usage','documented_outcome')) AS has_regular,
              bool_or(o.adoption_stage = 'implemented' AND COALESCE(o.verification_category,'') IN ('actual_implementation','repeated_usage','documented_outcome')) AS has_impl,
              bool_or(o.adoption_stage = 'experimented_with' AND COALESCE(o.verification_category,'') IN ('experiment','actual_implementation','repeated_usage','documented_outcome')) AS has_exp
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       JOIN documents d ON d.id = o.document_id
       JOIN sources s ON s.id = d.source_id
       WHERE o.duplicate_group_id IS NULL
         AND o.review_status <> 'rejected'
         AND COALESCE(o.verification_status,'pending') <> 'rejected'
         AND COALESCE(o.verification_polarity,'positive') <> 'negative'
       GROUP BY po.practice_id
     ) sub
     WHERE p.id = sub.practice_id`
  );
}

async function main() {
  console.log("[1/5] Deduplicating duplicate (practice, canonical_url) observations...");
  const deduped = await deduplicateSamePracticeUrls();
  console.log(`      Marked ${deduped} duplicate observations non-destructively.`);

  const verifySummary = await runVerificationPass();
  console.log("      Verification summary:", verifySummary);

  const editorialSummary = await runEditorialNatureReview();
  console.log("      Editorial summary:", editorialSummary);

  console.log("[4/5] Refreshing defensible independence metrics & verified adoption maturity...");
  await refreshIndependenceMetrics();

  console.log("[5/5] Recalculating strictly monitored-cohort trends (v3.0)...");
  const trends = await recalculateAllTrends();
  console.log("      Trends:", trends);

  const totalCost = verifySummary.costUsd + editorialSummary.costUsd;
  console.log(`\n=== INTEGRITY OVERHAUL COMPLETE (cost=$${totalCost.toFixed(4)}) ===`);
}

main()
  .catch((err) => {
    console.error("Integrity overhaul failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
