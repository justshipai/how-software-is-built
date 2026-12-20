/**
 * Independent forensic evidence verifier for Builder Trends.
 *
 * Extraction optimises for recall; verification independently challenges
 * every candidate observation BEFORE it counts toward practice examples,
 * adoption maturity, or momentum calculations.
 *
 * Preserves the original observation, logs every verdict in `evidence_verifications`,
 * and distinguishes strictly between:
 *  1. capability_availability
 *  2. educational_explanation
 *  3. recommendation
 *  4. experiment
 *  5. actual_implementation
 *  6. repeated_usage
 *  7. documented_outcome
 *  8. irrelevant_or_wrong
 */
import { z } from "zod";
import { getPool } from "@/db/pool";
import { callStructuredLlm } from "./llm";

export const VERIFIER_MODEL_VERSION = "v1.0-forensic-verifier";

export const VerificationDecisionSchema = z.object({
  decision: z.enum(["accepted", "reclassified", "rejected", "needs_review"]),
  evidenceCategory: z.enum([
    "capability_availability",
    "educational_explanation",
    "recommendation",
    "experiment",
    "actual_implementation",
    "repeated_usage",
    "documented_outcome",
    "irrelevant_or_wrong",
  ]),
  polarity: z.enum(["positive", "negative", "hypothetical", "ambiguous"]),
  supportsSpecificPractice: z.boolean(),
  quoteSubstantiates: z.boolean(),
  actualUsageOccurred: z.boolean(),
  recommendedAdoptionStage: z
    .string()
    .nullable()
    .optional()
    .transform((s) => {
      const k = (s ?? "").trim().toLowerCase();
      if (k.includes("team") || k.includes("organis")) return "adopted_by_team" as const;
      if (k.includes("regular") || k.includes("repeated")) return "regularly_used" as const;
      if (k.includes("implement")) return "implemented" as const;
      if (k.includes("experiment")) return "experimented_with" as const;
      return "demonstrated" as const;
    })
    .pipe(
      z.enum([
        "demonstrated",
        "experimented_with",
        "implemented",
        "regularly_used",
        "adopted_by_team",
      ])
    ),
  outcomeSupported: z.boolean().default(false),
  reasoning: z.string().transform((s) => s.slice(0, 420)),
});

export type VerificationDecision = z.infer<typeof VerificationDecisionSchema>;

/**
 * Deterministic pre-checks for blatantly negated/contradictory quotes or
 * non-usage patterns before invoking the LLM verifier.
 */
export function deterministicNegationCheck(
  excerpt: string,
  practiceName: string
): { flaggedNegative: boolean; reason?: string } {
  const lower = excerpt.toLowerCase();
  const negPatterns = [
    /\bnever tested\b/i,
    /\bdid not test\b/i,
    /\bdidn't test\b/i,
    /\bno user testing\b/i,
    /\bwithout testing\b/i,
    /\bwe don't (?:actually )?use\b/i,
    /\bnot yet implemented\b/i,
  ];
  for (const pat of negPatterns) {
    if (pat.test(lower)) {
      return {
        flaggedNegative: true,
        reason: `Supporting excerpt contains explicit negation (${pat.source}) contradicting positive usage for '${practiceName}'.`,
      };
    }
  }
  return { flaggedNegative: false };
}

/**
 * Maps verified evidenceCategory to the maximum permissible adoption_stage.
 * Prevents educational explanations, recommendations, or capabilities from ever
 * inflating implementation or repeated-usage maturity.
 */
export function capAdoptionStageByCategory(
  category: VerificationDecision["evidenceCategory"],
  proposed: VerificationDecision["recommendedAdoptionStage"]
): VerificationDecision["recommendedAdoptionStage"] {
  if (
    category === "capability_availability" ||
    category === "educational_explanation" ||
    category === "recommendation" ||
    category === "irrelevant_or_wrong"
  ) {
    return "demonstrated";
  }
  if (category === "experiment") {
    return "experimented_with";
  }
  if (category === "actual_implementation") {
    return proposed === "experimented_with" ? "experimented_with" : "implemented";
  }
  if (category === "repeated_usage" || category === "documented_outcome") {
    return proposed === "adopted_by_team" ? "adopted_by_team" : "regularly_used";
  }
  return "demonstrated";
}

