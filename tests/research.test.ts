import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { closePool, getPool } from "@/db/pool";
import { runMigrations } from "@/db/migrate";
import { supportedEvidence } from "@/research/editorial";
import { runResearch } from "@/research/engine";
import { reserveX } from "@/research/providers";
import { candidateSchema, publicSourceUrl } from "@/research/schema";
import { listTrends, getTrend, selectSnapshotTrends } from "@/trends/catalogue";
import { exportTrendSnapshot } from "@/trends/export";
import { snapshotSchema } from "@/trends/snapshot";

const sourceUrl = "https://example.org/notes";
const excerpt = "We implemented incremental checks across four workspaces.";
const source = {
  title: "Implementation notes", url: sourceUrl, body: excerpt,
  publishedOn: "2026-12-19", discoveredAt: "2026-12-20T00:00:00.000Z",
};
const candidate = candidateSchema.parse({
  title: "A test discovery", slug: "test-discovery", classification: "early_signal",
  summary: "A deliberately synthetic test entry.", whyItMatters: "Checks the application path.",
  aliases: ["workspace checks"], entities: ["Example Toolkit"], editorialRank: 82,
  resources: [{ label: "Implementation notes", url: sourceUrl }], relatedSlugs: [],
  change: "publish", replacedSlug: null, reason: "New documented experiment.",
  evidence: [{
    url: sourceUrl, type: "implementation", claim: "The team implemented incremental checks.",
    exactExcerpt: excerpt, primary: true, owner: "Example",
  }],
});

it("uses public outbound links for X without retaining X URLs or accepting unsafe links", () => {
  expect(publicSourceUrl("https://example.org/notes?utm_source=x#section")).toBe(sourceUrl);
  expect(publicSourceUrl("https://x.com/example/status/1")).toBeNull();
  expect(publicSourceUrl("https://www.twitter.com/example/status/1")).toBeNull();
  expect(publicSourceUrl("http://example.org/notes")).toBeNull();
  expect(publicSourceUrl("https://127.0.0.1/")).toBeNull();
});

it("requires review, a real passage and independent traction before a trend can publish", () => {
  expect(supportedEvidence(candidate, [source], [0], false).reason).toBeNull();
  expect(supportedEvidence(candidate, [source], [], false).reason).toMatch(/No primary/);
  expect(supportedEvidence(candidate, [{ ...source, body: "" }], [0], false).reason).toMatch(/No primary/);
  expect(supportedEvidence({ ...candidate, classification: "trend" }, [source], [0], false).reason)
    .toMatch(/corroborated use/);
  const second = { ...source, url: "https://example.net/writeup" };
  const corroborated = { ...candidate, classification: "trend" as const, evidence: [
    ...candidate.evidence,
    { ...candidate.evidence[0], url: second.url, owner: "Another organisation" },
  ] };
  expect(supportedEvidence(corroborated, [source, second], [0, 1], false).reason).toBeNull();
});

