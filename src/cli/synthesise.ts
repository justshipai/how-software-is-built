import { closePool } from "@/db/pool";
import { isLlmConfigured } from "@/pipeline/llm";
import { synthesisePracticeProfiles } from "@/pipeline/synthesise";

async function main() {
  if (!isLlmConfigured()) {
    console.error("LLM API key not configured.");
    process.exitCode = 1;
    return;
  }
  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const limit = limitIdx >= 0 && args[limitIdx + 1] ? Number(args[limitIdx + 1]) : 40;

  console.log(`Synthesising evidence-grounded practice profiles (limit=${limit})...`);
  const res = await synthesisePracticeProfiles({ limit });
  console.log("Profile synthesis complete:", res);
}

main()
  .catch((err) => {
    console.error("Synthesis failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
