import { z } from "zod";
import { getPool } from "@/db/pool";
import { publicSourceUrl, type Measurement, type Source } from "./schema";

export type ResearchMode = "initial" | "daily";
export const embeddingModel = "text-embedding-3-small";

export function requireSettings(names: string[]): void {
  const missing = names.filter((name) => !process.env[name]?.trim());
  if (missing.length) throw new Error(`Missing configuration: ${missing.join(", ")}`);
}

export class ProviderError extends Error {
  constructor(public provider: string, public status: number, diagnostic = "") {
    super(`${provider} request failed (HTTP ${status})${diagnostic}`);
  }
}

async function request<T>(
  provider: string,
  url: URL | string,
  options: RequestInit = {},
  timeoutMs = 45_000,
): Promise<T> {
  const response = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    let diagnostic = "";
    if (provider === "OpenAI" && (response.status === 400 || response.status === 429)) {
      const body = await response.json().catch(() => null) as { error?: { code?: unknown; param?: unknown } } | null;
      const fields = [body?.error?.code, body?.error?.param].filter(
        (value): value is string => typeof value === "string" && /^[a-z][a-z0-9_.]{0,64}$/i.test(value),
      );
      if (fields.length) diagnostic = ` [${fields.join(", ")}]`;
    }
    throw new ProviderError(provider, response.status, diagnostic);
  }
  return response.json() as Promise<T>;
}

function post(body: object, headers: Record<string, string>): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

const openAiHeaders = () => ({ Authorization: `Bearer ${process.env.OPENAI_API_KEY}` });
export const exaApiKey = () => process.env.EXA_API_KEY || process.env.EXA_SEARCH_API_KEY;
const exaHeaders = () => ({ "x-api-key": exaApiKey()! });

type Usage = { input_tokens?: number; output_tokens?: number; prompt_tokens?: number };

