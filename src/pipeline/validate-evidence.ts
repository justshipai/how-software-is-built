import { verifyExcerptGrounding } from "./granularity";

export const EVIDENCE_ORIGINS = [
  "independent_practitioner",
  "company_team_account",
  "vendor_case_study",
  "vendor_announcement",
  "tutorial_or_demo",
  "template_or_repo",
  "commentary",
] as const;

export type EvidenceOrigin = (typeof EVIDENCE_ORIGINS)[number];

export const EVIDENCE_ORIGIN_LABEL: Record<EvidenceOrigin, string> = {
  independent_practitioner: "Independent practitioner",
  company_team_account: "Company team account",
  vendor_case_study: "Vendor case study",
  vendor_announcement: "Vendor announcement",
  tutorial_or_demo: "Tutorial or demonstration",
  template_or_repo: "Template or repository",
  commentary: "Commentary",
};

export const ADOPTION_MATURITY_VALUES = [
  "demonstrated",
  "experimented_with",
  "implemented",
  "regularly_used",
  "adopted_by_team",
] as const;

export type AdoptionMaturity = (typeof ADOPTION_MATURITY_VALUES)[number];

export const MOMENTUM_LABELS = [
  "gaining_traction",
  "sustained_interest",
  "early_signal",
  "insufficient_data",
] as const;

export type MomentumLabel = (typeof MOMENTUM_LABELS)[number];

export const MOMENTUM_DISPLAY_LABEL: Record<MomentumLabel, string> = {
  gaining_traction: "Gaining traction",
  sustained_interest: "Sustained interest",
  early_signal: "Early signal",
  insufficient_data: "Insufficient data",
};

/**
 * Known publications / newsletters where the author writes ABOUT practices
 * across the industry rather than reporting their own product team's internal adoption.
 */
const EDITORIAL_PUBLICATION_HOSTS = [
  "lennysnewsletter.com",
  "pragmaticengineer.com",
  "departmentofproduct.substack.com",
  "news.aakashg.com",
  "nngroup.com",
  "uxdesign.cc",
  "smashingmagazine.com",
  "producttalk.org",
  "martinfowler.com",
  "svpg.com",
  "mindtheproduct.com",
];

const VENDOR_HOSTS: Array<{ host: string; vendor: string; defaultOrigin: EvidenceOrigin }> = [
  { host: "n8n.io", vendor: "n8n", defaultOrigin: "template_or_repo" },
  { host: "github.blog", vendor: "GitHub", defaultOrigin: "vendor_announcement" },
  { host: "figma.com", vendor: "Figma", defaultOrigin: "vendor_announcement" },
  { host: "intercom.com", vendor: "Intercom", defaultOrigin: "company_team_account" },
  { host: "anthropic.com", vendor: "Anthropic", defaultOrigin: "company_team_account" },
  { host: "openai.com", vendor: "OpenAI", defaultOrigin: "vendor_announcement" },
  { host: "vercel.com", vendor: "Vercel", defaultOrigin: "company_team_account" },
  { host: "cursor.com", vendor: "Cursor", defaultOrigin: "vendor_announcement" },
  { host: "linear.app", vendor: "Linear", defaultOrigin: "company_team_account" },
  { host: "replit.com", vendor: "Replit", defaultOrigin: "vendor_announcement" },
  { host: "notion.so", vendor: "Notion", defaultOrigin: "vendor_announcement" },
  { host: "stripe.com", vendor: "Stripe", defaultOrigin: "company_team_account" },
];

export interface RawEvidenceAuditInput {
  sourceUrl: string;
  sourceFamily: string;
  sourceName: string;
  sourceAuthor: string | null;
  practitionerName: string | null;
  organisationName: string | null;
  evidenceType: string;
  adoptionStage: string;
  reportedOutcome: string | null;
  supportingExcerpt: string;
  documentText: string;
  documentTitle: string;
}

