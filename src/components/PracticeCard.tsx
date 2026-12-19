import Link from "next/link";
import type { Practice } from "@/lib/types";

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
    month: "long",
  })}`;
}

export function PracticeCard({
  practice,
  matchReason,
}: {
  practice: Practice;
  matchReason?: string;
}) {
  const signal = formatSignalLabel(practice);
  const examplesLabel =
    practice.observationCount === 1
      ? "1 documented example"
      : `${practice.observationCount} documented examples`;
  const sourcesLabel =
    practice.independentSourceCount > 1
      ? `${practice.independentSourceCount} independent sources`
      : formatFirstSpotted(practice.firstObservedAt);

  return (
    <Link href={`/practices/${practice.slug}`} className="hs-card">
      <div>
        <div className="hs-badges">
          {practice.disciplines.map((d) => (
            <span key={d} className={`hs-badge hs-badge-${d}`}>
              {d}
            </span>
          ))}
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
        <h3 className="hs-card-title">{practice.name}</h3>
        <p className="hs-card-desc">{practice.shortDescription}</p>
        {matchReason && (
          <div
            style={{
              marginTop: "8px",
              fontSize: "0.78rem",
              color: "var(--hs-cobalt)",
            }}
          >
            {matchReason}
          </div>
        )}
      </div>

      <div className="hs-card-meta">
        <span>{examplesLabel}</span>
        {sourcesLabel && <span>{sourcesLabel}</span>}
      </div>
    </Link>
  );
}
