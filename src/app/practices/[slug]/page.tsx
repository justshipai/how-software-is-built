import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { query } from "@/db/pool";
import {
  getPracticeTrendSnapshots,
  mapPracticeRow,
  type PracticeRowDb,
} from "@/lib/queries";
import { ADOPTION_STAGE_LABEL } from "@/lib/types";
import { MomentumChart } from "@/components/MomentumChart";
import { NoveltyFeedback } from "@/components/NoveltyFeedback";

export const dynamic = "force-dynamic";

import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

async function loadPracticeBySlug(slug: string) {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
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
    const related = snap.practices
      .filter(
        (p) =>
          p.id !== practice.id &&
          p.disciplines.some((d) => practice.disciplines.includes(d))
      )
      .slice(0, 5)
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        short_description: p.shortDescription,
        disciplines: p.disciplines,
        observation_count: p.observationCount,
      }));
    const trends = snap.trends.filter((t) => t.practiceId === practice.id);
    return { practice, observations, tools, related, trends };
  }

  const redir = await query<{ slug: string }>(
    `SELECT p.slug
     FROM practice_slug_redirects r
     JOIN practices p ON p.id = r.target_practice_id
     WHERE r.old_slug = $1
     LIMIT 1`,
    [slug]
  );
  if (redir.rows.length > 0) {
    permanentRedirect(`/practices/${redir.rows[0].slug}`);
  }

  const res = await query<PracticeRowDb>(
    `SELECT * FROM practices WHERE slug = $1 AND publication_status <> 'merged' LIMIT 1`,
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
        practitioner_name: string | null;
        practitioner_role: string | null;
        organisation_name: string | null;
        evidence_type: string;
        adoption_stage: string;
        supporting_excerpt: string;
        source_url: string;
        published_at: Date | null;
        reported_outcome: string | null;
        tools: string[];
        source_name: string;
        source_family: string;
        document_title: string;
      }>(
        `SELECT o.id, o.candidate_name, o.description, o.practitioner_name,
                o.practitioner_role, o.organisation_name, o.evidence_type,
                o.adoption_stage, o.supporting_excerpt, o.source_url,
                o.published_at, o.reported_outcome, o.tools,
                s.name AS source_name, s.source_family, d.title AS document_title
         FROM practice_observations po
         JOIN observations o ON o.id = po.observation_id
         JOIN documents d ON d.id = o.document_id
         JOIN sources s ON s.id = d.source_id
         WHERE po.practice_id = $1 AND o.review_status <> 'rejected'
         ORDER BY o.published_at DESC NULLS LAST, o.extracted_at DESC`,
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
         FROM practices p
         CROSS JOIN (SELECT embedding FROM practices WHERE id = $1) curr
         WHERE p.id <> $1
           AND p.publication_status IN ('published', 'draft')
           AND p.embedding IS NOT NULL
           AND curr.embedding IS NOT NULL
         ORDER BY p.embedding <=> curr.embedding ASC
         LIMIT 5`,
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
    const p = loadCorpusSnapshot().practices.find((x) => x.slug === slug);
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
    month: "short",
    year: "numeric",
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

  const { practice, observations, tools, related, trends } = data;

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "14px", fontSize: "0.85rem", color: "var(--hs-muted)" }}>
        <Link href="/explore" style={{ textDecoration: "none", color: "var(--hs-cobalt)" }}>
          ← Back to Explore
        </Link>
      </div>

      {/* 8.1 Practice Overview */}
      <header className="hs-sheet hs-sheet-pad" style={{ marginBottom: "20px" }}>
        <div className="hs-badges" style={{ marginBottom: "10px" }}>
          {practice.disciplines.map((d) => (
            <span key={d} className={`hs-badge hs-badge-${d}`}>
              {d}
            </span>
          ))}
          <span className="hs-badge hs-badge-stage">
            {practice.trendStage.replace("_", " ")}
          </span>
          <span className="hs-badge hs-badge-stage">
            {ADOPTION_STAGE_LABEL[practice.highestAdoptionStage] ?? practice.highestAdoptionStage}
          </span>
        </div>

        <h1 className="hs-hero-title" style={{ marginBottom: "8px" }}>
          {practice.name}
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: "18px" }}>
          {practice.shortDescription}
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(140px, 1fr))",
            gap: "12px",
            paddingTop: "14px",
            borderTop: "1px solid var(--hs-rule)",
          }}
        >
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              Observations
            </div>
            <div className="hs-mono" style={{ fontSize: "1.15rem", fontWeight: 600 }}>
              {practice.observationCount}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              Independent sources
            </div>
            <div className="hs-mono" style={{ fontSize: "1.15rem", fontWeight: 600 }}>
              {practice.independentSourceCount}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              90-day growth
            </div>
            <div className="hs-mono" style={{ fontSize: "1.15rem", fontWeight: 600 }}>
              {practice.growth90d !== null
                ? `${practice.growth90d >= 0 ? "+" : ""}${practice.growth90d}%`
                : "Early signal"}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              Evidence confidence
            </div>
            <div className="hs-mono" style={{ fontSize: "1.15rem", fontWeight: 600 }}>
              {practice.confidenceScore !== null
                ? `${Math.round(practice.confidenceScore * 100)}%`
                : "Initial"}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              First observed
            </div>
            <div className="hs-mono" style={{ fontSize: "0.92rem", fontWeight: 500, marginTop: "3px" }}>
              {formatDate(practice.firstObservedAt)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              Latest evidence
            </div>
            <div className="hs-mono" style={{ fontSize: "0.92rem", fontWeight: 500, marginTop: "3px" }}>
              {formatDate(practice.lastObservedAt)}
            </div>
          </div>
        </div>
      </header>

      <div className="hs-detail-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
          {/* 8.2 Momentum Chart */}
          <MomentumChart
            snapshots={trends}
            earlySignalNote={practice.earlySignalNote}
          />

          {/* 8.3 What it is */}
          <section className="hs-sheet hs-sheet-pad">
            <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
              What it is
            </h2>
            <p style={{ margin: 0, color: "var(--hs-ink-2)", whiteSpace: "pre-line" }}>
              {practice.description || practice.shortDescription}
            </p>
          </section>

          {/* 8.4 How it works */}
          {practice.workflow.length > 0 && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "14px" }}>
                How it works
              </h2>
              <ol className="hs-workflow-list">
                {practice.workflow.map((w) => (
                  <li key={w.step} className="hs-workflow-step">
                    <span className="hs-step-num">{w.step}</span>
                    <div>
                      <strong style={{ color: "var(--hs-navy)" }}>{w.title}</strong>
                      <p style={{ margin: "2px 0 0", fontSize: "0.92rem", color: "var(--hs-ink-2)" }}>
                        {w.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* 8.5 What it changes */}
          {practice.whatItChanges && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
                What it changes
              </h2>
              <p style={{ margin: 0, color: "var(--hs-ink-2)" }}>
                {practice.whatItChanges}
              </p>
            </section>
          )}

          {/* 8.8 Benefits & limitations */}
          {(practice.benefits.length > 0 || practice.limitations.length > 0) && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "14px" }}>
                Benefits &amp; limitations
              </h2>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                  gap: "18px",
                }}
              >
                <div>
                  <h3 style={{ margin: "0 0 8px", fontSize: "0.9rem", color: "var(--hs-teal)" }}>
                    Observed benefits
                  </h3>
                  <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.9rem", color: "var(--hs-ink-2)" }}>
                    {practice.benefits.map((b, i) => (
                      <li key={i} style={{ marginBottom: "6px" }}>
                        {b.claim}{" "}
                        <span className="hs-mono" style={{ fontSize: "0.75rem", color: "var(--hs-muted)" }}>
                          [{b.claimType === "reported_outcome" ? "reported" : "potential"} · {b.supportingObservationIds.length} obs]
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 style={{ margin: "0 0 8px", fontSize: "0.9rem", color: "var(--hs-amber)" }}>
                    Challenges &amp; trade-offs
                  </h3>
                  <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.9rem", color: "var(--hs-ink-2)" }}>
                    {practice.limitations.map((l, i) => (
                      <li key={i} style={{ marginBottom: "6px" }}>
                        {l.claim}{" "}
                        <span className="hs-mono" style={{ fontSize: "0.75rem", color: "var(--hs-muted)" }}>
                          [{l.supportingObservationIds.length} obs]
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* 8.6 & 8.9 Real-world examples & Auditable Evidence Timeline */}
          <section className="hs-sheet">
            <div className="hs-sheet-tint">
              <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "2px" }}>
                Evidence timeline &amp; practitioner observations ({observations.length})
              </h2>
              <p className="hs-section-sub" style={{ fontSize: "0.85rem" }}>
                Every observation below links directly to its attributable public source and verbatim supporting passage.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {observations.map((obs) => (
                <article
                  key={obs.id}
                  style={{
                    padding: "18px 24px",
                    borderBottom: "1px solid var(--hs-rule)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginBottom: "6px",
                    }}
                  >
                    <div className="hs-badges">
                      <span className="hs-badge hs-badge-stage">
                        {obs.adoption_stage.replace("_", " ")}
                      </span>
                      <span className="hs-badge hs-badge-stage">
                        {obs.evidence_type.replace("_", " ")}
                      </span>
                      <span className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)" }}>
                        {obs.source_name}
                      </span>
                    </div>
                    <span className="hs-mono" style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
                      {formatDate(obs.published_at)}
                    </span>
                  </div>

                  <div style={{ fontWeight: 600, color: "var(--hs-navy)", marginBottom: "4px" }}>
                    {obs.document_title}
                  </div>

                  {(obs.practitioner_name || obs.organisation_name) && (
                    <div style={{ fontSize: "0.85rem", color: "var(--hs-muted)", marginBottom: "6px" }}>
                      Practitioner:{" "}
                      {[obs.practitioner_name, obs.practitioner_role, obs.organisation_name]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  )}

                  <blockquote className="hs-quote">
                    &ldquo;{obs.supporting_excerpt}&rdquo;
                  </blockquote>

                  {obs.reported_outcome && (
                    <div style={{ fontSize: "0.85rem", color: "var(--hs-teal)", marginTop: "6px" }}>
                      <strong>Reported outcome:</strong> {obs.reported_outcome}
                    </div>
                  )}

                  <div style={{ marginTop: "8px", fontSize: "0.85rem" }}>
                    <a
                      href={obs.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ color: "var(--hs-cobalt)", fontWeight: 500 }}
                    >
                      Inspect original source ↗
                    </a>
                  </div>
                </article>
              ))}
            </div>
          </section>
        </div>

        {/* Right Sidebar: Tools, Inputs/Outputs, Related Practices, Feedback */}
        <aside style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* 8.7 Tools used */}
          <div className="hs-sheet hs-sheet-pad">
            <h3 style={{ margin: "0 0 10px", fontSize: "0.95rem", color: "var(--hs-navy)" }}>
              Observed tools
            </h3>
            {tools.length === 0 ? (
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--hs-muted)" }}>
                No specific tools named across the observed implementations.
              </p>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: "8px" }}>
                {tools.map((t) => (
                  <li
                    key={t.slug}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: "0.875rem",
                      borderBottom: "1px solid #eef2f6",
                      paddingBottom: "6px",
                    }}
                  >
                    <span>{t.name}</span>
                    <span className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)" }}>
                      {t.observation_count} obs
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Workflow Anatomy (Inputs / Outputs / Replaces) */}
          {(practice.inputs.length > 0 || practice.outputs.length > 0 || practice.replaces.length > 0) && (
            <div className="hs-sheet hs-sheet-pad">
              <h3 style={{ margin: "0 0 10px", fontSize: "0.95rem", color: "var(--hs-navy)" }}>
                Workflow anatomy
              </h3>
              {practice.inputs.length > 0 && (
                <div style={{ marginBottom: "10px" }}>
                  <div style={{ fontSize: "0.72rem", textTransform: "uppercase", color: "var(--hs-muted)" }}>
                    Inputs
                  </div>
                  <div style={{ fontSize: "0.875rem" }}>{practice.inputs.join(" · ")}</div>
                </div>
              )}
              {practice.outputs.length > 0 && (
                <div style={{ marginBottom: "10px" }}>
                  <div style={{ fontSize: "0.72rem", textTransform: "uppercase", color: "var(--hs-muted)" }}>
                    Outputs
                  </div>
                  <div style={{ fontSize: "0.875rem" }}>{practice.outputs.join(" · ")}</div>
                </div>
              )}
              {practice.replaces.length > 0 && (
                <div>
                  <div style={{ fontSize: "0.72rem", textTransform: "uppercase", color: "var(--hs-muted)" }}>
                    Augments or replaces
                  </div>
                  <div style={{ fontSize: "0.875rem" }}>{practice.replaces.join(" · ")}</div>
                </div>
              )}
            </div>
          )}

          {/* 8.10 Related practices */}
          {related.length > 0 && (
            <div className="hs-sheet hs-sheet-pad">
              <h3 style={{ margin: "0 0 10px", fontSize: "0.95rem", color: "var(--hs-navy)" }}>
                Related practices
              </h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {related.map((r) => (
                  <Link
                    key={r.id}
                    href={`/practices/${r.slug}`}
                    style={{
                      textDecoration: "none",
                      borderBottom: "1px solid #eef2f6",
                      paddingBottom: "10px",
                    }}
                  >
                    <div style={{ fontWeight: 600, fontSize: "0.9rem", color: "var(--hs-navy)" }}>
                      {r.name}
                    </div>
                    <div style={{ fontSize: "0.8rem", color: "var(--hs-muted)", marginTop: "2px" }}>
                      {r.short_description}
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          )}

          {/* 31. Novelty feedback */}
          <NoveltyFeedback practiceId={practice.id} />
        </aside>
      </div>
    </div>
  );
}
