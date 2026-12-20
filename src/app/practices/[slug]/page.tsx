import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { query } from "@/db/pool";
import {
  getPracticeTrendSnapshots,
  mapPracticeRow,
  type PracticeRowDb,
} from "@/lib/queries";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";
import {
  EVIDENCE_ORIGIN_LABEL,
  type EvidenceOrigin,
} from "@/pipeline/validate-evidence";
import {
  EVIDENCE_STAGE_LABEL,
  MOMENTUM_LABEL_TEXT,
} from "@/components/PracticeCard";
import { MomentumChart } from "@/components/MomentumChart";
import { NoveltyFeedback } from "@/components/NoveltyFeedback";

export const dynamic = "force-dynamic";

async function loadPracticeBySlug(slug: string) {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const redirectTarget = snap.redirects?.[slug];
    if (redirectTarget && redirectTarget !== slug) {
      permanentRedirect(`/practices/${redirectTarget}`);
    }

    const practice = snap.practices.find((p) => p.slug === slug);
    if (!practice) return null;

    const observations = snap.observations
      .filter((o) => o.practice_id === practice.id)
      .map((o) => ({
        ...o,
        published_at: o.published_at ? new Date(o.published_at) : null,
      }));
    const tools = snap.tools
      .filter((t) => t.practice_id === practice.id)
      .slice(0, 12);

    const relIds = snap.relatedByPractice?.[practice.id] ?? [];
    const byId = new Map(snap.practices.map((p) => [p.id, p]));
    const related = relIds
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p))
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        short_description: p.shortDescription,
        disciplines: p.disciplines,
        observation_count: p.observationCount,
      }));

    const trends = snap.trends.filter((t) => t.practiceId === practice.id);
      return {
      practice,
      momentumLabel: practice.momentumLabel ?? "insufficient_data",
      momentumExplanation: practice.momentumExplanation ?? null,
      whatWereLearning: practice.whatWereLearning ?? "",
      workflowShift: practice.workflowShift ?? null,
      insightClaims: practice.insightClaims ?? [],
      observations,
      tools,
      related,
      trends,
    };
  }

  const redir = await query<{ slug: string }>(
    `SELECT p.slug
     FROM practice_slug_redirects r
     JOIN practices p ON p.id = r.target_practice_id
     WHERE r.old_slug = $1 AND p.publication_status = 'published'
     LIMIT 1`,
    [slug]
  );
  if (redir.rows.length > 0 && redir.rows[0].slug !== slug) {
    permanentRedirect(`/practices/${redir.rows[0].slug}`);
  }

  const res = await query<
    PracticeRowDb & {
      what_were_learning: string;
      momentum_label: string;
      momentum_explanation: string | null;
      workflow_shift: { traditional: string; emerging: string } | null;
      insight_claims: Array<{ insight: string; supportingObservationIds: string[] }>;
    }
  >(
    `SELECT * FROM practices WHERE slug = $1 AND publication_status = 'published' LIMIT 1`,
    [slug]
  );
  if (res.rows.length === 0) return null;
  const row = res.rows[0];

  const [aliasesRes, categoriesRes, obsRes, toolsRes, relatedRes, trends] =
    await Promise.all([
      query<{ alias: string }>(
        `SELECT alias FROM practice_aliases WHERE practice_id = $1 ORDER BY alias`,
        [row.id]
      ),
      query<{ name: string }>(
        `SELECT c.name FROM practice_categories pc JOIN categories c ON c.id = pc.category_id WHERE pc.practice_id = $1`,
        [row.id]
      ),
      query<{
        id: string;
        candidate_name: string;
        description: string;
        example_headline: string | null;
        what_they_did: string | null;
        source_author: string | null;
        source_publisher: string | null;
        implementing_practitioner: string | null;
        implementing_organisation: string | null;
        practitioner_name: string | null;
        practitioner_role: string | null;
        organisation_name: string | null;
        evidence_type: string;
        evidence_origin: string;
        commercial_affiliation: string | null;
        adoption_stage: string;
        is_vendor_content: boolean;
        supporting_excerpt: string;
        source_url: string;
        published_at: Date | null;
        reported_outcome: string | null;
        tools: string[];
        source_name: string;
        source_family: string;
        document_title: string;
        collection_mode?: string;
      }>(
        `SELECT o.id, o.candidate_name, o.description, o.example_headline, o.what_they_did,
                o.source_author, o.source_publisher,
                o.implementing_practitioner, o.implementing_organisation,
                o.practitioner_name, o.practitioner_role, o.organisation_name,
                o.evidence_type, o.evidence_origin, o.commercial_affiliation,
                o.adoption_stage, o.is_vendor_content,
                o.supporting_excerpt, o.source_url, o.published_at,
                o.reported_outcome, o.tools, o.collection_mode,
                s.name AS source_name, s.source_family, d.title AS document_title
         FROM practice_observations po
         JOIN observations o ON o.id = po.observation_id
         JOIN documents d ON d.id = o.document_id
         JOIN sources s ON s.id = d.source_id
         WHERE po.practice_id = $1
           AND o.duplicate_group_id IS NULL
           AND o.review_status <> 'rejected'
         ORDER BY o.is_vendor_content ASC, o.published_at DESC NULLS LAST, o.extracted_at DESC`,
        [row.id]
      ),
      query<{
        name: string;
        slug: string;
        official_url: string | null;
        observation_count: number;
      }>(
        `SELECT t.name, t.slug, t.official_url, pt.observation_count
         FROM practice_tools pt
         JOIN tools t ON t.id = pt.tool_id
         WHERE pt.practice_id = $1
         ORDER BY pt.observation_count DESC, t.name ASC
         LIMIT 12`,
        [row.id]
      ),
      query<{
        id: string;
        slug: string;
        name: string;
        short_description: string;
        disciplines: string[];
        observation_count: number;
      }>(
        `SELECT p.id, p.slug, p.name, p.short_description, p.disciplines, p.observation_count
         FROM practice_relationships pr
         JOIN practices p ON p.id = pr.to_practice_id
         WHERE pr.from_practice_id = $1
           AND p.publication_status = 'published'
         ORDER BY pr.strength DESC
         LIMIT 4`,
        [row.id]
      ),
      getPracticeTrendSnapshots(row.id),
    ]);

  return {
    practice: mapPracticeRow(
      row,
      aliasesRes.rows.map((a) => a.alias),
      categoriesRes.rows.map((c) => c.name)
    ),
    momentumLabel: row.momentum_label ?? "insufficient_data",
    momentumExplanation: row.momentum_explanation ?? null,
    whatWereLearning: row.what_were_learning ?? "",
    workflowShift: row.workflow_shift ?? null,
    insightClaims: Array.isArray(row.insight_claims) ? row.insight_claims : [],
    observations: obsRes.rows,
    tools: toolsRes.rows,
    related: relatedRes.rows,
    trends,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const targetSlug = snap.redirects?.[slug] ?? slug;
    const p = snap.practices.find((x) => x.slug === targetSlug);
    if (!p) return { title: "Practice not found" };
    return { title: p.name, description: p.shortDescription };
  }
  const res = await query<{ name: string; short_description: string }>(
    `SELECT name, short_description FROM practices WHERE slug = $1 LIMIT 1`,
    [slug]
  );
  if (res.rows.length === 0) return { title: "Practice not found" };
  return {
    title: res.rows[0].name,
    description: res.rows[0].short_description,
  };
}

