import { closePool } from "@/db/pool";
import { runExtractionBatch } from "@/pipeline/extract";
import { isLlmConfigured } from "@/pipeline/llm";

async function main() {
  if (!isLlmConfigured()) {
    console.error(
      "LLM API key is not configured. Set LLM_API_KEY (or OPENAI_API_KEY / GEMINI_API_KEY / ANTHROPIC_API_KEY) in .env.local or environment."
    );
    process.exitCode = 1;
    return;
  }

  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 50;

  console.log(`Running observation extraction batch (limit=${limit})...`);
  const summary = await runExtractionBatch({ limit });
  console.log("Extraction complete:", summary);
}

main()
  .catch((err) => {
    console.error("Extraction failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
