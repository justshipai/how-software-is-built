import { closePool } from "@/db/pool";
import { isLlmConfigured } from "@/pipeline/llm";
import { runResolutionBatch } from "@/pipeline/resolve";

async function main() {
  if (!isLlmConfigured()) {
    console.error(
      "LLM/Embedding API key is not configured. Set LLM_API_KEY / EMBEDDING_API_KEY."
    );
    process.exitCode = 1;
    return;
  }

  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 100;

  console.log(`Running practice resolution batch (limit=${limit})...`);
  const summary = await runResolutionBatch({ limit });
  console.log("Resolution complete:", summary);
}

main()
  .catch((err) => {
    console.error("Resolution failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