async function logUsage(
  runId: string | null,
  provider: "openai" | "exa" | "github",
  operation: string,
  units = 1,
  usage?: Usage,
) {
  const embedding = operation === "embedding";
  const input = usage?.input_tokens ?? usage?.prompt_tokens ?? null;
  const output = usage?.output_tokens ?? null;
  const cost = provider === "openai"
    ? ((input ?? 0) * Number(process.env[embedding ? "EMBEDDING_INPUT_USD_PER_MTOK" : "RESEARCH_INPUT_USD_PER_MTOK"] || 0) +
       (output ?? 0) * Number(process.env.RESEARCH_OUTPUT_USD_PER_MTOK || 0)) / 1_000_000
    : provider === "exa"
      ? units * Number(operation === "search" ? process.env.EXA_SEARCH_USD || 0.007 : process.env.EXA_PAGE_USD || 0.001)
      : 0;
  await getPool().query(
    `INSERT INTO research_usage (run_id, provider, operation, units, estimated_usd, input_tokens, output_tokens)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [runId, provider, operation, units, cost, input, output],
  );
}

export async function reason<T>(
  runId: string,
  operation: string,
  instructions: string,
  input: unknown,
  schema: z.ZodType<T>,
  maxTokens: number,
): Promise<T> {
  const data = await request<{
    status: string;
    output: Array<{ content?: Array<{ type: string; text?: string }> }>;
    usage?: Usage;
  }>("OpenAI", "https://api.openai.com/v1/responses", post({
    model: process.env.RESEARCH_MODEL,
    store: false,
    instructions,
    input: `Return a JSON object using these inputs.\n${JSON.stringify(input)}`,
    ...(["low", "medium", "high"].includes(process.env.RESEARCH_REASONING_EFFORT ?? "") ? { reasoning: { effort: process.env.RESEARCH_REASONING_EFFORT } } : {}),
    text: { format: { type: "json_object" } },
    max_output_tokens: maxTokens,
  }, openAiHeaders()), operation === "synthesis" ? 480_000 : 240_000);
  await logUsage(runId, "openai", operation, 1, data.usage);
  const output = data.output.flatMap((item) => item.content ?? [])
    .filter((part) => part.type === "output_text").map((part) => part.text).join("");
  if (data.status !== "completed" || !output) throw new Error(`OpenAI did not complete ${operation}`);
  try {
    return schema.parse(JSON.parse(output));
  } catch (error) {
    const location = error instanceof z.ZodError ? error.issues.slice(0, 4).map(
      (issue) => `${issue.path.join(".")} (${issue.code})`,
    ).join(", ") : "";
    throw new Error(`OpenAI returned invalid JSON for ${operation}${location ? `: ${location}` : ""}`);
  }
}

export async function requestEmbedding(text: string) {
  const data = await request<{ data: Array<{ embedding: number[] }>; usage: Usage }>(
    "OpenAI",
    "https://api.openai.com/v1/embeddings",
    post({ model: embeddingModel, input: text, dimensions: 384 }, openAiHeaders()),
  );
  return { vector: z.array(z.number().finite()).length(384).parse(data.data[0]?.embedding), usage: data.usage };
}

export async function embed(text: string, runId: string | null): Promise<number[]> {
  const { vector, usage } = await requestEmbedding(text);
  await logUsage(runId, "openai", "embedding", 1, usage);
  return vector;
}

/** Reserve the maximum returned resources before sending a request. A timeout can still be billable. */
export async function reserveX(runId: string, mode: ResearchMode, requested: number, receipt?: { id?: string }): Promise<number> {
  const unitPrice = Number(process.env.X_POST_READ_USD || 0.005);
  if (!Number.isFinite(unitPrice) || unitPrice <= 0) throw new Error("Invalid X_POST_READ_USD");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(57540301)");
    const result = await client.query<{
      initial: number; day: number; month: number; initial_cost: string; day_cost: string; month_cost: string;
    }>(
       `WITH reservations AS (
          SELECT u.units, u.estimated_usd, r.mode,
            (u.created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date AS today,
            u.created_at > now() - interval '30 days' AS last_month
          FROM research_usage u JOIN research_runs r ON r.id = u.run_id WHERE u.provider = 'x' AND ($1::bigint IS NULL OR r.mode <> 'initial' OR r.id = $1)
        )
        SELECT
          COALESCE(sum(units) FILTER (WHERE mode = 'initial'), 0)::int AS initial,
          COALESCE(sum(units) FILTER (WHERE mode = 'daily' AND today), 0)::int AS day,
          COALESCE(sum(units) FILTER (WHERE mode = 'daily' AND last_month), 0)::int AS month,
          COALESCE(sum(estimated_usd) FILTER (WHERE mode = 'initial'), 0) AS initial_cost,
          COALESCE(sum(estimated_usd) FILTER (WHERE mode = 'daily' AND today), 0) AS day_cost,
          COALESCE(sum(estimated_usd) FILTER (WHERE mode = 'daily' AND last_month), 0) AS month_cost
        FROM reservations`,
      [process.env.X_INITIAL_REMAINING_USD ? runId : null],
    );
    const used = result.rows[0];
    const remaining = (reads: number, dollars: number, spentReads: number, spentUsd: string) =>
      Math.min(reads - spentReads, Math.floor((dollars - Number(spentUsd)) / unitPrice + 1e-9));
    const available = mode === "initial"
      ? remaining(1000, Math.min(5, Number(process.env.X_INITIAL_REMAINING_USD || 5)), used.initial, used.initial_cost)
      : Math.min(remaining(200, 1, used.day, used.day_cost), remaining(6000, 30, used.month, used.month_cost));
    const units = Math.max(0, Math.min(100, requested, available));
    if (units >= 10) {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO research_usage (run_id, provider, operation, units, estimated_usd)
         VALUES ($1, 'x', 'post_search_reserved', $2, $3) RETURNING id`,
        [runId, units, units * unitPrice],
      );
      if (receipt) receipt.id = inserted.rows[0].id;
    }
    await client.query("COMMIT");
    return units >= 10 ? units : 0;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

type XPost = { id?: string; text?: string; note_tweet?: { text?: string };
  entities?: { urls?: Array<{ expanded_url?: string }>; hashtags?: Array<{ tag: string }> } };

// Analyse post text locally. Only short, aggregated terminology and independently
// fetchable URLs leave this process. No post copy, thread transcript or author profile
// is written to the research state, sent to a model provider, or displayed publicly.
function postTerminology(posts: XPost[]): string[] {
  const counts = new Map<string, number>();
  for (const post of posts) {
    const body = (post.note_tweet?.text ?? post.text ?? "").replace(/https?:\/\/\S+|@[\w]+/g, " ");
    const terms = new Set([
      ...(post.entities?.hashtags ?? []).map(({ tag }) => tag),
      ...Array.from(body.matchAll(/\b(?:[A-Z]{2,}[a-z0-9]*|[a-z]+[A-Z][\w]+|[A-Za-z][\w]+(?:-[A-Za-z][\w]+){1,2})\b/g), ([word]) => word),
    ]);
    for (const term of terms) {
      if (/^[\w-]{3,40}$/.test(term)) counts.set(term, (counts.get(term) ?? 0) + 1);
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 18).map(([term]) => term);
}

export async function xSearch(runId: string, mode: ResearchMode, query: string) {
  const receipt: { id?: string } = {};
  const limit = await reserveX(runId, mode, mode === "initial" ? 25 : 10, receipt);
  if (!limit) return null;
  const url = new URL(mode === "initial"
    ? "https://api.x.com/2/tweets/search/all"
    : "https://api.x.com/2/tweets/search/recent");
  if (mode === "initial") {
    url.searchParams.set("start_time", new Date(Date.now() - 14 * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z"));
  }
  url.searchParams.set("query", query);
  url.searchParams.set("max_results", String(limit));
  url.searchParams.set("tweet.fields", "entities,note_tweet,conversation_id");
  let status: number | null = null;
  let posts: XPost[];
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${process.env.X_BEARER_TOKEN}` },
      redirect: "error", signal: AbortSignal.timeout(45_000),
    });
    status = response.status;
    if (!response.ok) throw new ProviderError("X", status);
    posts = ((await response.json()) as { data?: XPost[] }).data ?? [];
  } catch (error) {
    await getPool().query(
      "UPDATE research_usage SET http_status=$2, outcome=$3 WHERE id=$1",
      [receipt.id, status, error instanceof ProviderError ? "http_error" : "unconfirmed"],
    );
    throw error;
  }
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const ids = [...new Set(posts.flatMap(({ id }) => id && /^\d+$/.test(id) ? [id] : []))];
    const fresh = await client.query(
      `INSERT INTO research_x_seen SELECT (now() AT TIME ZONE 'UTC')::date, unnest($1::text[])
       ON CONFLICT DO NOTHING RETURNING post_id`, [ids],
    );
    const attributable = (fresh.rowCount ?? 0) + posts.filter(({ id }) => !id).length;
    await client.query(
      `UPDATE research_usage SET http_status=$2, returned_count=$3, new_post_reads=$4,
       estimated_usd=$5, outcome='success' WHERE id=$1`,
      [receipt.id, status, posts.length, attributable, attributable * Number(process.env.X_POST_READ_USD || 0.005)],
    );
    await client.query("DELETE FROM research_x_seen WHERE utc_day < (now() AT TIME ZONE 'UTC')::date");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  const urls = [...new Set(posts.flatMap((item) => item.entities?.urls ?? [])
    .map((item) => publicSourceUrl(item.expanded_url ?? "")).filter((link) => link !== null))];
  return { urls, terms: postTerminology(posts) };
}

type ExaResult = { url: string; title?: string; text?: string; publishedDate?: string; highlights?: string[] };

function sources(results: ExaResult[]): Source[] {
  return results.flatMap((result) => {
    const url = publicSourceUrl(result.url);
    const body = (result.text ?? result.highlights?.join("\n") ?? "").trim().slice(0, 7000);
    const date = result.publishedDate ? new Date(result.publishedDate) : null;
    if (!url || !body) return [];
    return [{
      url,
      title: result.title?.trim().slice(0, 200) || new URL(url).hostname,
      body,
      publishedOn: date && Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : null,
      discoveredAt: new Date().toISOString(),
    }];
  });
}

export async function webSearch(runId: string, query: string): Promise<Source[]> {
  await logUsage(runId, "exa", "search");
  const result = await request<{ results: ExaResult[] }>("Exa", "https://api.exa.ai/search",
    post({ query, type: "auto", numResults: 6, contents: { text: { maxCharacters: 4000 } } }, exaHeaders()));
  return sources(result.results);
}

export async function readSources(runId: string, urls: string[], live = false): Promise<Source[]> {
  const unique = [...new Set(urls)].filter((url) => publicSourceUrl(url) === url).slice(0, 8);
  if (!unique.length) return [];
  await logUsage(runId, "exa", live ? "verify_contents" : "contents", unique.length);
  const result = await request<{ results: ExaResult[] }>("Exa", "https://api.exa.ai/contents",
    post({ urls: unique, text: { maxCharacters: 7000 }, ...(live ? { maxAgeHours: 0 } : {}) }, exaHeaders()));
  return sources(result.results).filter((item) => unique.includes(item.url));
}

function githubHeaders(): Record<string, string> {
  const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
  return { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
}

type Repo = {
  full_name: string; html_url: string; description: string | null; pushed_at: string;
  stargazers_count: number; forks_count: number; private: boolean;
};

async function github<T>(runId: string, route: string, operation: string): Promise<T> {
  await logUsage(runId, "github", operation);
  return request<T>("GitHub", `https://api.github.com${route}`, { headers: githubHeaders() });
}

export async function githubSearch(runId: string, query: string): Promise<string[]> {
  const params = new URLSearchParams({ q: `${query} is:public`, sort: "updated", per_page: "8" });
  const result = await github<{ items: Repo[] }>(runId, `/search/repositories?${params}`, "repository_search");
  return result.items.filter((repo) => !repo.private).map((repo) => repo.html_url);
}

export async function inspectRepository(runId: string, value: string): Promise<{
  source: Source; measurement: Measurement;
} | null> {
  const url = new URL(value);
  if (url.hostname !== "github.com") return null;
  const [owner, name] = url.pathname.split("/").filter(Boolean);
  if (!owner || !name || ![owner, name].every((part) => /^[\w.-]+$/.test(part) && ![".", ".."].includes(part))) return null;
  const route = `/repos/${owner}/${name}`;
  const repo = await github<Repo>(runId, route, "repository_metadata").catch((error: unknown) => {
    if (error instanceof ProviderError && (error.status === 404 || error.status === 410)) return null;
    throw error;
  });
  if (!repo) return null;
  if (repo.private || publicSourceUrl(repo.html_url) !== repo.html_url) return null;
  const results = await Promise.allSettled([
    github<{ content: string; encoding: string }>(runId, `${route}/readme`, "repository_readme"),
    github<Array<{ published_at: string; tag_name: string }>>(runId, `${route}/releases?per_page=3`, "repository_releases"),
    github<Array<{ login: string }>>(runId, `${route}/contributors?per_page=30`, "repository_contributors"),
  ]);
  const [readme, releases, contributors] = results.map((result) => result.status === "fulfilled" ? result.value : null) as [
    { content: string; encoding: string } | null, Array<{ published_at: string; tag_name: string }> | null, Array<{ login: string }> | null,
  ];
  const content = readme?.encoding === "base64" ? Buffer.from(readme.content, "base64").toString("utf8") : "";
  if (!content) return null;
  return {
    source: {
      url: repo.html_url,
      title: repo.full_name,
      body: content.slice(0, 7000),
      publishedOn: null,
      discoveredAt: new Date().toISOString(),
    },
    measurement: {
      url: repo.html_url,
      stars: repo.stargazers_count,
      forks: repo.forks_count,
      contributors: contributors && contributors.length < 30 ? contributors.length : null,
      releases: releases?.filter((release) => release.published_at && release.tag_name)
        .map((release) => ({ tag: release.tag_name, publishedAt: release.published_at })) ?? [],
    },
  };
}
