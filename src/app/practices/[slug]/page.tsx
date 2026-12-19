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
import { EVIDENCE_STAGE_LABEL } from "@/components/PracticeCard";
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

    // Strictly semantic workflow-relevant related practices (never random discipline fallback)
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
      whatWereLearning: practice.whatWereLearning ?? "",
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

  const res = await query<PracticeRowDb & { what_were_learning: string }>(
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
        practitioner_name: string | null;
        practitioner_role: string | null;
        organisation_name: string | null;
        evidence_type: string;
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
      }>(
        `SELECT o.id, o.candidate_name, o.description, o.example_headline, o.what_they_did,
                o.practitioner_name, o.practitioner_role, o.organisation_name,
                o.evidence_type, o.adoption_stage, o.is_vendor_content,
                o.supporting_excerpt, o.source_url, o.published_at,
                o.reported_outcome, o.tools,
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
    whatWereLearning: row.what_were_learning ?? "",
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

  const { practice, whatWereLearning, observations, tools, related, trends } = data;
  const firstSpotted = formatShortDate(practice.firstObservedAt);

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "14px", fontSize: "0.85rem", color: "var(--hs-muted)" }}>
        <Link href="/explore" style={{ textDecoration: "none", color: "var(--hs-cobalt)" }}>
          ← Back to all practices
        </Link>
      </div>

      {/* Practice Header: conversational intro & plain-English evidence summary */}
      <header className="hs-sheet hs-sheet-pad" style={{ marginBottom: "22px" }}>
        <div className="hs-badges" style={{ marginBottom: "10px" }}>
          {practice.disciplines.map((d) => (
            <span key={d} className={`hs-badge hs-badge-${d}`}>
              {d}
            </span>
          ))}
          {(practice.trendStage === "emerging" || practice.trendStage === "accelerating") && (
            <span className="hs-badge hs-badge-accelerating">Growing interest</span>
          )}
          {practice.trendStage === "early_signal" && (
            <span className="hs-badge hs-badge-early">Early signal</span>
          )}
        </div>

        <h1 className="hs-hero-title" style={{ marginBottom: "10px" }}>
          {practice.name}
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: "16px", maxWidth: "74ch" }}>
          {practice.description || practice.shortDescription}
        </p>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "8px 20px",
            paddingTop: "14px",
            borderTop: "1px solid var(--hs-rule)",
            fontSize: "0.875rem",
            color: "var(--hs-muted)",
          }}
        >
          <span>
            <strong style={{ color: "var(--hs-ink)" }}>{observations.length}</strong>{" "}
            {observations.length === 1 ? "documented example" : "documented examples"}
          </span>
          <span>
            <strong style={{ color: "var(--hs-ink)" }}>
              {practice.independentSourceCount}
            </strong>{" "}
            {practice.independentSourceCount === 1
              ? "independent source"
              : "independent sources"}
          </span>
          {firstSpotted && <span>First spotted {firstSpotted}</span>}
          <Link
            href="/methodology"
            style={{ marginLeft: "auto", color: "var(--hs-cobalt)", textDecoration: "none" }}
          >
            How we classify evidence →
          </Link>
        </div>
      </header>

      <div className="hs-detail-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: "22px" }}>
          {/* Centrepiece: How people are doing it */}
          <section className="hs-sheet">
            <div className="hs-sheet-tint">
              <h2 className="hs-section-title" style={{ fontSize: "1.3rem", marginBottom: "2px" }}>
                How people are doing it
              </h2>
              <p className="hs-section-sub" style={{ fontSize: "0.875rem" }}>
                Real examples collected from practitioners, public repositories and templates.
              </p>
            </div>
            <div style={{ display: "flex", flexDirection: "column" }}>
              {observations.map((obs) => {
                const usageLabel =
                  EVIDENCE_STAGE_LABEL[obs.adoption_stage] ?? "Demonstrated";
                const practitionerLine = [
                  obs.practitioner_name,
                  obs.practitioner_role,
                  obs.organisation_name,
                ]
                  .filter(Boolean)
                  .join(", ");

                return (
                  <article
                    key={obs.id}
                    style={{
                      padding: "20px 24px",
                      borderBottom: "1px solid var(--hs-rule)",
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
                      <div className="hs-badges">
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
                          {obs.is_vendor_content
                            ? "Vendor or template"
                            : "Independent practitioner"}
                        </span>
                      </div>
                      <span style={{ fontSize: "0.82rem", color: "var(--hs-muted)" }}>
                        {formatDate(obs.published_at)}
                      </span>
                    </div>

                    <h3
                      className="hs-serif"
                      style={{
                        margin: "0 0 6px",
                        fontSize: "1.12rem",
                        fontWeight: 600,
                        color: "var(--hs-navy)",
                        lineHeight: 1.3,
                      }}
                    >
                      {obs.example_headline || obs.document_title}
                    </h3>

                    {practitionerLine && (
                      <div style={{ fontSize: "0.85rem", color: "var(--hs-muted)", marginBottom: "8px" }}>
                        {practitionerLine}
                      </div>
                    )}

                    <p style={{ margin: "0 0 10px", fontSize: "0.95rem", color: "var(--hs-ink-2)" }}>
                      {obs.what_they_did || obs.description}
                    </p>

                    {obs.reported_outcome && (
                      <div
                        style={{
                          fontSize: "0.875rem",
                          color: "var(--hs-teal)",
                          background: "var(--hs-teal-soft)",
                          padding: "8px 12px",
                          borderRadius: "4px",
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
                        fontSize: "0.84rem",
                      }}
                    >
                      <div style={{ color: "var(--hs-muted)" }}>
                        {obs.tools && obs.tools.length > 0 && (
                          <span>
                            <strong>Tools:</strong> {obs.tools.join(", ")}
                          </span>
                        )}
                      </div>
                      <a
                        href={obs.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{ color: "var(--hs-cobalt)", fontWeight: 500 }}
                      >
                        Read original source ({obs.source_name}) ↗
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* What we're learning (only shown when substantive) */}
          {whatWereLearning && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
                What we&apos;re learning
              </h2>
              <p style={{ margin: 0, color: "var(--hs-ink-2)", whiteSpace: "pre-line" }}>
                {whatWereLearning}
              </p>
            </section>
          )}

          {/* In the wild: show chart only when >= 2 monthly buckets exist */}
          {trends.length >= 2 && (
            <section>
              <h2 className="hs-section-title" style={{ fontSize: "1.2rem", marginBottom: "10px" }}>
                In the wild
              </h2>
              <MomentumChart snapshots={trends} />
            </section>
          )}
        </div>

        {/* Right Sidebar: At a glance, Tools people use, Related practices, Novelty feedback */}
        <aside className="bt-sidebar-sticky">
          <div className="hs-sheet hs-sheet-pad">
            <h3 style={{ margin: "0 0 10px", fontSize: "0.92rem", fontWeight: 700, color: "var(--bt-ink)" }}>
              At a glance
            </h3>
            <dl style={{ margin: 0, display: "flex", flexDirection: "column", gap: "8px", fontSize: "0.84rem" }}>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Documented examples</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{observations.length}</dd>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Independent sources</dt>
                <dd style={{ margin: 0, fontWeight: 700 }}>{practice.independentSourceCount}</dd>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between", borderBottom: "1px solid #f0efe9", paddingBottom: "6px" }}>
                <dt style={{ color: "var(--bt-muted)" }}>Strongest usage</dt>
                <dd style={{ margin: 0, fontWeight: 600 }}>
                  {EVIDENCE_STAGE_LABEL[practice.highestAdoptionStage] ?? "Demonstrated"}
                </dd>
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
              <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--hs-muted)" }}>
                No specific tools named across these examples yet.
              </p>
            ) : (
              <ul
                style={{
                  listStyle: "none",
                  margin: 0,
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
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
                    <span style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
                      {t.observation_count === 1
                        ? "1 example"
                        : `${t.observation_count} examples`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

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
                    <div style={{ fontSize: "0.82rem", color: "var(--hs-muted)", marginTop: "2px" }}>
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
