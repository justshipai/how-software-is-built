import { z } from "zod";

export const DISCIPLINES = ["product", "design", "engineering"] as const;
export type Discipline = (typeof DISCIPLINES)[number];

export const EVIDENCE_TYPES = [
  "demonstration",
  "case_study",
  "repository",
  "skill_file",
  "workflow_template",
  "practitioner_account",
  "engineering_blog",
  "community_discussion",
  "job_description",
] as const;
export type EvidenceType = (typeof EVIDENCE_TYPES)[number];

export const ADOPTION_STAGES = [
  "attention",
  "experimentation",
  "implementation",
  "repeated_use",
  "organisational_adoption",
] as const;
export type AdoptionStage = (typeof ADOPTION_STAGES)[number];

export const ADOPTION_STAGE_LEVEL: Record<AdoptionStage, number> = {
  attention: 1,
  experimentation: 2,
  implementation: 3,
  repeated_use: 4,
  organisational_adoption: 5,
};

export const ADOPTION_STAGE_LABEL: Record<AdoptionStage, string> = {
  attention: "Attention (Level 1)",
  experimentation: "Experimentation (Level 2)",
  implementation: "Implementation (Level 3)",
  repeated_use: "Repeated use (Level 4)",
  organisational_adoption: "Organisational adoption (Level 5)",
};

export const TREND_STAGES = [
  "early_signal",
  "emerging",
  "accelerating",
  "established",
  "stable",
  "declining",
  "insufficient_data",
] as const;
export type TrendStage = (typeof TREND_STAGES)[number];

export const AUTOMATION_LEVELS = [
  "manual",
  "non_ai_automated",
  "ai_assisted",
  "ai_autonomous",
  "hybrid",
] as const;
export type AutomationLevel = (typeof AUTOMATION_LEVELS)[number];

export const TECHNOLOGY_TYPES = ["ai_enabled", "non_ai", "hybrid"] as const;
export type TechnologyType = (typeof TECHNOLOGY_TYPES)[number];

export const PUBLICATION_STATUSES = [
  "draft",
  "in_review",
  "published",
  "merged",
  "unpublished",
] as const;
export type PublicationStatus = (typeof PUBLICATION_STATUSES)[number];

export const REVIEW_STATUSES = [
  "pending",
  "approved",
  "rejected",
  "needs_review",
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

export const SOURCE_FAMILIES = [
  "github",
  "hacker_news",
  "devto",
  "rss",
  "n8n",
  "podcast",
  "community",
  "job_board",
] as const;
export type SourceFamily = (typeof SOURCE_FAMILIES)[number];

export interface WorkflowStep {
  step: number;
  title: string;
  detail: string;
  variant?: string;
}

export interface EvidenceBackedClaim {
  claim: string;
  claimType: "reported_outcome" | "documented_challenge" | "trade_off" | "potential_benefit";
  supportingObservationIds: string[];
}

export interface Practice {
  id: string;
  slug: string;
  name: string;
  aliases: string[];
  shortDescription: string;
  description: string;
  whatItChanges: string;
  disciplines: Discipline[];
  categories: string[];
  inputs: string[];
  outputs: string[];
  methods: string[];
  replaces: string[];
  artefacts: string[];
  workflow: WorkflowStep[];
  benefits: EvidenceBackedClaim[];
  limitations: EvidenceBackedClaim[];
  automationLevel: AutomationLevel;
  technologyType: TechnologyType;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  observationCount: number;
  independentSourceCount: number;
  practitionerCount: number;
  highestAdoptionStage: AdoptionStage;
  trendStage: TrendStage;
  momentumScore: number | null;
  confidenceScore: number | null;
  growth30d: number | null;
  growth90d: number | null;
  growth365d: number | null;
  earlySignalNote: string | null;
  publicationStatus: PublicationStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Observation {
  id: string;
  documentId: string;
  practiceId: string | null;
  candidateName: string;
  description: string;
  disciplines: Discipline[];
  activityCategory: string | null;
  practitionerName: string | null;
  practitionerRole: string | null;
  organisationName: string | null;
  evidenceType: EvidenceType;
  adoptionStage: AdoptionStage;
  supportingExcerpt: string;
  sourceUrl: string;
  publishedAt: string | null;
  inputs: string[];
  outputs: string[];
  method: string | null;
  replaces: string[];
  tools: string[];
  reportedOutcome: string | null;
  extractionConfidence: number;
  evidenceSpecificity: number;
  duplicateGroupId: string | null;
  reviewStatus: ReviewStatus;
  extractedAt: string;
}

export interface TrendSnapshot {
  practiceId: string;
  periodStart: string;
  periodEnd: string;
  bucketGranularity: "week" | "month";
  rawObservationCount: number;
  normalisedObservationRate: number;
  eligibleCorpusCount: number;
  practitionerCount: number;
  independentSourceCount: number;
  implementationCount: number;
  adoptionEvidenceCount: number;
  momentumScore: number | null;
  growthRate: number | null;
  confidenceScore: number | null;
  methodologyVersion: string;
  coverageVersion: string;
}

// ============================================================================
// Zod Schemas for Structured LLM Outputs & API Validation
// ============================================================================

const clippedString = (max: number) =>
  z.string().transform((s) => s.trim().slice(0, max));

export const RelevanceTriageSchema = z.object({
  is_relevant: z.boolean(),
  relevance_score: z.number().min(0).max(1),
  reason: clippedString(1000).pipe(z.string().min(1)),
});

export type RelevanceTriageResult = z.infer<typeof RelevanceTriageSchema>;

const DisciplineArraySchema = z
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
      .filter((x): x is Discipline => x !== null);
    const unique = Array.from(new Set(mapped));
    return unique.length > 0 ? unique.slice(0, 3) : (["engineering"] as Discipline[]);
  })
  .pipe(z.array(z.enum(DISCIPLINES)).min(1).max(3));

