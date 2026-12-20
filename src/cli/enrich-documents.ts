import { closePool } from "@/db/pool";
import { enrichIncompleteDocuments } from "@/pipeline/enrich";

async function main() {
  const limitIdx = process.argv.indexOf("--limit");
  const limit = limitIdx !== -1 ? Number(process.argv[limitIdx + 1]) : 500;
  console.log(`Enriching up to ${limit} incomplete RSS, podcast, and Hacker News documents...`);
  const summary = await enrichIncompleteDocuments({ limit, concurrency: 10 });
  console.log("Enrichment complete:", summary);
}

main()
  .catch((err) => {
    console.error("Enrichment failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
