import { closePool } from "@/db/pool";
import { runFullPipeline } from "@/pipeline/orchestrator";

async function main() {
  const skipIngest = process.argv.includes("--skip-ingest");
  const skipDiscovery = process.argv.includes("--skip-discovery");
  const maxExtIdx = process.argv.indexOf("--max-extract");
  const maxExtractDocs = maxExtIdx !== -1 ? Number(process.argv[maxExtIdx + 1]) : 2500;
  const maxResIdx = process.argv.indexOf("--max-resolve");
  const maxResolveObs = maxResIdx !== -1 ? Number(process.argv[maxResIdx + 1]) : 1500;

  await runFullPipeline({
    triggerType: process.argv.includes("--overhaul") ? "overhaul" : "manual",
    skipIngest,
    skipDiscovery,
    maxExtractDocs,
    maxResolveObs,
  });
}

main()
  .catch((err) => {
    console.error("Pipeline failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
