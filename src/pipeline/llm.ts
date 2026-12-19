import type { z } from "zod";
import {
  releaseBudgetEntry,
  reserveBudgetAtomically,
  settleBudgetEntry,
} from "./budget";

export type LlmProvider = "openai" | "gemini" | "anthropic";
export type EmbeddingProvider = "openai" | "gemini";

export interface LlmConfig {
  provider: LlmProvider;
  apiKey: string;
  fastModel: string;
  strongModel: string;
  embeddingProvider: EmbeddingProvider;
  embeddingApiKey: string;
  embeddingModel: string;
  embeddingDimensions: number;
}

export function getLlmConfig(): LlmConfig {
  const provider = (process.env.LLM_PROVIDER || "openai").toLowerCase() as LlmProvider;
  const apiKey =
    process.env.LLM_API_KEY ||
    (provider === "openai"
      ? process.env.OPENAI_API_KEY
      : provider === "gemini"
        ? process.env.GEMINI_API_KEY
        : process.env.ANTHROPIC_API_KEY) ||
    "";

  const embeddingProvider = (
    process.env.EMBEDDING_PROVIDER ||
    (provider === "gemini" ? "gemini" : "openai")
  ).toLowerCase() as EmbeddingProvider;

  const embeddingApiKey =
    process.env.EMBEDDING_API_KEY ||
    (embeddingProvider === "gemini"
      ? process.env.GEMINI_API_KEY
      : process.env.OPENAI_API_KEY) ||
    apiKey;

  return {
    provider,
    apiKey,
    fastModel:
      process.env.LLM_FAST_MODEL ||
      (provider === "gemini"
        ? "gemini-2.5-flash"
        : provider === "anthropic"
          ? "claude-3-5-haiku-latest"
          : "gpt-4o-mini"),
    strongModel:
      process.env.LLM_STRONG_MODEL ||
      (provider === "gemini"
        ? "gemini-2.5-pro"
        : provider === "anthropic"
          ? "claude-sonnet-4-20250514"
          : "gpt-4o"),
    embeddingProvider,
    embeddingApiKey,
    embeddingModel:
      process.env.EMBEDDING_MODEL ||
      (embeddingProvider === "gemini"
        ? "gemini-embedding-001"
        : "text-embedding-3-small"),
    embeddingDimensions: Number(process.env.EMBEDDING_DIMENSIONS || "1536"),
  };
}

export function isLlmConfigured(): boolean {
  const cfg = getLlmConfig();
  return cfg.apiKey.trim().length > 0;
}

function estimateCostUsd(
  model: string,
  inputTokens: number,
  outputTokens: number
): number {
  const lower = model.toLowerCase();
  if (lower.includes("mini") || lower.includes("flash") || lower.includes("haiku")) {
    return (inputTokens * 0.15 + outputTokens * 0.6) / 1_000_000;
  }
  if (lower.includes("embedding")) {
    return (inputTokens * 0.02) / 1_000_000;
  }
  return (inputTokens * 2.5 + outputTokens * 10.0) / 1_000_000;
}

