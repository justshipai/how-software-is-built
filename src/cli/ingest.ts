import { closePool } from "@/db/pool";
import { ingestAllSources } from "@/pipeline/ingest";

async function main() {
  const args = process.argv.slice(2);
  const sourceFlagIdx = args.indexOf("--source");
  const limitFlagIdx = args.indexOf("--limit");

  const sourceSlugs =
    sourceFlagIdx >= 0 && args[sourceFlagIdx + 1]
      ? args[sourceFlagIdx + 1].split(",").map((s) => s.trim())
      : undefined;

  const limitPerQuery =
    limitFlagIdx >= 0 && args[limitFlagIdx + 1]
      ? Number(args[limitFlagIdx + 1])
      : undefined;

  console.log("Starting live source ingestion...");
  const summaries = await ingestAllSources({ sourceSlugs, limitPerQuery });

  let totalFetched = 0;
  let totalInserted = 0;
  let totalSkipped = 0;
  let failures = 0;

  for (const s of summaries) {
    totalFetched += s.fetched;
    totalInserted += s.inserted;
    totalSkipped += s.skipped;
    if (s.error) {
      failures++;
      console.error(`  [FAIL] ${s.sourceSlug} (${s.sourceFamily}): ${s.error}`);
    } else {
      console.log(
        `  [OK]   ${s.sourceSlug} (${s.sourceFamily}): fetched=${s.fetched}, inserted=${s.inserted}, skipped=${s.skipped}`
      );
    }
  }

  console.log(
    `\nIngestion complete: fetched=${totalFetched}, inserted=${totalInserted}, skipped=${totalSkipped}, failures=${failures}`
  );
}

main()
  .catch((err) => {
    console.error("Ingestion CLI failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
