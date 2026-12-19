/**
 * Utilities for continuous, strictly chronological monthly time series.
 * Guarantees that charts and sparklines never skip intermediate calendar months
 * or plot irregular date gaps at equal horizontal spacing.
 */

export interface DatedPoint {
  period: string; // YYYY-MM or YYYY-MM-DD
  count: number;
}

/**
 * Normalises a YYYY-MM or YYYY-MM-DD string to YYYY-MM-01.
 */
export function toMonthStart(dateStr: string): string {
  const ym = dateStr.slice(0, 7);
  return `${ym}-01`;
}

/**
 * Generates every YYYY-MM-01 calendar month inclusively from startMonth to endMonth.
 */
export function buildContinuousMonthRange(
  startMonth: string,
  endMonth: string
): string[] {
  const startYm = startMonth.slice(0, 7);
  const endYm = endMonth.slice(0, 7);
  if (startYm > endYm) return [];

  const [sYear, sMon] = startYm.split("-").map(Number);
  const [eYear, eMon] = endYm.split("-").map(Number);

  const months: string[] = [];
  let y = sYear;
  let m = sMon;

  // Hard guard against malformed ranges (> 120 months)
  let guard = 0;
  while ((y < eYear || (y === eYear && m <= eMon)) && guard < 120) {
    months.push(`${y}-${String(m).padStart(2, "0")}-01`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
    guard++;
  }
  return months;
}

/**
 * Returns the YYYY-MM-DD end-of-month date for a given YYYY-MM-01 string.
 */
export function monthEndFromStart(monthStart: string): string {
  const [y, m] = monthStart.slice(0, 7).split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${y}-${String(m).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`;
}

/**
 * Fills any missing intermediate calendar months with count = 0 and sorts strictly ascending.
 * Never invents counts: missing months are genuinely 0 observed examples in that month.
 */
export function fillContinuousPoints(
  points: DatedPoint[],
  endMonthOverride?: string
): DatedPoint[] {
  if (!points || points.length === 0) return [];

  const byMonth = new Map<string, number>();
  for (const p of points) {
    const key = toMonthStart(p.period);
    byMonth.set(key, (byMonth.get(key) ?? 0) + p.count);
  }

  const sortedKeys = [...byMonth.keys()].sort();
  const firstMonth = sortedKeys[0];
  const lastMonth =
    endMonthOverride && toMonthStart(endMonthOverride) > sortedKeys[sortedKeys.length - 1]
      ? toMonthStart(endMonthOverride)
      : sortedKeys[sortedKeys.length - 1];

  const allMonths = buildContinuousMonthRange(firstMonth, lastMonth);
  return allMonths.map((m) => ({
    period: m,
    count: byMonth.get(m) ?? 0,
  }));
}

const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/**
 * Formats a YYYY-MM or YYYY-MM-DD period as a compact UK month label (e.g. "Oct 25", "Dec 26").
 */
export function formatMonthShort(period: string): string {
  const [yearStr, monStr] = period.slice(0, 7).split("-");
  const monIdx = Number(monStr) - 1;
  if (!yearStr || monIdx < 0 || monIdx > 11) return period.slice(0, 7);
  return `${SHORT_MONTHS[monIdx]} ${yearStr.slice(2)}`;
}
