import { describe, expect, it } from "vitest";
import {
  buildContinuousMonthRange,
  fillContinuousPoints,
  formatMonthShort,
} from "@/lib/time-series";
import { evaluateCredibleMomentum } from "@/pipeline/trends";
import { deterministicPreScreen } from "@/pipeline/screener";
import { evaluateDiscoveredSourceCandidate } from "@/pipeline/source-discovery";

describe("Chronological time-series & historical integrity", () => {
  it("fills every intermediate calendar month with 0 so time gaps are never compressed", () => {
    const filled = fillContinuousPoints([
      { period: "2026-07-01", count: 2 },
      { period: "2025-10-01", count: 1 },
      { period: "2026-09-01", count: 3 },
    ]);

    expect(filled).toHaveLength(12); // Oct 2025 through Sep 2026 inclusive
    expect(filled[0]).toEqual({ period: "2025-10-01", count: 1 });
    expect(filled[1]).toEqual({ period: "2025-11-01", count: 0 });
    expect(filled[8]).toEqual({ period: "2026-06-01", count: 0 });
    expect(filled[9]).toEqual({ period: "2026-07-01", count: 2 });
    expect(filled[10]).toEqual({ period: "2026-08-01", count: 0 });
    expect(filled[11]).toEqual({ period: "2026-09-01", count: 3 });
  });

  it("builds continuous month ranges and formats UK short month labels", () => {
    const range = buildContinuousMonthRange("2025-11-01", "2026-02-01");
    expect(range).toEqual([
      "2025-11-01",
      "2025-12-01",
      "2026-01-01",
      "2026-02-01",
    ]);
    expect(formatMonthShort("2025-11-01")).toBe("Nov 25");
    expect(formatMonthShort("2026-02-01")).toBe("Feb 26");
  });

  it("does not allow zero-filled months to bypass the >= 3 active months gate", () => {
    const res = evaluateCredibleMomentum({
      totalDeduplicatedObs: 5,
      independentSources: 3,
      verifiedImplCount: 3,
      trailing12mBuckets: [
        { periodStart: "2026-06-01", rawCount: 2, normalisedRate: 0.02, eligibleCorpus: 100 },
        { periodStart: "2026-07-01", rawCount: 0, normalisedRate: 0, eligibleCorpus: 100 },
        { periodStart: "2026-08-01", rawCount: 0, normalisedRate: 0, eligibleCorpus: 100 },
        { periodStart: "2026-09-01", rawCount: 0, normalisedRate: 0, eligibleCorpus: 100 },
        { periodStart: "2026-10-01", rawCount: 3, normalisedRate: 0.03, eligibleCorpus: 100 },
      ],
    });
    expect(res.hasCredibleChart).toBe(false);
    expect(res.momentumLabel).toBe("early_signal");
  });

  it("deterministic pre-screener rejects funding/hiring noise and accepts real workflow text", () => {
    expect(
      deterministicPreScreen(
        "Acme AI raises $40M Series B to revolutionise software",
        "A ".repeat(150)
      ).pass
    ).toBe(false);

    expect(
      deterministicPreScreen(
        "How our product team replaced PRDs with clickable Next.js prototypes",
        "Over the past six months our PMs and designers stopped writing 10-page PRDs and instead ship interactive prototypes wired to our real component library before engineering sprint planning. Here is the exact workflow we follow and where it broke down."
      ).pass
    ).toBe(true);
  });

  it("continuous source discovery approves independent RSS sources with history and rejects feedless single mentions", () => {
    const strong = evaluateDiscoveredSourceCandidate({
      hasFeed: true,
      feedItemCount: 20,
      monthsOfHistory: 18,
      mentionCount: 3,
      fromValidatedObservation: true,
      isIndependentDomain: true,
    });
    expect(strong.recommendedStatus).toBe("approved");
    expect(strong.compositeScore).toBeGreaterThanOrEqual(0.75);

    const weak = evaluateDiscoveredSourceCandidate({
      hasFeed: false,
      feedItemCount: 0,
      monthsOfHistory: 0,
      mentionCount: 1,
      fromValidatedObservation: false,
      isIndependentDomain: false,
    });
    expect(weak.recommendedStatus).toBe("rejected");
  });
});