describe.skipIf(!process.env.TEST_DATABASE_URL)("PostgreSQL research and publishing", () => {
  beforeAll(async () => {
    vi.stubEnv("DATABASE_URL", process.env.TEST_DATABASE_URL);
    await runMigrations();
  });
  afterAll(async () => {
    await closePool();
    vi.unstubAllEnvs();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("resumes after independent verification fails and publishes once through the normal catalogue", async () => {
    vi.stubEnv("OPENAI_API_KEY", "test-key");
    vi.stubEnv("X_BEARER_TOKEN", "test-x-key");
    vi.stubEnv("EXA_API_KEY", "test-exa-key");
    vi.stubEnv("RESEARCH_MODEL", "test-model");
    let modelCreditAvailable = false;
    let verificationAvailable = false;
    const exaEntry = {
      title: source.title, url: source.url, text: source.body, publishedDate: source.publishedOn,
    };
    const modelOutput = (answer: object) => Response.json({
      status: "completed", output: [{ content: [{ type: "output_text", text: JSON.stringify(answer) }] }],
      usage: { input_tokens: 10, output_tokens: 10 },
    });
    const calls = vi.fn(async (url: URL | string, options?: RequestInit) => {
      const service = new URL(url);
      const details = options?.body ? JSON.parse(String(options.body)) : {};
      if (service.hostname === "api.x.com") {
        expect(service.searchParams.get("max_results")).toBe("25");
        expect(service.searchParams.has("expansions")).toBe(false);
        return Response.json({ data: [{
          text: "discarded content",
          entities: { urls: [{ expanded_url: sourceUrl }] },
        }] });
      }
      if (service.hostname === "api.github.com") return new Response(null, { status: 422 });
      if (service.hostname === "api.exa.ai") {
        if (details.maxAgeHours === 0 && !verificationAvailable) return new Response(null, { status: 503 });
        return Response.json({ results: [exaEntry] });
      }
      if (service.pathname === "/v1/embeddings") {
        return Response.json({ data: [{ embedding: Array(384).fill(1 / Math.sqrt(384)) }], usage: { prompt_tokens: 12 } });
      }
      expect(details.input).toMatch(/^Return a JSON object using these inputs\./);
      if (!modelCreditAvailable) {
        return Response.json({ error: { code: "credit_balance_exhausted", message: "Provider diagnostic" } }, { status: 429 });
      }
      if (details.instructions.includes("Return JSON actions")) {
        return modelOutput({ actions: [], leads: [] });
      }
      if (details.instructions.includes("candidates and dismissed")) return modelOutput({ candidates: [{ ...candidate, classification: "trend" }], dismissed: [] });
      return modelOutput({ approved: true, reason: "Verified the implementation and narrowed the claim.",
        supportedEvidence: [0], revision: { title: candidate.title, summary: candidate.summary,
          whyItMatters: candidate.whyItMatters, classification: "early_signal", evidence: candidate.evidence } });
    });
    vi.stubGlobal("fetch", calls);

    await expect(runResearch("initial")).rejects.toThrow("HTTP 429) [credit_balance_exhausted]");
    expect(calls.mock.calls.filter(([url]) => new URL(url).hostname === "api.x.com")).toHaveLength(2);
    modelCreditAvailable = true;
    await expect(runResearch("initial")).rejects.toThrow("Exa request failed");
    expect(await listTrends("", false)).toEqual([]);
    verificationAvailable = true;
    expect(await runResearch("initial")).toMatchObject({ status: "completed", approved: 1 });
    const result = await getTrend(candidate.slug);
    expect(result).toMatchObject({ trend: { slug: candidate.slug }, evidence: [{ url: sourceUrl }] });
    expect(await listTrends("workspace checks", true)).toHaveLength(1);
    expect(await listTrends("conceptual similarity", false)).toHaveLength(1);
    const total = calls.mock.calls.length;
    expect(await runResearch("initial")).toMatchObject({ status: "already_completed" });
    expect(calls.mock.calls).toHaveLength(total);
    expect(calls.mock.calls.filter(([url]) => new URL(url).hostname === "api.x.com")).toHaveLength(2);
    const state = await getPool().query<{ state: string }>("SELECT state::text AS state FROM research_runs WHERE run_key = 'initial'");
    expect(state.rows[0].state).not.toContain("discarded content");
  });

  it("exports only the approved catalogue in a form snapshot mode can browse", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "builder-trends-test-"));
    const file = path.join(directory, "trends-snapshot.json");
    try {
      await exportTrendSnapshot(file);
      const snapshot = snapshotSchema.parse(JSON.parse(await readFile(file, "utf8")));
      expect(snapshot.trends.map(({ slug }) => slug)).toEqual(["test-discovery"]);
      expect(snapshot.evidence).toMatchObject([{ url: sourceUrl, claim: candidate.evidence[0].claim }]);
      expect(selectSnapshotTrends(snapshot, "workspace checks", true)).toHaveLength(1);
      expect(selectSnapshotTrends(snapshot, "unknown language", false)).toHaveLength(0);
      expect(selectSnapshotTrends(snapshot, "semantic match", false, snapshot.trends[0].embedding)).toHaveLength(1);
      const contents = await readFile(file, "utf8");
      await getPool().query("UPDATE trends SET status = 'retired' WHERE slug = 'test-discovery'");
      try {
        await expect(exportTrendSnapshot(file)).rejects.toThrow("No approved trends");
        expect(await readFile(file, "utf8")).toBe(contents);
      } finally {
        await getPool().query("UPDATE trends SET status = 'published' WHERE slug = 'test-discovery'");
      }
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("enforces concurrent daily reservations and respects cumulative dollar spend after price changes", async () => {
    const pool = getPool();
    const { rows } = await pool.query<{ id: string }>(
      "INSERT INTO research_runs (run_key, mode) VALUES ('test-budget', 'daily') RETURNING id",
    );
    const id = rows[0].id;
    vi.stubEnv("X_POST_READ_USD", "0.006");
    const reservations = await Promise.all(Array.from({ length: 9 }, () => reserveX(id, "daily", 40)));
    expect(reservations.reduce((sum, count) => sum + count, 0)).toBe(160);
    vi.stubEnv("X_POST_READ_USD", "0.003");
    expect(await reserveX(id, "daily", 50)).toBe(13);
    expect(await reserveX(id, "daily", 50)).toBe(0);
    vi.stubEnv("X_POST_READ_USD", undefined);
  });
});
