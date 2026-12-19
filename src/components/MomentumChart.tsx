"use client";

import { useState } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import type { TrendSnapshot } from "@/lib/types";
import {
  buildContinuousMonthRange,
  formatMonthShort,
  toMonthStart,
} from "@/lib/time-series";

interface MomentumChartProps {
  snapshots: TrendSnapshot[];
  earlySignalNote?: string | null;
}

export function MomentumChart({ snapshots, earlySignalNote }: MomentumChartProps) {
  const [metric, setMetric] = useState<"raw" | "normalised">("raw");

  const activeSnapshots = (snapshots ?? []).filter((s) => s.rawObservationCount > 0);

  // Never fabricate a chart when historical data is insufficient (Spec §8.2 & §34)
  if (!snapshots || activeSnapshots.length < 3) {
    return (
      <div
        className="hs-sheet hs-sheet-pad"
        style={{ background: "var(--hs-surface-tint)" }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "8px",
          }}
        >
          <span className="hs-badge hs-badge-early">Early signal · Insufficient history</span>
        </div>
        <p style={{ margin: 0, fontSize: "0.9375rem", color: "var(--hs-ink-2)" }}>
          {earlySignalNote ||
            "This practice has real, attributable evidence, but fewer than three distinct monthly observation buckets in the monitored cohort. Historical trend lines are withheld until sufficient time-series evidence is collected."}
        </p>
      </div>
    );
  }

  // Build strictly chronological continuous monthly axis (no skipped months)
  const byMonth = new Map<string, TrendSnapshot>();
  for (const s of snapshots) {
    byMonth.set(toMonthStart(s.periodStart), s);
  }
  const sortedMonths = [...byMonth.keys()].sort();
  const continuousMonths = buildContinuousMonthRange(
    sortedMonths[0],
    sortedMonths[sortedMonths.length - 1]
  );

  const data = continuousMonths.map((monthStart) => {
    const s = byMonth.get(monthStart);
    return {
      period: formatMonthShort(monthStart),
      raw: s ? s.rawObservationCount : 0,
      normalisedPct: s ? Math.round(s.normalisedObservationRate * 10000) / 100 : 0,
      sources: s ? s.independentSourceCount : 0,
      corpus: s ? s.eligibleCorpusCount : 0,
    };
  });

  return (
    <div className="hs-sheet">
      <div
        className="hs-sheet-tint"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "12px",
        }}
      >
        <div>
          <strong style={{ fontSize: "0.9rem", color: "var(--hs-navy)" }}>
            Observed evidence trajectory
          </strong>
          <div style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
            Dated observations from the consistent monitored source cohort, not market-wide adoption surveys.
          </div>
        </div>
        <div style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
          <button
            type="button"
            className="bt-btn-secondary"
            style={{
              whiteSpace: "nowrap",
              ...(metric === "raw"
                ? {
                    borderColor: "var(--bt-accent)",
                    color: "var(--bt-accent)",
                    background: "var(--bt-accent-soft)",
                  }
                : {}),
            }}
            onClick={() => setMetric("raw")}
          >
            Examples
          </button>
          <button
            type="button"
            className="bt-btn-secondary"
            style={{
              whiteSpace: "nowrap",
              ...(metric === "normalised"
                ? {
                    borderColor: "var(--bt-accent)",
                    color: "var(--bt-accent)",
                    background: "var(--bt-accent-soft)",
                  }
                : {}),
            }}
            onClick={() => setMetric("normalised")}
          >
            Normalised share (%)
          </button>
        </div>
      </div>
      <div style={{ padding: "18px 20px 12px", height: 240 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="period"
              tick={{ fontSize: 12, fill: "#526071" }}
              axisLine={{ stroke: "#dce2e8" }}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 12, fill: "#526071" }}
              axisLine={false}
              tickLine={false}
              allowDecimals={metric === "normalised"}
            />
            <Tooltip
              contentStyle={{
                background: "#ffffff",
                border: "1px solid #c2ccd6",
                borderRadius: "4px",
                fontSize: "0.82rem",
              }}
              formatter={(value: unknown) => [
                metric === "raw" ? `${value} observations` : `${value}% of corpus`,
                metric === "raw" ? "Volume" : "Normalised rate",
              ]}
            />
            <Area
              type="monotone"
              dataKey={metric === "raw" ? "raw" : "normalisedPct"}
              stroke="#1b4fd8"
              strokeWidth={2}
              fill="#e8effd"
              fillOpacity={0.7}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
