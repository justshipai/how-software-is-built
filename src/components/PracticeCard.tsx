import Link from "next/link";
import type { Practice } from "@/lib/types";
import { Sparkline, type SparklinePoint } from "./Sparkline";

export const EVIDENCE_STAGE_LABEL: Record<string, string> = {
  demonstrated: "Demonstrated",
  experimented_with: "Experimented with",
  implemented: "Implemented",
  regularly_used: "Regularly used",
  adopted_by_team: "Adopted by a team",
  // Legacy fallbacks
  attention: "Demonstrated",
  experimentation: "Experimented with",
  implementation: "Implemented",
  repeated_use: "Regularly used",
  organisational_adoption: "Adopted by a team",
};

function formatSignalLabel(practice: Practice): string | null {
  if (practice.trendStage === "accelerating" || practice.trendStage === "emerging") {
    return "Growing interest";
  }
  if (practice.trendStage === "early_signal") {
    return "Early signal";
  }
  return null;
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
}

export function PracticeCard({
  practice,
  matchReason,
  meta,
}: {
  practice: Practice;
  matchReason?: string;
  meta?: PracticeCardMeta;
}) {
  const signal = formatSignalLabel(practice);
  const hasSparkline = Boolean(meta?.sparkline && meta.sparkline.length >= 2);
  const topTools = (meta?.tools ?? []).slice(0, 3);
  const examplesLabel =
    practice.observationCount === 1
      ? "1 documented example"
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
          {signal && (
            <span
              className={
                signal === "Growing interest"
                  ? "hs-badge hs-badge-accelerating"
                  : "hs-badge hs-badge-early"
              }
            >
              {signal}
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
        {hasSparkline ? (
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
          {examplesLabel}
          {sourcesPart}
        </span>
        <span className="bt-card-cta">Explore →</span>
      </div>
    </Link>
  );
}