function extractJsonObject(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) return trimmed;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export interface StructuredCallResult<T> {
  data: T;
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

export async function callStructuredLlm<T>(params: {
  tier: "fast" | "strong";
  operation: "relevance" | "extraction" | "resolution" | "synthesis";
  runId?: string | null;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
}): Promise<StructuredCallResult<T>> {
  const cfg = getLlmConfig();
  if (!cfg.apiKey) {
    throw new Error(
      `LLM API key not configured for provider '${cfg.provider}'. Set LLM_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY).`
    );
  }

  const model = params.tier === "strong" ? cfg.strongModel : cfg.fastModel;
  const estimatedUsd = params.tier === "strong" ? 0.02 : 0.002;

  const reservation = await reserveBudgetAtomically({
    runId: params.runId,
    operation: params.operation,
    provider: cfg.provider,
    model,
    estimatedUsd,
  });

  try {
    let rawText = "";
    let inputTokens = 0;
    let outputTokens = 0;

    if (cfg.provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: params.systemPrompt },
            { role: "user", content: params.userPrompt },
          ],
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenAI API HTTP ${res.status}: ${body.slice(0, 300)}`);
      }
      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      rawText = json.choices?.[0]?.message?.content ?? "";
      inputTokens = json.usage?.prompt_tokens ?? 0;
      outputTokens = json.usage?.completion_tokens ?? 0;
    } else if (cfg.provider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: params.systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: params.userPrompt }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Gemini API HTTP ${res.status}: ${body.slice(0, 300)}`);
      }
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
      };
      rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      inputTokens = json.usageMetadata?.promptTokenCount ?? 0;
      outputTokens = json.usageMetadata?.candidatesTokenCount ?? 0;
    } else if (cfg.provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": cfg.apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 2048,
          temperature: 0.1,
          system: `${params.systemPrompt}\nReturn ONLY valid JSON with no surrounding markdown.`,
          messages: [{ role: "user", content: params.userPrompt }],
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Anthropic API HTTP ${res.status}: ${body.slice(0, 300)}`);
      }
      const json = (await res.json()) as {
        content?: Array<{ text?: string }>;
        usage?: { input_tokens?: number; output_tokens?: number };
      };
      rawText = json.content?.[0]?.text ?? "";
      inputTokens = json.usage?.input_tokens ?? 0;
      outputTokens = json.usage?.output_tokens ?? 0;
    }

    const parsedJson = JSON.parse(extractJsonObject(rawText));
    const validated = params.schema.parse(parsedJson);
    const actualUsd = estimateCostUsd(model, inputTokens, outputTokens);

    await settleBudgetEntry({
      ledgerId: reservation.ledgerId,
      actualUsd,
      inputTokens,
      outputTokens,
    });

    return {
      data: validated,
      model,
      inputTokens,
      outputTokens,
      costUsd: actualUsd,
    };
  } catch (err) {
    await releaseBudgetEntry(reservation.ledgerId);
    throw err;
  }
}

export async function generateEmbedding(
  text: string,
  runId?: string | null
): Promise<number[]> {
  const cfg = getLlmConfig();
  if (!cfg.embeddingApiKey) {
    throw new Error(
      `Embedding API key not configured for provider '${cfg.embeddingProvider}'.`
    );
  }

  const reservation = await reserveBudgetAtomically({
    runId,
    operation: "embedding",
    provider: cfg.embeddingProvider,
    model: cfg.embeddingModel,
    estimatedUsd: 0.0005,
  });

  try {
    let vector: number[] = [];
    let inputTokens = Math.ceil(text.length / 4);

    if (cfg.embeddingProvider === "openai") {
      const res = await fetch("https://api.openai.com/v1/embeddings", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${cfg.embeddingApiKey}`,
        },
        body: JSON.stringify({
          model: cfg.embeddingModel,
          input: text.slice(0, 6000),
          dimensions: cfg.embeddingDimensions,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`OpenAI Embeddings HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as {
        data?: Array<{ embedding?: number[] }>;
        usage?: { prompt_tokens?: number };
      };
      vector = json.data?.[0]?.embedding ?? [];
      inputTokens = json.usage?.prompt_tokens ?? inputTokens;
    } else if (cfg.embeddingProvider === "gemini") {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        cfg.embeddingModel
      )}:embedContent?key=${encodeURIComponent(cfg.embeddingApiKey)}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          content: { parts: [{ text: text.slice(0, 6000) }] },
          outputDimensionality: cfg.embeddingDimensions,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Gemini Embeddings HTTP ${res.status}: ${body.slice(0, 200)}`);
      }
      const json = (await res.json()) as { embedding?: { values?: number[] } };
      vector = json.embedding?.values ?? [];
    }

    if (vector.length !== cfg.embeddingDimensions) {
      throw new Error(
        `Expected ${cfg.embeddingDimensions}-dim embedding, received ${vector.length}`
      );
    }

    await settleBudgetEntry({
      ledgerId: reservation.ledgerId,
      actualUsd: estimateCostUsd(cfg.embeddingModel, inputTokens, 0),
      inputTokens,
      outputTokens: 0,
    });

    return vector;
  } catch (err) {
    await releaseBudgetEntry(reservation.ledgerId);
    throw err;
  }
}

export function formatPgVector(vec: number[]): string {
  return `[${vec.map((n) => Number(n).toFixed(6)).join(",")}]`;
}
