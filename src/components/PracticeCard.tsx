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
  insufficient_data: "Early signal",
};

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
  const momentumKey =
    ("momentumLabel" in practice && practice.momentumLabel) ||
    (practice.trendStage === "emerging" || practice.trendStage === "accelerating"
      ? "gaining_traction"
      : practice.trendStage === "stable"
        ? "sustained_interest"
        : "early_signal");

  const momentumText = MOMENTUM_LABEL_TEXT[momentumKey] ?? "Early signal";
  const adoptionText =
    EVIDENCE_STAGE_LABEL[practice.highestAdoptionStage] ?? "Demonstrated";

  // Strict statistical credibility gate: only show sparkline when >= 3 active monthly buckets AND >= 4 deduplicated examples
  const activeSparklineMonths = (meta?.sparkline ?? []).filter(
    (p) => p.count > 0
  ).length;
  const hasCredibleSparkline = Boolean(
    meta?.sparkline &&
      activeSparklineMonths >= 3 &&
      practice.observationCount >= 4
  );

  const topTools = (meta?.tools ?? []).slice(0, 3);
  const examplesLabel =
    practice.observationCount === 1
      ? "1 example"
      : `${practice.observationCount} examples`;
  const sourcesPart =
    practice.independentSourceCount > 1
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
        <span>
          <strong style={{ color: "var(--bt-ink-2)", fontWeight: 600 }}>
            {adoptionText}
          </strong>{" "}
          · {examplesLabel}
          {sourcesPart}
        </span>
        <span className="bt-card-cta">Explore →</span>
      </div>
    </Link>
  );
}
