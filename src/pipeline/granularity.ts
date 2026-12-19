/**
 * Deterministic granularity & evidence grounding checks (Spec §4, §12.3, §26).
 * Prevents overly broad industry themes ("AI prototyping", "Agentic engineering")
 * and ungrounded excerpts from entering the canonical practice catalogue.
 */

const OVERLY_BROAD_THEMES = new Set([
  "ai prototyping",
  "ai customer research",
  "agentic engineering",
  "agentic development",
  "design automation",
  "automated testing",
  "product analytics",
  "ai documentation",
  "ai coding",
  "vibe coding",
  "prompt engineering",
  "ai design",
  "ai product management",
  "machine learning",
  "devops automation",
  "ci/cd",
  "agile development",
  "user research",
  "design systems",
  "code review",
  "software testing",
  "llm evaluation",
]);

const ACTION_OR_WORKFLOW_INDICATORS =
  /\b(using|from|with|via|generating|replacing|extracting|running|converting|testing|creating|automating|simulating|maintaining|reviewing|investigating|detecting|updating|building|shipping|designing|prototyping|mapping|clustering|writing|auditing|reproducing)\b/i;

const EVERGREEN_BASIC_PATTERNS =
  /\b(git commit --amend|git merge to integrate|git rebase basics|git push|git pull|using git status)\b/i;

export interface GranularityVerdict {
  passed: boolean;
  reasons: string[];
}

export function evaluatePracticeGranularity(candidate: {
  name: string;
  description: string;
  method?: string | null;
  inputs?: string[];
  outputs?: string[];
}): GranularityVerdict {
  const reasons: string[] = [];
  const normalised = candidate.name.trim().toLowerCase().replace(/\s+/g, " ");

  if (OVERLY_BROAD_THEMES.has(normalised)) {
    reasons.push(`Candidate name '${candidate.name}' is an overly broad industry theme.`);
  }

  if (EVERGREEN_BASIC_PATTERNS.test(candidate.name)) {
    reasons.push(`Candidate '${candidate.name}' is a baseline evergreen command rather than an emerging practice.`);
  }

  const wordCount = normalised.split(" ").filter(Boolean).length;
  if (wordCount < 3) {
    reasons.push(
      `Candidate name '${candidate.name}' has only ${wordCount} words; practices must name a specific activity.`
    );
  }

  if (
    !ACTION_OR_WORKFLOW_INDICATORS.test(candidate.name) &&
    !ACTION_OR_WORKFLOW_INDICATORS.test(candidate.description)
  ) {
    reasons.push("Candidate lacks a clear, repeatable action or workflow verb.");
  }

  if (!candidate.method || candidate.method.trim().length < 6) {
    reasons.push("Candidate lacks a discernible method describing how the activity is performed.");
  }

  return {
    passed: reasons.length === 0,
    reasons,
  };
}

/**
 * Verifies that a supporting excerpt is genuinely grounded in the source document
 * (allowing minor whitespace/punctuation normalisation) to prevent hallucinated quotes.
 */
export function verifyExcerptGrounding(
  excerpt: string,
  documentText: string
): boolean {
  const cleanExcerpt = excerpt
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const cleanDoc = documentText
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleanExcerpt.length < 15) return false;
  if (cleanDoc.includes(cleanExcerpt)) return true;

  // Fallback token-overlap check (at least 75% of meaningful tokens present in document)
  const tokens = cleanExcerpt.split(" ").filter((t) => t.length >= 4);
  if (tokens.length < 3) return false;
  const matched = tokens.filter((t) => cleanDoc.includes(t)).length;
  return matched / tokens.length >= 0.75;
}
