import { getPool } from "@/db/pool";

export class BudgetExhaustedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BudgetExhaustedError";
  }
}

export interface BudgetConfig {
  monthlyBudgetUsd: number;
  runBudgetUsd: number;
  alertThreshold: number;
}

export function getBudgetConfig(): BudgetConfig {
  return {
    monthlyBudgetUsd: Number(process.env.AI_MONTHLY_BUDGET_USD ?? "15.00"),
    runBudgetUsd: Number(process.env.AI_RUN_BUDGET_USD ?? "3.00"),
    alertThreshold: Number(process.env.AI_BUDGET_ALERT_THRESHOLD ?? "0.80"),
  };
}

export function getCurrentMonthKey(now: Date = new Date()): string {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export interface ReservationResult {
  ledgerId: number;
  reservedUsd: number;
  monthTotalAfterUsd: number;
  budgetPressureAlert: boolean;
}

export async function reserveBudgetAtomically(params: {
  monthKey?: string;
  runId?: string | null;
  operation: "relevance" | "extraction" | "embedding" | "resolution" | "synthesis";
  provider: string;
  model: string;
  estimatedUsd: number;
  config?: BudgetConfig;
}): Promise<ReservationResult> {
  const cfg = params.config ?? getBudgetConfig();
  const monthKey = params.monthKey ?? getCurrentMonthKey();

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(88421001)");

    const monthRes = await client.query<{ total: string }>(
      `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_usd ELSE actual_usd END), 0) AS total
       FROM cost_ledger
       WHERE month_key = $1 AND status IN ('reserved', 'settled')`,
      [monthKey]
    );
    const monthUsed = Number(monthRes.rows[0]?.total ?? 0);

    if (monthUsed + params.estimatedUsd > cfg.monthlyBudgetUsd) {
      throw new BudgetExhaustedError(
        `Monthly AI budget exhausted: $${monthUsed.toFixed(4)} + $${params.estimatedUsd.toFixed(4)} > $${cfg.monthlyBudgetUsd.toFixed(2)}.`
      );
    }

    if (params.runId) {
      const runRes = await client.query<{ total: string }>(
        `SELECT COALESCE(SUM(CASE WHEN status = 'reserved' THEN reserved_usd ELSE actual_usd END), 0) AS total
         FROM cost_ledger
         WHERE run_id = $1 AND status IN ('reserved', 'settled')`,
        [params.runId]
      );
      const runUsed = Number(runRes.rows[0]?.total ?? 0);
      if (runUsed + params.estimatedUsd > cfg.runBudgetUsd) {
        throw new BudgetExhaustedError(
          `Run AI budget exhausted: $${runUsed.toFixed(4)} + $${params.estimatedUsd.toFixed(4)} > $${cfg.runBudgetUsd.toFixed(2)}.`
        );
      }
    }

    const insertRes = await client.query<{ id: number }>(
      `INSERT INTO cost_ledger (
        month_key, run_id, operation, provider, model, reserved_usd, actual_usd, status
      ) VALUES ($1,$2,$3,$4,$5,$6,0,'reserved')
      RETURNING id`,
      [
        monthKey,
        params.runId ?? null,
        params.operation,
        params.provider,
        params.model,
        params.estimatedUsd,
      ]
    );

    await client.query("COMMIT");

    const monthTotalAfterUsd = monthUsed + params.estimatedUsd;
    const budgetPressureAlert =
      monthTotalAfterUsd >= cfg.monthlyBudgetUsd * cfg.alertThreshold;

    return {
      ledgerId: insertRes.rows[0].id,
      reservedUsd: params.estimatedUsd,
      monthTotalAfterUsd,
      budgetPressureAlert,
    };
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}

export async function settleBudgetEntry(params: {
  ledgerId: number;
  actualUsd: number;
  inputTokens: number;
  outputTokens: number;
}): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE cost_ledger
     SET actual_usd = $1, input_tokens = $2, output_tokens = $3, status = 'settled'
     WHERE id = $4`,
    [params.actualUsd, params.inputTokens, params.outputTokens, params.ledgerId]
  );
}

export async function releaseBudgetEntry(ledgerId: number): Promise<void> {
  const pool = getPool();
  await pool.query(
    `UPDATE cost_ledger SET actual_usd = 0, status = 'released' WHERE id = $1`,
    [ledgerId]
  );
}
