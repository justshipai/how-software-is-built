import { describe, expect, it } from "vitest";
import {
  computeContentHash,
  normalizeCanonicalUrl,
  stripHtml,
  validatePublishedDate,
} from "@/pipeline/text-utils";
import {
  evaluatePracticeGranularity,
  verifyExcerptGrounding,
} from "@/pipeline/granularity";
import { parseFeedXml } from "@/pipeline/sources/rss";
import {
  classifyPracticeTrend,
  computeSmoothedGrowth,
} from "@/pipeline/trends";

describe("Pipeline Integrity & Safeguards (Spec §3, §4, §12, §15, §26)", () => {
  it("rejects future publication dates and never substitutes today for missing dates", () => {
    const now = new Date("2026-12-19T12:00:00Z");
    expect(() =>
      validatePublishedDate("2026-12-25T09:00:00Z", now)
    ).toThrow(/Rejected future publication date/);

    expect(validatePublishedDate(null, now)).toBeNull();
    expect(validatePublishedDate("", now)).toBeNull();
    expect(validatePublishedDate("not-a-date", now)).toBeNull();

    const valid = validatePublishedDate("2026-11-10T10:00:00Z", now);
    expect(valid?.toISOString()).toBe("2026-11-10T10:00:00.000Z");
  });

  it("canonicalises URLs and computes deterministic content hashes", () => {
    const u1 = normalizeCanonicalUrl(
      "https://example.com/post/?utm_source=hn&utm_medium=social#comments"
    );
    const u2 = normalizeCanonicalUrl("https://example.com/post");
    expect(u1).toBe(u2);

    const h1 = computeContentHash("  Hello World ", "Some   body\n\ntext");
    const h2 = computeContentHash("hello world", "Some body text");
    expect(h1).toBe(h2);
  });

  it("parses Atom and RSS feeds while preserving original publication dates", () => {
    const atomXml = `<?xml version="1.0" encoding="utf-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <id>tag:example.com,2026:post-1</id>
          <title><![CDATA[Using Git worktrees for parallel coding agents]]></title>
          <link rel="alternate" href="https://example.com/worktrees"/>
          <published>2026-10-12T08:00:00Z</published>
          <content type="html">&lt;p&gt;We run three isolated worktrees.&lt;/p&gt;</content>
        </entry>
      </feed>`;

    const docs = parseFeedXml(atomXml, "test-atom");
    expect(docs).toHaveLength(1);
    expect(docs[0].title).toBe("Using Git worktrees for parallel coding agents");
    expect(docs[0].publishedAt?.toISOString()).toBe("2026-10-12T08:00:00.000Z");
    expect(docs[0].contentText).toContain("We run three isolated worktrees.");
  });

  it("enforces practice granularity gate: rejects broad themes, accepts specific activities", () => {
    const broad = evaluatePracticeGranularity({
      name: "AI prototyping",
      description: "Using AI for prototyping.",
      method: "AI",
    });
    expect(broad.passed).toBe(false);

    const broad2 = evaluatePracticeGranularity({
      name: "Agentic engineering",
      description: "Engineers using agents to code.",
      method: "Coding agents",
    });
    expect(broad2.passed).toBe(false);

    const granular = evaluatePracticeGranularity({
      name: "Using Git worktrees to run parallel coding agents",
      description:
        "Engineers spin up isolated Git worktrees so multiple coding agents can edit separate branches concurrently without merge conflicts.",
      method: "Isolated Git worktree checkout per coding agent session",
    });
    expect(granular.passed).toBe(true);
  });

  it("verifies supporting excerpts are grounded in source text", () => {
    const doc =
      "Our product team replaced static PRDs with interactive Next.js prototypes built from our real component library before stakeholder sign-off.";

    expect(
      verifyExcerptGrounding(
        "replaced static PRDs with interactive Next.js prototypes built from our real component library",
        doc
      )
    ).toBe(true);

    expect(
      verifyExcerptGrounding(
        "This team achieved a 400% velocity increase using autonomous Kubernetes operators",
        doc
      )
    ).toBe(false);
  });

  it("withholds misleading percentage growth on tiny baselines (1 -> 4 becomes Early Signal)", () => {
    // 1 -> 4 observations must NOT produce a prominent +300% growth figure
    const growth = computeSmoothedGrowth(0.04, 0.01, 4, 1);
    expect(growth).toBeNull();

    const evalResult = classifyPracticeTrend({
      totalObservations: 3,
      independentSources: 2,
      practitionerCount: 3,
      implementationCount: 1,
      adoptionEvidenceCount: 0,
      recent90d: {
        rawObservations: 3,
        normalisedRate: 0.03,
        eligibleCorpus: 100,
        practitionerCount: 3,
        independentSourceCount: 2,
        implementationCount: 1,
        adoptionEvidenceCount: 0,
      },
      prior90d: {
        rawObservations: 0,
        normalisedRate: 0,
        eligibleCorpus: 100,
        practitionerCount: 0,
        independentSourceCount: 0,
        implementationCount: 0,
        adoptionEvidenceCount: 0,
      },
      daysSinceFirstObserved: 20,
    });

    expect(evalResult.trendStage).toBe("early_signal");
    expect(evalResult.growth90d).toBeNull();
    expect(evalResult.earlySignalNote).toContain("insufficient historical baseline");
  });

  it("strips HTML safely without retaining script tags", () => {
    const cleaned = stripHtml(
      "<script>alert(1)</script><p>Hello <b>world</b></p><p>Second paragraph</p>"
    );
    expect(cleaned).not.toContain("alert(1)");
    expect(cleaned).toContain("Hello world");
    expect(cleaned).toContain("Second paragraph");
  });
});