export interface ValidatedEvidenceResult {
  sourceAuthor: string | null;
  sourcePublisher: string;
  implementingPractitioner: string | null;
  implementingOrganisation: string | null;
  evidenceOrigin: EvidenceOrigin;
  commercialAffiliation: string | null;
  isVendorContent: boolean;
  adoptionMaturity: AdoptionMaturity;
  reportedOutcome: string | null;
  validationFlags: string[];
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}

function mapLegacyStage(stage: string): AdoptionMaturity {
  switch (stage) {
    case "adopted_by_team":
    case "organisational_adoption":
      return "adopted_by_team";
    case "regularly_used":
    case "repeated_use":
      return "regularly_used";
    case "implemented":
    case "implementation":
      return "implemented";
    case "experimented_with":
    case "experimentation":
      return "experimented_with";
    default:
      return "demonstrated";
  }
}

const GENERIC_OUTCOME_FILLER =
  /\b(enhances? (workflow )?efficiency|streamlines? workflows?|unlocks? creativity|improves? productivity|saves? time and effort|boosts? productivity|makes? it easier|better results|faster development|improved collaboration|reduces? manual effort)\b/i;

const CONCRETE_OUTCOME_SIGNAL =
  /(\d+%|\d+\s*(hours?|mins?|minutes?|days?|weeks?|x|times|bugs?|prs?|tickets?|seconds?)|cut\s+from|reduced\s+from|dropped\s+from|went\s+from|zero\s+regressions|in\s+production)/i;

/**
 * Deterministic evidence validation & attribution cleaner (Spec §2 & §9).
 * Separates source author/publisher from implementing practitioner/organisation,
 * classifies the 7 evidence origins, prevents template/announcement adoption inflation,
 * and rejects unsubstantiated outcome claims.
 */