export async function verifyLinkedObservation(params: {
  observationId: string;
  practiceId: string;
  practiceName: string;
  practiceShortDescription: string;
  originalAdoptionStage: string;
  originalEvidenceType: string;
  originalReportedOutcome: string | null;
  candidateName: string;
  supportingExcerpt: string;
  documentTitle: string;
  documentContext: string;
  sourceName: string;
  sourceUrl: string;
}): Promise<{ decision: VerificationDecision; costUsd: number }> {
  const pool = getPool();

  // 1. Deterministic negation guard (zero LLM cost)
  const negCheck = deterministicNegationCheck(
    params.supportingExcerpt,
    params.practiceName
  );
  if (negCheck.flaggedNegative) {
    const detDecision: VerificationDecision = {
      decision: "rejected",
      evidenceCategory: "irrelevant_or_wrong",
      polarity: "negative",
      supportsSpecificPractice: false,
      quoteSubstantiates: false,
      actualUsageOccurred: false,
      recommendedAdoptionStage: "demonstrated",
      outcomeSupported: false,
      reasoning: negCheck.reason ?? "Explicit negation in excerpt.",
    };
    await persistVerification(params, detDecision, "deterministic-negation-guard");
    return { decision: detDecision, costUsd: 0 };
  }

  // 2. Build tight surrounding context around the supporting quote
  const lowerDoc = params.documentContext.toLowerCase();
  const needle = params.supportingExcerpt.toLowerCase().slice(0, 40);
  const hitPos = needle.length >= 12 ? lowerDoc.indexOf(needle) : -1;
  const surrounding =
    hitPos !== -1
      ? params.documentContext.slice(
          Math.max(0, hitPos - 600),
          Math.min(params.documentContext.length, hitPos + 1200)
        )
      : params.documentContext.slice(0, 1800);

  const res = await callStructuredLlm({
    tier: "fast",
    operation: "relevance",
    schema: VerificationDecisionSchema,
    systemPrompt: `You are a skeptical, independent forensic evidence verifier for Builder Trends.
Your job is to CHALLENGE whether this source genuinely supports the assigned practice and adoption classification.

STRICT RULES:
1. Semantic precision: Reject if the activity is actually a DIFFERENT method (e.g. moderated/in-person/live testing is NOT unmoderated testing; general usability testing is NOT unmoderated testing; writing unit tests is NOT deterministic simulation testing).
2. Negation/non-usage: Reject if polarity is negative (e.g. "never tested", "didn't do this", "we stopped using").
3. Educational vs implementation: An article explaining a concept ("What is X?", "Usability 101", "Guide to X") or recommending an approach is "educational_explanation" or "recommendation" — NOT "actual_implementation" or "repeated_usage".
4. Single experiment != repeated use.
5. Never approve unsubstantiated outcomes.
6. Decision values:
   - "rejected": wrong practice, negated, contradictory, or unsubstantiated noise.
   - "reclassified": supports the practice, BUT claimed adoption/category was overstated (e.g. educational explanation labelled implementation).
   - "accepted": accurately supports the specific practice AND claimed stage.
   - "needs_review": genuinely ambiguous.

Return strict JSON with EXACT keys:
{
  "decision": "accepted" | "reclassified" | "rejected" | "needs_review",
  "evidenceCategory": "capability_availability" | "educational_explanation" | "recommendation" | "experiment" | "actual_implementation" | "repeated_usage" | "documented_outcome" | "irrelevant_or_wrong",
  "polarity": "positive" | "negative" | "hypothetical" | "ambiguous",
  "supportsSpecificPractice": true | false,
  "quoteSubstantiates": true | false,
  "actualUsageOccurred": true | false,
  "recommendedAdoptionStage": "demonstrated" | "experimented_with" | "implemented" | "regularly_used" | "adopted_by_team",
  "outcomeSupported": true | false,
  "reasoning": "1-2 crisp sentences explaining your decision"
}`,
    userPrompt: `Assigned practice: "${params.practiceName}" — ${params.practiceShortDescription}
Candidate name: "${params.candidateName}"
Claimed adoption stage: ${params.originalAdoptionStage}
Claimed evidence type: ${params.originalEvidenceType}
Claimed outcome: ${params.originalReportedOutcome ?? "none"}
Source: ${params.sourceName} | Title: "${params.documentTitle}"
URL: ${params.sourceUrl}

Supporting quotation:
"${params.supportingExcerpt}"

Surrounding context:
${surrounding}`,
  });

  const raw = res.data;
  // Enforce hard deterministic caps on top of LLM decision
  const finalStage = capAdoptionStageByCategory(
    raw.evidenceCategory,
    raw.recommendedAdoptionStage
  );

  let finalDecision = raw.decision;
  if (!raw.supportsSpecificPractice || raw.polarity === "negative" || raw.evidenceCategory === "irrelevant_or_wrong") {
    finalDecision = "rejected";
  } else if (finalStage !== params.originalAdoptionStage && finalDecision === "accepted") {
    finalDecision = "reclassified";
  }

  const normalized: VerificationDecision = {
    ...raw,
    decision: finalDecision,
    recommendedAdoptionStage: finalStage,
  };

  await persistVerification(params, normalized, `gpt-4o-mini:${VERIFIER_MODEL_VERSION}`);

  // Update live observation state while keeping original decision in evidence_verifications
  const newReviewStatus =
    finalDecision === "rejected"
      ? "rejected"
      : finalDecision === "needs_review"
        ? "needs_review"
        : "approved";

  await pool.query(
    `UPDATE observations
     SET verification_status = $1,
         verification_category = $2,
         verification_polarity = $3,
         verification_reason = $4,
         verification_model = $5,
         verified_at = NOW(),
         adoption_stage = CASE WHEN $1 IN ('accepted','reclassified') THEN $6 ELSE adoption_stage END,
         reported_outcome = CASE WHEN $7 THEN reported_outcome ELSE NULL END,
         review_status = $8
     WHERE id = $9`,
    [
      finalDecision,
      normalized.evidenceCategory,
      normalized.polarity,
      normalized.reasoning,
      `gpt-4o-mini:${VERIFIER_MODEL_VERSION}`,
      normalized.recommendedAdoptionStage,
      normalized.outcomeSupported,
      newReviewStatus,
      params.observationId,
    ]
  );

  return { decision: normalized, costUsd: res.costUsd };
}

