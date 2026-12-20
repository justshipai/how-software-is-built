import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  validateAndCleanEvidence,
  type RawEvidenceAuditInput,
} from "@/pipeline/validate-evidence";
import { evaluateCredibleMomentum } from "@/pipeline/trends";
import { evaluatePracticeGranularity } from "@/pipeline/granularity";
import { containsEditorialFiller } from "@/pipeline/synthesise";

interface EvalCase {
  id: string;
  description: string;
  input: RawEvidenceAuditInput;
  expected: {
    implementingPractitioner?: string | null;
    implementingOrganisation?: string | null;
    evidenceOrigin?: string;
    commercialAffiliation?: string | null;
    isVendorContent?: boolean;
    adoptionMaturity?: string;
    reportedOutcomeNull?: boolean;
  };
}

const cases = JSON.parse(
  fs.readFileSync(
    path.resolve(process.cwd(), "tests/fixtures/evidence-eval-cases.json"),
    "utf8"
  )
) as EvalCase[];

describe("Intelligence Pipeline Quality Evaluation (Spec §2, §3, §9)", () => {
  for (const c of cases) {
    it(`[${c.id}] ${c.description}`, () => {
      const res = validateAndCleanEvidence(c.input);

      if (c.expected.implementingPractitioner !== undefined) {
        expect(res.implementingPractitioner).toBe(c.expected.implementingPractitioner);
      }
      if (c.expected.implementingOrganisation !== undefined) {
        expect(res.implementingOrganisation).toBe(c.expected.implementingOrganisation);
      }
      if (c.expected.evidenceOrigin !== undefined) {
        expect(res.evidenceOrigin).toBe(c.expected.evidenceOrigin);
      }
      if (c.expected.commercialAffiliation !== undefined) {
        expect(res.commercialAffiliation).toBe(c.expected.commercialAffiliation);
      }
      if (c.expected.isVendorContent !== undefined) {
        expect(res.isVendorContent).toBe(c.expected.isVendorContent);
      }
      if (c.expected.adoptionMaturity !== undefined) {
        expect(res.adoptionMaturity).toBe(c.expected.adoptionMaturity);
      }
      if (c.expected.reportedOutcomeNull !== undefined) {
        expect(res.reportedOutcome === null).toBe(c.expected.reportedOutcomeNull);
      }
    });
  }

  it("enforces chart-label agreement: flat 1,1,1,1 series is NEVER labelled gaining_traction", () => {
    const flat = evaluateCredibleMomentum({
      totalDeduplicatedObs: 5,
      independentSources: 3,
      verifiedImplCount: 5,
      trailing12mBuckets: [
        { periodStart: "2026-06-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 100, publisherCount: 1 },
        { periodStart: "2026-08-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 100, publisherCount: 1 },
        { periodStart: "2026-10-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 100, publisherCount: 1 },
        { periodStart: "2026-11-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 100, publisherCount: 1 },
        { periodStart: "2026-12-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 100, publisherCount: 1 },
      ],
    });
    expect(flat.momentumLabel).toBe("sustained_interest");
    expect(flat.hasCredibleChart).toBe(true);
  });

  it("enforces minimum evidence gate: 2 monthly buckets returns early_signal and hides sparkline", () => {
    const sparse = evaluateCredibleMomentum({
      totalDeduplicatedObs: 4,
      independentSources: 2,
      verifiedImplCount: 2,
      trailing12mBuckets: [
        { periodStart: "2026-11-01", rawCount: 1, normalisedRate: 0.01, eligibleCorpus: 100 },
        { periodStart: "2026-12-01", rawCount: 3, normalisedRate: 0.03, eligibleCorpus: 100 },
      ],
    });
    expect(sparse.momentumLabel).toBe("early_signal");
    expect(sparse.hasCredibleChart).toBe(false);
  });

  it("correctly labels genuinely accelerating multi-source series as gaining_traction", () => {
    const rising = evaluateCredibleMomentum({
      totalDeduplicatedObs: 9,
      independentSources: 4,
      verifiedImplCount: 6,
      trailing12mBuckets: [
        { periodStart: "2026-06-01", rawCount: 1, normalisedRate: 0.01, eligibleCorpus: 100 },
        { periodStart: "2026-08-01", rawCount: 1, normalisedRate: 0.01, eligibleCorpus: 100 },
        { periodStart: "2026-11-01", rawCount: 3, normalisedRate: 0.03, eligibleCorpus: 100 },
        { periodStart: "2026-12-01", rawCount: 4, normalisedRate: 0.04, eligibleCorpus: 100 },
      ],
    });
    expect(rising.momentumLabel).toBe("gaining_traction");
    expect(rising.hasCredibleChart).toBe(true);
  });

  it("rejects evergreen Git fundamentals and generic editorial filler", () => {
    const evergreen = evaluatePracticeGranularity({
      name: "Amending commits with git commit --amend",
      description: "Developers amend their last commit using git.",
      method: "Run git commit --amend in terminal",
    });
    expect(evergreen.passed).toBe(false);

    expect(containsEditorialFiller("This streamlines workflows and unlocks creativity.")).toBe(true);
    expect(
      containsEditorialFiller(
        "AI code review is shifting towards risk-based triage rather than mandatory human approval."
      )
    ).toBe(false);
  });
});
