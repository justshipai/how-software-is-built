import { closePool } from "@/db/pool";
import { recalculateAllTrends } from "@/pipeline/trends";

async function main() {
  console.log("Recalculating normalised trend snapshots...");
  const res = await recalculateAllTrends();
  console.log("Trends recalculated:", res);
}

main()
  .catch((err) => {
    console.error("Trend calculation failed:", err);
    process.exitCode = 1;
  })
  .finally(() => closePool());
