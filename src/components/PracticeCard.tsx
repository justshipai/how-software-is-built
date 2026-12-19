import Link from "next/link";
import type { Practice } from "@/lib/types";

const TREND_LABEL: Record<string, string> = {
  early_signal: "Early signal",
  emerging: "Emerging",
  accelerating: "Accelerating",
  established: "Established",
  stable: "Stable",
  declining: "Declining",
  insufficient_data: "Early evidence",
};

const ADOPTION_SHORT: Record<string, string> = {
  attention: "L1 · Attention",
  experimentation: "L2 · Experimentation",
  implementation: "L3 · Implementation",
  repeated_use: "L4 · Repeated use",
  organisational_adoption: "L5 · Organisational",
};

export function PracticeCard({
  practice,
  matchReason,
}: {
  practice: Practice;
  matchReason?: string;
}) {
  const stageClass =
    practice.trendStage === "accelerating"
      ? "hs-badge hs-badge-accelerating"
      : practice.trendStage === "early_signal" || practice.trendStage === "insufficient_data"
        ? "hs-badge hs-badge-early"
        : "hs-badge hs-badge-stage";

  return (
    <Link href={`/practices/${practice.slug}`} className="hs-card">
      <div>
        <div className="hs-badges">
          {practice.disciplines.map((d) => (
            <span key={d} className={`hs-badge hs-badge-${d}`}>
              {d}
            </span>
          ))}
          <span className={stageClass}>
            {TREND_LABEL[practice.trendStage] ?? practice.trendStage}
          </span>
        </div>
        <h3 className="hs-card-title">{practice.name}</h3>
        <p className="hs-card-desc">{practice.shortDescription}</p>
        {matchReason && (
          <div
            className="hs-mono"
            style={{
              marginTop: "8px",
              fontSize: "0.75rem",
              color: "var(--hs-cobalt)",
            }}
          >
            {matchReason}
          </div>
        )}
      </div>

      <div className="hs-card-meta">
        <span className="hs-mono">
          {ADOPTION_SHORT[practice.highestAdoptionStage] ?? practice.highestAdoptionStage}
        </span>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          {practice.growth90d !== null ? (
            <span className="hs-mono hs-growth-pos">
              {practice.growth90d >= 0 ? `+${practice.growth90d}%` : `${practice.growth90d}%`}
            </span>
          ) : null}
          <span className="hs-mono">
            {practice.observationCount} obs · {practice.independentSourceCount} src
          </span>
        </div>
      </div>
    </Link>
  );
}
