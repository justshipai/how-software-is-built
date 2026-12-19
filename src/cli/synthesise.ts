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
  const minObsIdx = args.indexOf("--min-obs");
  const minObservations = minObsIdx >= 0 && args[minObsIdx + 1] ? Number(args[minObsIdx + 1]) : 1;
  const forceAll = args.includes("--force");

  console.log(`Synthesising analyst-grade practice profiles (limit=${limit}, minObs=${minObservations}, force=${forceAll})...`);
  const res = await synthesisePracticeProfiles({ limit, minObservations, forceAll });
  console.log("Profile synthesis complete:", res);
}

main()
  .catch((err) => {
    console.error("Synthesis failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
