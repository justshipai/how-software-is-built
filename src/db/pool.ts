import { Pool, type QueryResult, type QueryResultRow } from "pg";

declare global {
  var __hsibPgPool: Pool | undefined;
}

export function getDatabaseUrl(): string {
  return (
    process.env.DATABASE_URL ||
    "postgresql://hsib:hsib_local_dev@localhost:5432/hsib"
  );
}

export function getPool(): Pool {
  if (!globalThis.__hsibPgPool) {
    globalThis.__hsibPgPool = new Pool({
      connectionString: getDatabaseUrl(),
      max: 12,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
  }
  return globalThis.__hsibPgPool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[]
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function closePool(): Promise<void> {
  if (globalThis.__hsibPgPool) {
    await globalThis.__hsibPgPool.end();
    globalThis.__hsibPgPool = undefined;
  }
}