export function validateAndCleanEvidence(
  input: RawEvidenceAuditInput
): ValidatedEvidenceResult {
  const flags: string[] = [];
  const host = getHostname(input.sourceUrl);
  const titleAndText = `${input.documentTitle}\n${input.documentText}`;

  // 1. Identify evidence origin & commercial affiliation
  let evidenceOrigin: EvidenceOrigin = "independent_practitioner";
  let commercialAffiliation: string | null = null;
  let isVendorContent = false;

  const vendorMatch = VENDOR_HOSTS.find((v) => host.endsWith(v.host));
  const isEditorialPub = EDITORIAL_PUBLICATION_HOSTS.some((h) => host.endsWith(h));

  if (input.sourceFamily === "n8n" || input.evidenceType === "workflow_template") {
    evidenceOrigin = "template_or_repo";
    commercialAffiliation = host.endsWith("n8n.io") ? "n8n" : null;
    isVendorContent = true;
  } else if (
    input.sourceFamily === "github" ||
    input.evidenceType === "repository" ||
    input.evidenceType === "skill_file"
  ) {
    evidenceOrigin = "template_or_repo";
    isVendorContent = false;
  } else if (vendorMatch) {
    commercialAffiliation = vendorMatch.vendor;
    isVendorContent = true;
    const isAnnouncement =
      /\b(announcing|introducing|now available|launching|new feature|generally available|ga release|today we'?re launching)\b/i.test(
        input.documentTitle
      );
    const isCaseStudy = /\b(how .+ uses|case study|customer story)\b/i.test(
      input.documentTitle
    );
    evidenceOrigin = isAnnouncement
      ? "vendor_announcement"
      : isCaseStudy
        ? "vendor_case_study"
        : vendorMatch.defaultOrigin;
  } else if (
    input.evidenceType === "demonstration" ||
    /\b(tutorial|how to build|step-by-step guide|walkthrough|getting started)\b/i.test(
      input.documentTitle
    )
  ) {
    evidenceOrigin = "tutorial_or_demo";
  } else if (
    input.evidenceType === "community_discussion" &&
    !/\b(we built|we use|our team|in production|i'?ve been using|at my company)\b/i.test(
      input.supportingExcerpt
    )
  ) {
    evidenceOrigin = "commentary";
  } else if (
    input.evidenceType === "engineering_blog" ||
    input.evidenceType === "case_study"
  ) {
    evidenceOrigin = isEditorialPub ? "commentary" : "company_team_account";
  }

  // 2. Separate source author from implementing practitioner
  const sourceAuthor = input.sourceAuthor?.trim() || null;
  let implementingPractitioner = input.practitionerName?.trim() || null;
  let implementingOrganisation = input.organisationName?.trim() || null;

  // If the publication is an industry newsletter/editorial outlet and the extracted
  // practitioner_name simply copied the article author, clear implementing_practitioner
  // unless the excerpt uses first-person implementation language.
  if (
    isEditorialPub &&
    implementingPractitioner &&
    sourceAuthor &&
    implementingPractitioner.toLowerCase() === sourceAuthor.toLowerCase() &&
    !/\b(i built|i use|we built|my workflow|our team)\b/i.test(input.supportingExcerpt)
  ) {
    implementingPractitioner = null;
    flags.push("cleared_editorial_author_as_practitioner");
  }

  // If implementing_organisation equals a generic platform name (GitHub, DEV, Hacker News, n8n), clear it
  if (
    implementingOrganisation &&
    /^(github|dev\.to|dev community|hacker news|y combinator|n8n|medium|substack|youtube|reddit)$/i.test(
      implementingOrganisation
    )
  ) {
    implementingOrganisation = null;
    flags.push("cleared_platform_as_organisation");
  }

  // 3. Enforce adoption maturity caps for non-adoption origins (Spec §2 & §3)
  let adoptionMaturity = mapLegacyStage(input.adoptionStage);
  if (
    evidenceOrigin === "template_or_repo" ||
    evidenceOrigin === "vendor_announcement" ||
    evidenceOrigin === "tutorial_or_demo" ||
    evidenceOrigin === "commentary"
  ) {
    if (
      adoptionMaturity === "regularly_used" ||
      adoptionMaturity === "adopted_by_team" ||
      adoptionMaturity === "implemented"
    ) {
      adoptionMaturity = "demonstrated";
      flags.push(`capped_adoption_for_${evidenceOrigin}`);
    }
  }

  // 4. Validate reported_outcome: strip unsubstantiated or generic filler outcomes
  let reportedOutcome = input.reportedOutcome?.trim() || null;
  if (reportedOutcome) {
    if (
      evidenceOrigin === "template_or_repo" ||
      evidenceOrigin === "vendor_announcement" ||
      evidenceOrigin === "tutorial_or_demo" ||
      evidenceOrigin === "commentary"
    ) {
      if (!CONCRETE_OUTCOME_SIGNAL.test(reportedOutcome)) {
        reportedOutcome = null;
        flags.push("cleared_theoretical_template_outcome");
      }
    }
  }
  if (reportedOutcome) {
    const isGenericFiller =
      GENERIC_OUTCOME_FILLER.test(reportedOutcome) &&
      !CONCRETE_OUTCOME_SIGNAL.test(reportedOutcome);
    const isGrounded = verifyExcerptGrounding(reportedOutcome, titleAndText);
    if (isGenericFiller) {
      reportedOutcome = null;
      flags.push("cleared_generic_filler_outcome");
    } else if (!isGrounded && reportedOutcome.length > 25) {
      reportedOutcome = null;
      flags.push("cleared_ungrounded_outcome");
    }
  }

  return {
    sourceAuthor,
    sourcePublisher: input.sourceName,
    implementingPractitioner,
    implementingOrganisation,
    evidenceOrigin,
    commercialAffiliation,
    isVendorContent,
    adoptionMaturity,
    reportedOutcome,
    validationFlags: flags,
  };
}