const EvidenceTypeCoerced = z
  .string()
  .transform((s): EvidenceType => {
    const k = s.trim().toLowerCase().replace(/[\s-]+/g, "_");
    if ((EVIDENCE_TYPES as readonly string[]).includes(k)) return k as EvidenceType;
    if (k.includes("repo") || k.includes("github")) return "repository";
    if (k.includes("skill")) return "skill_file";
    if (k.includes("workflow") || k.includes("template")) return "workflow_template";
    if (k.includes("demo") || k.includes("video")) return "demonstration";
    if (k.includes("case")) return "case_study";
    if (k.includes("blog") || k.includes("article")) return "engineering_blog";
    if (k.includes("discuss") || k.includes("forum") || k.includes("comment"))
      return "community_discussion";
    if (k.includes("job")) return "job_description";
    return "practitioner_account";
  });

export const ExtractedObservationSchema = z.object({
  practice_candidate: clippedString(160).pipe(z.string().min(6)),
  description: clippedString(600).pipe(z.string().min(15)),
  disciplines: DisciplineArraySchema,
  activity: clippedString(100).pipe(z.string().min(2)),
  inputs: z
    .array(clippedString(160))
    .nullable()
    .optional()
    .transform((a) => (a ?? []).filter(Boolean).slice(0, 8)),
  method: clippedString(400).pipe(z.string().min(2)),
  outputs: z
    .array(clippedString(160))
    .nullable()
    .optional()
    .transform((a) => (a ?? []).filter(Boolean).slice(0, 8)),
  replaces: z
    .array(clippedString(160))
    .nullable()
    .optional()
    .transform((a) => (a ?? []).filter(Boolean).slice(0, 6)),
  tools: z
    .array(clippedString(80))
    .nullable()
    .optional()
    .transform((a) => (a ?? []).filter(Boolean).slice(0, 12)),
  evidence_type: EvidenceTypeCoerced,
  adoption_stage: z.enum(ADOPTION_STAGES),
  practitioner_name: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 120) : null)),
  practitioner_role: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 120) : null)),
  organisation_name: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 120) : null)),
  reported_outcome: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 400) : null)),
  supporting_excerpt: clippedString(800).pipe(z.string().min(5)),
  technology_type: z
    .string()
    .optional()
    .transform((s) => {
      const k = (s ?? "").toLowerCase();
      if (k.includes("non") || k.includes("manual")) return "non_ai" as const;
      if (k.includes("hybrid")) return "hybrid" as const;
      return "ai_enabled" as const;
    })
    .pipe(z.enum(TECHNOLOGY_TYPES)),
  automation_level: z
    .string()
    .optional()
    .transform((s) => {
      const k = (s ?? "").toLowerCase();
      if (k.includes("manual")) return "manual" as const;
      if (k.includes("non_ai") || k.includes("non-ai") || k.includes("deterministic")) return "non_ai_automated" as const;
      if (k.includes("auto")) return "ai_autonomous" as const;
      if (k.includes("hybrid")) return "hybrid" as const;
      return "ai_assisted" as const;
    })
    .pipe(z.enum(AUTOMATION_LEVELS)),
  confidence: z.number().min(0).max(1),
  specificity: z.number().min(0).max(1),
});

export type ExtractedObservation = z.infer<typeof ExtractedObservationSchema>;

export const ExtractionResponseSchema = z.object({
  observations: z.array(ExtractedObservationSchema).max(12),
});

export type ExtractionResponse = z.infer<typeof ExtractionResponseSchema>;

export const PracticeResolutionDecisionSchema = z.object({
  decision: z.enum(["attach", "create_new", "related_new", "needs_review"]),
  target_practice_id: z.string().uuid().nullable().optional().default(null),
  canonical_name: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 140) : null)),
  short_description: z
    .string()
    .nullable()
    .optional()
    .transform((s) => (s ? s.trim().slice(0, 260) : null)),
  rationale: clippedString(1000).pipe(z.string().min(5)),
  confidence: z.number().min(0).max(1),
});

export type PracticeResolutionDecision = z.infer<
  typeof PracticeResolutionDecisionSchema
>;

export const CommunitySubmissionSchema = z.object({
  activityDescription: z.string().min(15).max(300),
  howPerformed: z.string().min(20).max(2000),
  toolsUsed: z.array(z.string().min(1).max(60)).max(15).default([]),
  hasTried: z.boolean(),
  supportingUrl: z.string().url().optional().or(z.literal("")),
  contributorRole: z.string().max(100).optional(),
  contributorOrganisation: z.string().max(100).optional(),
});
