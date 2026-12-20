import Link from "next/link";
import type { Practice } from "@/lib/types";
import type { SnapshotPractice } from "@/lib/snapshot";
import { Sparkline, type SparklinePoint } from "./Sparkline";

export const EVIDENCE_STAGE_LABEL: Record<string, string> = {
  demonstrated: "Demonstrated",
  experimented_with: "Experimented with",
  implemented: "Implemented",
  regularly_used: "Regularly used",
  adopted_by_team: "Adopted by teams",
  // Legacy fallbacks
  attention: "Demonstrated",
  experimentation: "Experimented with",
  implementation: "Implemented",
  repeated_use: "Regularly used",
  organisational_adoption: "Adopted by teams",
};

export const MOMENTUM_LABEL_TEXT: Record<string, string> = {
  gaining_traction: "Gaining traction",
  sustained_interest: "Sustained interest",
  early_signal: "Early signal",
  insufficient_data: "Not enough comparable data yet",
};

export function hasDisplayableMomentumBadge(momentumKey: string): boolean {
  return (
    momentumKey === "gaining_traction" ||
    momentumKey === "sustained_interest" ||
    momentumKey === "early_signal"
  );
}

function formatFirstSpotted(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return `First spotted ${d.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  })}`;
}

export interface PracticeCardMeta {
  sparkline?: SparklinePoint[];
  tools?: string[];
  monitoredCount?: number;
  backfillCount?: number;
}

export function getMomentumKey(practice: SnapshotPractice | Practice): string {
  return (
    ("momentumLabel" in practice && practice.momentumLabel) ||
    (practice.trendStage === "emerging" || practice.trendStage === "accelerating"
      ? "gaining_traction"
      : practice.trendStage === "stable"
        ? "sustained_interest"
        : practice.trendStage === "early_signal"
          ? "early_signal"
          : "insufficient_data")
  );
}

export function hasCredibleChartForCard(
  practice: SnapshotPractice | Practice,
  meta?: PracticeCardMeta
): boolean {
  const momentumKey = getMomentumKey(practice);
  if (momentumKey !== "gaining_traction" && momentumKey !== "sustained_interest") {
    return false;
  }
  const activeSparklineMonths = (meta?.sparkline ?? []).filter(
    (p) => p.count > 0
  ).length;
  return activeSparklineMonths >= 3 && practice.observationCount >= 4;
}

export function PracticeCard({
  practice,
  matchReason,
  meta,
}: {
  practice: SnapshotPractice | Practice;
  matchReason?: string;
  meta?: PracticeCardMeta;
}) {
  const momentumKey = getMomentumKey(practice);
  const showMomentumBadge = hasDisplayableMomentumBadge(momentumKey);
  const momentumText = MOMENTUM_LABEL_TEXT[momentumKey] ?? "Not enough comparable data yet";
  const adoptionText =
    EVIDENCE_STAGE_LABEL[practice.highestAdoptionStage] ?? "Demonstrated";

  // Strict chart-label agreement: only show sparkline when momentum is established
  // on the monitored cohort (>= 3 active months and >= 4 deduplicated examples).
  const hasCredibleSparkline = hasCredibleChartForCard(practice, meta);

  const topTools = (meta?.tools ?? []).slice(0, 3);
  const examplesLabel =
    practice.observationCount === 1
      ? "1 example"
      : `${practice.observationCount} examples`;
  const hasBackfillSplit = Boolean(
    meta?.backfillCount && meta.backfillCount > 0 && meta.monitoredCount !== undefined
  );
  const splitNote = hasBackfillSplit
    ? ` (${meta!.monitoredCount} monitored, ${meta!.backfillCount} historical)`
    : "";
  const sourcesPart =
    !hasBackfillSplit && practice.independentSourceCount > 1
      ? ` · ${practice.independentSourceCount} sources`
      : "";
  const spotted = formatFirstSpotted(practice.firstObservedAt);

  return (
    <Link href={`/practices/${practice.slug}`} className="bt-card">
      <div>
        <div className="bt-card-top">
          <div className="bt-badges">
            {practice.disciplines.map((d) => (
              <span key={d} className={`hs-badge hs-badge-${d}`}>
                {d}
              </span>
            ))}
          </div>
          {showMomentumBadge && (
            <span
              className={
                momentumKey === "gaining_traction"
                  ? "hs-badge hs-badge-accelerating"
                  : momentumKey === "sustained_interest"
                    ? "hs-badge hs-badge-stage"
                    : "hs-badge hs-badge-early"
              }
            >
              {momentumText}
            </span>
          )}
        </div>

        <h3 className="bt-card-title">{practice.name}</h3>
        <p className="bt-card-desc">{practice.shortDescription}</p>

        {matchReason && (
          <div
            style={{
              marginTop: "8px",
              fontSize: "0.76rem",
              fontWeight: 600,
              color: "var(--bt-accent)",
            }}
          >
            {matchReason}
          </div>
        )}
      </div>

      <div className="bt-card-visual">
        {hasCredibleSparkline ? (
          <Sparkline points={meta!.sparkline!} />
        ) : topTools.length > 0 ? (
          <div className="bt-tools-strip" aria-label="Observed tools">
            {topTools.map((t) => (
              <span key={t} className="bt-tool-chip">
                {t}
              </span>
            ))}
          </div>
        ) : spotted ? (
          <div style={{ fontSize: "0.76rem", color: "var(--bt-muted)" }}>
            {spotted}
          </div>
        ) : null}
      </div>

      <div className="bt-card-footer">
        <span
          title={
            hasBackfillSplit
              ? "Trend charts use the ongoing monitored cohort only. Historical research enriches examples without inflating momentum."
              : undefined
          }
        >
          <strong style={{ color: "var(--bt-ink-2)", fontWeight: 600 }}>
            {adoptionText}
          </strong>{" "}
          · {examplesLabel}
          {splitNote}
          {sourcesPart}
        </span>
        <span className="bt-card-cta">Explore →</span>
      </div>
    </Link>
  );
}