async function persistVerification(
  params: {
    observationId: string;
    practiceId: string;
    originalAdoptionStage: string;
    originalEvidenceType: string;
    originalReportedOutcome: string | null;
  },
  decision: VerificationDecision,
  modelVersion: string
) {
  const pool = getPool();
  await pool.query(
    `INSERT INTO evidence_verifications (
      observation_id, practice_id, original_adoption_stage, original_evidence_type,
      original_reported_outcome, decision, evidence_category, polarity,
      supports_specific_practice, quote_substantiates, actual_usage_occurred,
      recommended_adoption_stage, outcome_supported, reasoning, model_version
    ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
    [
      params.observationId,
      params.practiceId,
      params.originalAdoptionStage,
      params.originalEvidenceType,
      params.originalReportedOutcome,
      decision.decision,
      decision.evidenceCategory,
      decision.polarity,
      decision.supportsSpecificPractice,
      decision.quoteSubstantiates,
      decision.actualUsageOccurred,
      decision.recommendedAdoptionStage,
      decision.outcomeSupported,
      decision.reasoning,
      modelVersion,
    ]
  );
  if (decision.decision === "rejected") {
    await pool.query(
      `UPDATE observations
       SET verification_status = 'rejected',
           verification_category = $1,
           verification_polarity = $2,
           verification_reason = $3,
           verification_model = $4,
           verified_at = NOW(),
           review_status = 'rejected'
       WHERE id = $5`,
      [
        decision.evidenceCategory,
        decision.polarity,
        decision.reasoning,
        modelVersion,
        params.observationId,
      ]
    );
  }
}
