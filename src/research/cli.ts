import { loadEnvConfig } from "@next/env";
import { closePool } from "@/db/pool";
import { runResearch } from "./engine";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

async function main() {
  const mode = process.argv[2];
  if (mode !== "initial" && mode !== "daily") {
    throw new Error("Usage: pnpm research initial | daily [resume-date]");
  }
  console.log(JSON.stringify(await runResearch(mode, process.argv[3])));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Research failed");
  process.exitCode = 1;
}).finally(closePool);
