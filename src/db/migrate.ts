import { loadEnvConfig } from "@next/env";
import fs from "node:fs";
import path from "node:path";
import { getPool, closePool } from "./pool";

export async function runMigrations(migrationsDir?: string, researchOnly = true): Promise<string[]> {
  const dir = migrationsDir ?? path.resolve(process.cwd(), "migrations");
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".sql") && (!researchOnly || ["007_research_first.sql", "008_research_outcomes.sql"].includes(f)))
    .sort();

  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const appliedRes = await pool.query<{ version: string }>(
    "SELECT version FROM schema_migrations"
  );
  const applied = new Set(appliedRes.rows.map((r) => r.version));
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query(
        "INSERT INTO schema_migrations (version) VALUES ($1) ON CONFLICT DO NOTHING",
        [file]
      );
      await client.query("COMMIT");
      newlyApplied.push(file);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  return newlyApplied;
}

if (require.main === module) {
  loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is required for the research database migration");
    process.exit(1);
  }
  runMigrations()
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations: ${applied.join(", ")}`
          : "All migrations already applied."
      );
    })
    .catch((err) => {
      console.error("Migration failed:", err);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
