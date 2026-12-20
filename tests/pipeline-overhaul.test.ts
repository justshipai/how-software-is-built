import { describe, expect, it } from "vitest";
import {
  chunkDocumentText,
  deduplicateChunkObservations,
} from "@/pipeline/chunking";
import { evaluatePracticeGranularity } from "@/pipeline/granularity";

describe("Pipeline overhaul: chunking, dedup & semantic granularity", () => {
  it("chunks long documents with overlap and covers the end of the text", () => {
    const paragraph = "Practitioners run shadow-traffic checks before promoting prompts. ";
    const longDoc = `${paragraph.repeat(180)}\n\nFINAL_MARKER_END_OF_DOCUMENT`;
    const chunks = chunkDocumentText(longDoc, {
      chunkSize: 4000,
      overlap: 500,
      maxChunks: 6,
    });

    expect(chunks.length).toBeGreaterThanOrEqual(3);
    expect(chunks[0].index).toBe(0);
    expect(chunks[chunks.length - 1].text).toContain("FINAL_MARKER_END_OF_DOCUMENT");
    // Ensure overlap exists between adjacent chunks
    const tail0 = chunks[0].text.slice(-100);
    expect(chunks[1].text.includes(tail0.slice(0, 40))).toBe(true);
  });

  it("deduplicates overlapping observations extracted across chunks", () => {
    const deduped = deduplicateChunkObservations([
      {
        practice_candidate: "Spec-driven development",
        supporting_excerpt: "Teams write approved specs before generating code.",
        confidence: 0.78,
      },
      {
        practice_candidate: "Spec-driven development",
        supporting_excerpt: "Teams write approved specs before generating code.",
        confidence: 0.91,
      },
      {
        practice_candidate: "Database branch previews",
        supporting_excerpt: "Every pull request provisions an ephemeral database branch.",
        confidence: 0.85,
      },
    ]);

    expect(deduped).toHaveLength(2);
    expect(deduped.find((d) => d.practice_candidate === "Spec-driven development")?.confidence).toBe(0.91);
  });

  it("accepts concise 2-word practices without brittle verb regex while flagging broad themes", () => {
    expect(
      evaluatePracticeGranularity({
        name: "Spec-driven development",
        description: "Write and approve structured specifications before coding agents implement tasks.",
        method: "Requirements -> design plan -> atomic tasks -> implementation",
      }).passed
    ).toBe(true);

    expect(
      evaluatePracticeGranularity({
        name: "Pre-mortem workshops",
        description: "Cross-functional teams imagine launch failure modes before shipping a feature.",
        method: "Structured pre-launch risk mapping session with PM, design, and engineering",
      }).passed
    ).toBe(true);

    const broad = evaluatePracticeGranularity({
      name: "AI-native SDLC",
      description: "Using AI throughout the software development lifecycle.",
      method: "General adoption of AI across teams",
    });
    expect(broad.passed).toBe(false);
    expect(broad.needsDecomposition).toBe(true);
  });
});