function formatDate(d: string | Date | null): string {
  if (!d) return "Date not stated";
  return new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function formatShortDate(d: string | Date | null): string | null {
  if (!d) return null;
  return new Date(d).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
  });
}

export default async function PracticeDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await loadPracticeBySlug(slug);
  if (!data) notFound();

  const {
    practice,
    momentumLabel,
    momentumExplanation,
    whatWereLearning,
    workflowShift,
    insightClaims,
    observations,
    tools,
    related,
    trends,
  } = data;

  const firstSpotted = formatShortDate(practice.firstObservedAt);
  const momentumText = MOMENTUM_LABEL_TEXT[momentumLabel] ?? "Not enough comparable data yet";
  const isInsufficientMomentum = momentumLabel === "insufficient_data";
  const adoptionText =
    EVIDENCE_STAGE_LABEL[practice.highestAdoptionStage] ?? "Demonstrated";
  const activeTrendMonths = trends.filter((t) => t.rawObservationCount > 0).length;
  const showCredibleChart =
    (momentumLabel === "gaining_traction" || momentumLabel === "sustained_interest") &&
    activeTrendMonths >= 3 &&
    observations.length >= 4;

  return (
    <div className="bt-container">
      <div style={{ marginBottom: "14px", fontSize: "0.85rem", color: "var(--bt-muted)" }}>
        <Link href="/explore" style={{ textDecoration: "none", color: "var(--bt-accent)", fontWeight: 600 }}>
          ← Back to all practices
        </Link>
      </div>

      {/* Practice Header */}
      <header className="hs-sheet hs-sheet-pad" style={{ marginBottom: "22px" }}>
        <div className="bt-badges" style={{ marginBottom: "10px" }}>
          {practice.disciplines.map((d) => (
            <span key={d} className={`hs-badge hs-badge-${d}`}>
              {d}
            </span>
          ))}
          {!isInsufficientMomentum && (
            <span
              className={
                momentumLabel === "gaining_traction"
                  ? "hs-badge hs-badge-accelerating"
                  : momentumLabel === "sustained_interest"
                    ? "hs-badge hs-badge-stage"
                    : "hs-badge hs-badge-early"
              }
            >
              Momentum: {momentumText}
            </span>
          )}
          <span className="hs-badge hs-badge-stage">
            Adoption: {adoptionText}
          </span>
        </div>

        <h1 className="bt-h1" style={{ marginBottom: "10px" }}>
          {practice.name}
        </h1>
        <p className="bt-subtitle" style={{ marginBottom: "16px", maxWidth: "74ch", color: "var(--bt-ink-2)" }}>
          {practice.description || practice.shortDescription}
        </p>

        {/* Structural workflow shift when supported by evidence */}
        {workflowShift && (
          <div className="hs-shift-compare" style={{ maxWidth: "780px", marginBottom: "16px" }}>
            <div className="hs-shift-box">
              <div style={{ fontSize: "0.7rem", color: "var(--bt-muted)", textTransform: "uppercase", fontWeight: 700 }}>
                Traditional approach
              </div>
              <div style={{ fontSize: "0.88rem", color: "var(--bt-ink-2)", marginTop: "3px" }}>
                {workflowShift.traditional}
              </div>
            </div>
            <div className="hs-shift-box hs-shift-box-emerging">
              <div style={{ fontSize: "0.7rem", color: "var(--bt-accent)", textTransform: "uppercase", fontWeight: 700 }}>
                Emerging approach
              </div>
              <div style={{ fontSize: "0.88rem", color: "var(--bt-ink)", marginTop: "3px", fontWeight: 500 }}>
                {workflowShift.emerging}
              </div>
            </div>
          </div>
        )}

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px 20px",
            paddingTop: "14px",
            borderTop: "1px solid var(--bt-border)",
            fontSize: "0.86rem",
            color: "var(--bt-muted)",
          }}
        >
          <span>
            <strong style={{ color: "var(--bt-ink)" }}>{observations.length}</strong>{" "}
            {observations.length === 1 ? "documented example" : "documented examples"}
          </span>
          <span>
            <strong style={{ color: "var(--bt-ink)" }}>
              {practice.independentSourceCount}
            </strong>{" "}
            {practice.independentSourceCount === 1
              ? "independent source"
              : "independent sources"}
          </span>
          {firstSpotted && <span>First spotted {firstSpotted}</span>}
          <Link
            href="/methodology"
            style={{ marginLeft: "auto", color: "var(--bt-accent)", textDecoration: "none", fontWeight: 600 }}
          >
            How we classify evidence →
          </Link>
        </div>
      </header>

      <div className="hs-detail-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
          {/* What we're learning (analyst insights, only rendered when substantive) */}
          {(whatWereLearning || insightClaims.length > 0) && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="bt-section-title" style={{ fontSize: "1.15rem", marginBottom: "10px" }}>
                What we&apos;re learning
              </h2>
              {whatWereLearning && (
                <p style={{ margin: insightClaims.length > 0 ? "0 0 12px" : 0, color: "var(--bt-ink-2)", fontSize: "0.94rem" }}>
                  {whatWereLearning}
                </p>
              )}
              {insightClaims.length > 0 && (
                <ul style={{ margin: 0, paddingLeft: "18px", display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.9rem", color: "var(--bt-ink-2)" }}>
                  {insightClaims.map((claim, idx) => (
                    <li key={idx}>
                      {claim.insight}{" "}
                      <span style={{ fontSize: "0.78rem", color: "var(--bt-muted)" }}>
                        ({claim.supportingObservationIds.length}{" "}
                        {claim.supportingObservationIds.length === 1 ? "example" : "examples"})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* Historical chart ONLY when statistically credible (>= 3 months & >= 4 deduplicated examples) */}
          {showCredibleChart && (
            <section>
              <MomentumChart snapshots={trends} />
            </section>
          )}

          {/* Centrepiece: How people are doing it */}
          <section className="hs-sheet">
            <div className="hs-sheet-tint">
              <h2 className="bt-section-title" style={{ fontSize: "1.18rem", marginBottom: "2px" }}>
                How people are doing it
              </h2>
              <p className="bt-section-sub" style={{ fontSize: "0.85rem" }}>
                Real examples collected from practitioners, company teams and public repositories.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {observations.map((obs) => {
                const usageLabel =
                  EVIDENCE_STAGE_LABEL[obs.adoption_stage] ?? "Demonstrated";
                const originKey = (obs.evidence_origin || "independent_practitioner") as EvidenceOrigin;
                const originLabel =
                  EVIDENCE_ORIGIN_LABEL[originKey] ?? "Independent practitioner";

                const implementerLine = [
                  obs.implementing_practitioner,
                  obs.practitioner_role,
                  obs.implementing_organisation,
                ]
                  .filter(Boolean)
                  .join(", ");

                return (
                  <article
                    key={obs.id}
                    style={{
                      padding: "20px 22px",
                      borderBottom: "1px solid var(--bt-border)",
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        flexWrap: "wrap",
                        gap: "8px",
                        marginBottom: "8px",
                      }}
                    >
                      <div className="bt-badges">
                        <span
                          className={
                            obs.adoption_stage === "regularly_used" ||
                            obs.adoption_stage === "adopted_by_team"
                              ? "hs-badge hs-badge-accelerating"
                              : "hs-badge hs-badge-stage"
                          }
                        >
                          {usageLabel}
                        </span>
                        <span className="hs-badge hs-badge-stage">
                          {originLabel}
                          {obs.commercial_affiliation ? ` · ${obs.commercial_affiliation}` : ""}
                        </span>
                      </div>
                      <span style={{ fontSize: "0.8rem", color: "var(--bt-muted)" }}>
                        Published {formatDate(obs.published_at)}
                      </span>
                    </div>

                    <h3
                      style={{
                        margin: "0 0 6px",
                        fontSize: "1.05rem",
                        fontWeight: 700,
                        color: "var(--bt-ink)",
                        lineHeight: 1.32,
                      }}
                    >
                      {obs.example_headline || obs.document_title}
                    </h3>

                    {implementerLine && (
                      <div style={{ fontSize: "0.84rem", color: "var(--bt-muted)", marginBottom: "6px" }}>
                        <strong style={{ color: "var(--bt-ink-2)" }}>Practitioner:</strong>{" "}
                        {implementerLine}
                      </div>
                    )}

                    <p style={{ margin: "0 0 10px", fontSize: "0.93rem", color: "var(--bt-ink-2)" }}>
                      {obs.what_they_did || obs.description}
                    </p>

                    {obs.reported_outcome && (
                      <div
                        style={{
                          fontSize: "0.86rem",
                          color: "var(--bt-emerald)",
                          background: "var(--bt-emerald-soft)",
                          padding: "8px 12px",
                          borderRadius: "6px",
                          marginBottom: "10px",
                        }}
                      >
                        <strong>Reported result:</strong> {obs.reported_outcome}
                      </div>
                    )}

                    <blockquote className="hs-quote">
                      &ldquo;{obs.supporting_excerpt}&rdquo;
                    </blockquote>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        flexWrap: "wrap",
                        gap: "10px",
                        marginTop: "10px",
                        fontSize: "0.82rem",
                      }}
                    >
                      <div style={{ color: "var(--bt-muted)" }}>
                        {obs.tools && obs.tools.length > 0 && (
                          <span>
                            <strong style={{ color: "var(--bt-ink-2)" }}>Tools:</strong>{" "}
                            {obs.tools.join(", ")}
                          </span>
                        )}
                        {obs.source_author && (
                          <span style={{ marginLeft: obs.tools?.length ? "12px" : 0 }}>
                            Written by {obs.source_author}
                          </span>
                        )}
                      </div>
                      <a
                        href={obs.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "var(--bt-accent)", fontWeight: 600 }}
                      >
                        Read original source ({obs.source_publisher || obs.source_name}) ↗
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>

        {/* Sticky Secondary Column */}
        <aside className="bt-sidebar-sticky">
          <div className="hs-sheet hs-sheet-pad">
            <h3 style={{ margin: "0 0 10px", fontSize: "0.92rem", fontWeight: 700, color: "var(--bt-ink)" }}>
              At a glance
            </h3>
            <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.84rem" }}>
              <div style={{ borderBottom: "1px solid #f0efe9", paddingBottom: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "10px" }}>
                  <dt style={{ color: "var(--bt-muted)" }}>Momentum</dt>
                  <dd
                    style={{
                      margin: 0,
                      fontWeight: isInsufficientMomentum ? 500 : 700,
                      color: isInsufficientMomentum ? "var(--bt-muted)" : "var(--bt-ink)",
                      textAlign: "right",
                    }}
                  >
                    {momentumText}
                  </dd>
                </div>
                {!showCredibleChart && momentumExplanation && (
                  <p
                    style={{
                      margin: "5px 0 0",
                      fontSize: "0.78rem",
                      lineHeight: 1.45,
                      color: "var(--bt-muted)",
                    }}
                  >
                    {momentumExplanation}
                  </p>
                )}
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Adoption maturity</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{adoptionText}</dd>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Documented examples</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{observations.length}</dd>
              </div>
              {(() => {
                const backfillCount = observations.filter(
                  (o) => o.collection_mode === "targeted_backfill"
                ).length;
                const monitoredCount = observations.length - backfillCount;
                if (backfillCount === 0) return null;
                return (
                  <>
                    <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                      <dt style={{ color: "var(--bt-muted)" }}>Monitored cohort</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>{monitoredCount}</dd>
                    </div>
                    <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                      <dt style={{ color: "var(--bt-muted)" }}>Historical research</dt>
                      <dd style={{ margin: 0, fontWeight: 600 }}>{backfillCount}</dd>
                    </div>
                  </>
                );
              })()}
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Independent sources</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{practice.independentSourceCount}</dd>
              </div>
              {firstSpotted && (
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <dt style={{ color: "var(--bt-muted)" }}>First spotted</dt>
                  <dd style={{ margin: 0, fontWeight: 600 }}>{firstSpotted}</dd>
                </div>
              )}
            </dl>
          </div>

          <div className="hs-sheet hs-sheet-pad">
            <h3 style={{ margin: "0 0 10px", fontSize: "0.92rem", fontWeight: 700, color: "var(--bt-ink)" }}>
              Tools people use
            </h3>
            {tools.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.84rem", color: "var(--bt-muted)" }}>
                No specific tools named across these examples yet.
              </p>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                {tools.map((t) => (
                  <li
                    key={t.slug}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.86rem",
                      borderBottom: "1px solid #f0efe9",
                      paddingBottom: "6px",
                    }}
                  >
                    <span>{t.name}</span>
                    <span style={{ fontSize: "0.78rem", color: "var(--bt-muted)" }}>
                      {t.observation_count === 1 ? "1 example" : `${t.observation_count} examples`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {related.length > 0 && (
            <div className="hs-sheet hs-sheet-pad">
              <h3 style={{ margin: "0 0 10px", fontSize: "0.92rem", fontWeight: 700, color: "var(--bt-ink)" }}>
                Related practices
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {related.map((r) => (
                  <Link
                    key={r.id}
                    href={`/practices/${r.slug}`}
                    style={{
                      textDecoration: "none",
                      borderBottom: "1px solid #f0efe9",
                      paddingBottom: "10px",
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: "0.88rem", color: "var(--bt-ink)" }}>
                      {r.name}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--bt-muted)", marginTop: "2px" }}>
                      {r.short_description}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <NoveltyFeedback practiceId={practice.id} />
        </aside>
      </div>
    </div>
  );
}
