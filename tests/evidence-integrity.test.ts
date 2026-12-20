import { describe, expect, it } from "vitest";
import {
  capAdoptionStageByCategory,
  deterministicNegationCheck,
} from "@/pipeline/verify-evidence";
import { evaluateCredibleMomentum } from "@/pipeline/trends";

describe("Evidence & momentum integrity regression suite", () => {
  it("catches explicit negation ('never tested') before LLM verification", () => {
    const res = deterministicNegationCheck(
      "the team never tested the design with real people before launch.",
      "Run unmoderated usability tests"
    );
    expect(res.flaggedNegative).toBe(true);
    expect(res.reason).toContain("negation");
  });

  it("caps educational explanations, recommendations, and capabilities at 'demonstrated'", () => {
    expect(capAdoptionStageByCategory("educational_explanation", "regularly_used")).toBe("demonstrated");
    expect(capAdoptionStageByCategory("recommendation", "implemented")).toBe("demonstrated");
    expect(capAdoptionStageByCategory("capability_availability", "adopted_by_team")).toBe("demonstrated");
    expect(capAdoptionStageByCategory("irrelevant_or_wrong", "implemented")).toBe("demonstrated");
  });

  it("caps single experiments at 'experimented_with' (never repeated_use)", () => {
    expect(capAdoptionStageByCategory("experiment", "regularly_used")).toBe("experimented_with");
    expect(capAdoptionStageByCategory("experiment", "adopted_by_team")).toBe("experimented_with");
  });

  it("blocks null rateChangePct and single-publisher bursts from triggering gaining_traction", () => {
    // Mirrors the exact run-unmoderated-usability-tests bug: [1, 6, 1] across only 2 publishers
    const burst = evaluateCredibleMomentum({
      totalDeduplicatedObs: 8,
      independentSources: 2,
      verifiedImplCount: 1,
      trailing12mBuckets: [
        { periodStart: "2026-10-01", rawCount: 1, verifiedImplCount: 0, normalisedRate: 0.00599, eligibleCorpus: 167, publisherCount: 1 },
        { periodStart: "2026-11-01", rawCount: 6, verifiedImplCount: 1, normalisedRate: 0.02439, eligibleCorpus: 246, publisherCount: 2 },
        { periodStart: "2026-12-01", rawCount: 1, verifiedImplCount: 0, normalisedRate: 0.00309, eligibleCorpus: 324, publisherCount: 1 },
      ],
      excludeIncompleteCurrentMonth: "2026-12-01",
    });
    expect(burst.momentumLabel).not.toBe("gaining_traction");
    expect(burst.hasCredibleChart).toBe(false);
    expect(burst.momentumExplanation).toContain("Not enough comparable");
  });

  it("rejects single-month spike collapse even with 3+ publishers", () => {
    const spike = evaluateCredibleMomentum({
      totalDeduplicatedObs: 9,
      independentSources: 4,
      verifiedImplCount: 3,
      trailing12mBuckets: [
        { periodStart: "2026-08-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.005, eligibleCorpus: 200, publisherCount: 1 },
        { periodStart: "2026-09-01", rawCount: 1, verifiedImplCount: 0, normalisedRate: 0.005, eligibleCorpus: 200, publisherCount: 1 },
        { periodStart: "2026-10-01", rawCount: 6, verifiedImplCount: 2, normalisedRate: 0.03, eligibleCorpus: 200, publisherCount: 3 },
        { periodStart: "2026-11-01", rawCount: 1, verifiedImplCount: 0, normalisedRate: 0.005, eligibleCorpus: 200, publisherCount: 1 },
      ],
      excludeIncompleteCurrentMonth: "2026-12-01",
    });
    expect(spike.momentumLabel).not.toBe("gaining_traction");
    expect(spike.momentumExplanation).toContain("spike not sustained");
  });

  it("excludes incomplete current month from slope comparisons", () => {
    const evalRes = evaluateCredibleMomentum({
      totalDeduplicatedObs: 12,
      independentSources: 5,
      verifiedImplCount: 6,
      trailing12mBuckets: [
        { periodStart: "2026-08-01", rawCount: 2, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 200, publisherCount: 2 },
        { periodStart: "2026-09-01", rawCount: 2, verifiedImplCount: 1, normalisedRate: 0.01, eligibleCorpus: 200, publisherCount: 2 },
        { periodStart: "2026-10-01", rawCount: 3, verifiedImplCount: 2, normalisedRate: 0.015, eligibleCorpus: 200, publisherCount: 3 },
        { periodStart: "2026-11-01", rawCount: 4, verifiedImplCount: 2, normalisedRate: 0.02, eligibleCorpus: 200, publisherCount: 3 },
        // Incomplete December with just 1 item must NOT tank November's trend
        { periodStart: "2026-12-01", rawCount: 1, verifiedImplCount: 0, normalisedRate: 0.003, eligibleCorpus: 300, publisherCount: 1 },
      ],
      excludeIncompleteCurrentMonth: "2026-12-01",
      fixedCohortSize: 19,
      allTimeVerifiedObs: 20,
    });
    expect(evalRes.momentumLabel).toBe("gaining_traction");
    expect(evalRes.growth90d).toBeGreaterThanOrEqual(50);
    expect(evalRes.momentumExplanation).toContain("Aug 26 to Nov 26");
    expect(evalRes.momentumExplanation).toContain("19-source fixed monitored cohort");
    expect(evalRes.momentumExplanation).toContain("All-time verified examples: 20");
    expect(evalRes.momentumExplanation).toContain("11 verified examples");
  });

  it("withholds gaining_traction when all evidence is educational explanations (0 verified implementations)", () => {
    const eduOnly = evaluateCredibleMomentum({
      totalDeduplicatedObs: 10,
      independentSources: 5,
      verifiedImplCount: 0,
      trailing12mBuckets: [
        { periodStart: "2026-08-01", rawCount: 2, verifiedImplCount: 0, normalisedRate: 0.01, eligibleCorpus: 200, publisherCount: 2 },
        { periodStart: "2026-09-01", rawCount: 2, verifiedImplCount: 0, normalisedRate: 0.01, eligibleCorpus: 200, publisherCount: 2 },
        { periodStart: "2026-10-01", rawCount: 3, verifiedImplCount: 0, normalisedRate: 0.015, eligibleCorpus: 200, publisherCount: 3 },
        { periodStart: "2026-11-01", rawCount: 3, verifiedImplCount: 0, normalisedRate: 0.015, eligibleCorpus: 200, publisherCount: 3 },
      ],
      excludeIncompleteCurrentMonth: "2026-12-01",
    });
    expect(eduOnly.momentumLabel).toBe("sustained_interest");
  });

  it("separates early_signal from insufficient_data based on practice nature and verified usage", () => {
    const buckets = [
      { periodStart: "2026-10-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.02, eligibleCorpus: 50, publisherCount: 1 },
      { periodStart: "2026-11-01", rawCount: 1, verifiedImplCount: 1, normalisedRate: 0.02, eligibleCorpus: 50, publisherCount: 1 },
    ];

    const establishedLowData = evaluateCredibleMomentum({
      totalDeduplicatedObs: 2,
      independentSources: 2,
      verifiedImplCount: 2,
      trailing12mBuckets: buckets,
      excludeIncompleteCurrentMonth: "2026-12-01",
      practiceNature: "established",
    });
    expect(establishedLowData.momentumLabel).toBe("insufficient_data");
    expect(establishedLowData.momentumExplanation).toContain("Not enough comparable data yet");

    const emergingUnverified = evaluateCredibleMomentum({
      totalDeduplicatedObs: 2,
      independentSources: 2,
      verifiedImplCount: 0,
      trailing12mBuckets: buckets,
      excludeIncompleteCurrentMonth: "2026-12-01",
      practiceNature: "emerging",
    });
    expect(emergingUnverified.momentumLabel).toBe("insufficient_data");
    expect(emergingUnverified.momentumScore).toBeNull();

    const emergingVerified = evaluateCredibleMomentum({
      totalDeduplicatedObs: 2,
      independentSources: 2,
      verifiedImplCount: 2,
      trailing12mBuckets: buckets,
      excludeIncompleteCurrentMonth: "2026-12-01",
      practiceNature: "emerging",
    });
    expect(emergingVerified.momentumLabel).toBe("early_signal");
    expect(emergingVerified.momentumExplanation).toContain("Early signal:");
  });
});
