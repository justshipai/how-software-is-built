import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { query } from "@/db/pool";
import { mapPracticeRow, type PracticeRowDb } from "@/lib/queries";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";
import { PracticeCard, type PracticeCardMeta } from "@/components/PracticeCard";

export const dynamic = "force-dynamic";

async function loadCollection(slug: string) {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const col = snap.collections.find((c) => c.slug === slug);
    if (!col) return null;

    const byId = new Map(snap.practices.map((p) => [p.id, p]));
    const practices = (col.practiceIds ?? [])
      .map((id) => byId.get(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    const metaById: Record<string, PracticeCardMeta> = {};
    for (const p of practices) {
      metaById[p.id] = {
        sparkline: snap.trends
          .filter((t) => t.practiceId === p.id)
          .map((t) => ({ period: t.periodStart, count: t.rawObservationCount })),
        tools: snap.tools
          .filter((t) => t.practice_id === p.id)
          .map((t) => t.name),
      };
    }

    const practiceIdSet = new Set(practices.map((p) => p.id));
    const noteworthyExamples = snap.observations
      .filter((o) => practiceIdSet.has(o.practice_id) && !o.is_vendor_content)
      .slice(0, 4)
      .map((o) => ({
        ...o,
        practiceName: byId.get(o.practice_id)?.name ?? "",
        practiceSlug: byId.get(o.practice_id)?.slug ?? "",
      }));

    return { col, practices, metaById, noteworthyExamples };
  }

  const colRes = await query<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    editorial_intro: string;
    how_they_relate: string;
    emerging_patterns: string;
    curated_updated_at: Date;
  }>(
    `SELECT id, slug, title, subtitle, editorial_intro, how_they_relate, emerging_patterns, curated_updated_at
     FROM collections WHERE slug = $1 AND is_published = TRUE LIMIT 1`,
    [slug]
  );
  if (colRes.rows.length === 0) return null;
  const row = colRes.rows[0];

  const practicesRes = await query<PracticeRowDb & { momentum_label?: string }>(
    `SELECT p.*
     FROM collection_practices cp
     JOIN practices p ON p.id = cp.practice_id
     WHERE cp.collection_id = $1 AND p.publication_status = 'published'
     ORDER BY cp.display_order ASC`,
    [row.id]
  );

  const practices = practicesRes.rows.map((p) => ({
    ...mapPracticeRow(p),
    momentumLabel: p.momentum_label ?? "insufficient_data",
  }));

  const metaById: Record<string, PracticeCardMeta> = {};
  for (const p of practices) {
    metaById[p.id] = { sparkline: [], tools: [] };
  }

  return {
    col: {
      ...row,
      curated_updated_at: row.curated_updated_at.toISOString(),
    },
    practices,
    metaById,
    noteworthyExamples: [] as Array<{
      id: string;
      example_headline?: string | null;
      what_they_did?: string | null;
      description: string;
      source_url: string;
      source_name: string;
      published_at: string | null;
      practiceName: string;
      practiceSlug: string;
    }>,
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadCollection(slug);
  if (!data) return { title: "Collection not found" };
  return {
    title: data.col.title,
    description: data.col.editorial_intro,
    openGraph: {
      title: `${data.col.title} · Builder Trends`,
      description: data.col.subtitle,
      type: "article",
    },
  };
}

export default async function CollectionDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const data = await loadCollection(slug);
  if (!data) notFound();

  const { col, practices, metaById, noteworthyExamples } = data;
  const updatedStr = col.curated_updated_at
    ? new Date(col.curated_updated_at).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : null;

  return (
    <div className="bt-container">
      <div style={{ marginBottom: "14px", fontSize: "0.85rem", color: "var(--bt-muted)" }}>
        <Link href="/collections" style={{ textDecoration: "none", color: "var(--bt-accent)", fontWeight: 600 }}>
          ← All collections
        </Link>
      </div>

      <header className="hs-sheet hs-sheet-pad" style={{ marginBottom: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "10px", marginBottom: "8px" }}>
          <span className="hs-badge hs-badge-stage">Curated collection</span>
          {updatedStr && (
            <span style={{ fontSize: "0.8rem", color: "var(--bt-muted)" }}>
              Updated {updatedStr}
            </span>
          )}
        </div>
        <h1 className="bt-h1" style={{ marginBottom: "6px" }}>
          {col.title}
        </h1>
        <p style={{ margin: "0 0 12px", fontSize: "1.02rem", fontWeight: 600, color: "var(--bt-accent)" }}>
          {col.subtitle}
        </p>
        <p style={{ margin: 0, color: "var(--bt-ink-2)", maxWidth: "74ch" }}>
          {col.editorial_intro}
        </p>
      </header>

      {(col.how_they_relate || col.emerging_patterns) && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))",
            gap: "16px",
            marginBottom: "26px",
          }}
        >
          {col.how_they_relate && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="bt-section-title" style={{ fontSize: "1.05rem", marginBottom: "8px" }}>
                How these practices fit together
              </h2>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--bt-ink-2)" }}>
                {col.how_they_relate}
              </p>
            </section>
          )}
          {col.emerging_patterns && (
            <section className="hs-sheet hs-sheet-pad">
              <h2 className="bt-section-title" style={{ fontSize: "1.05rem", marginBottom: "8px" }}>
                Emerging patterns
              </h2>
              <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--bt-ink-2)" }}>
                {col.emerging_patterns}
              </p>
            </section>
          )}
        </div>
      )}

      <section className="bt-section" style={{ marginTop: 0 }}>
        <div className="bt-section-head">
          <div>
            <h2 className="bt-section-title">
              Practices in this collection ({practices.length})
            </h2>
            <p className="bt-section-sub">
              Explicitly selected practices contributing to this shift.
            </p>
          </div>
        </div>
        <div className="bt-card-grid">
          {practices.map((p) => (
            <PracticeCard key={p.id} practice={p} meta={metaById[p.id]} />
          ))}
        </div>
      </section>

      {noteworthyExamples.length > 0 && (
        <section className="bt-section">
          <div className="bt-section-head">
            <div>
              <h2 className="bt-section-title">Noteworthy examples</h2>
              <p className="bt-section-sub">
                Selected independent practitioner accounts across these practices.
              </p>
            </div>
          </div>
          <div className="hs-sheet">
            {noteworthyExamples.map((ex) => (
              <article
                key={ex.id}
                style={{ padding: "16px 22px", borderBottom: "1px solid var(--bt-border)" }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "4px" }}>
                  <Link
                    href={`/practices/${ex.practiceSlug}`}
                    style={{ fontSize: "0.78rem", fontWeight: 700, color: "var(--bt-accent)", textDecoration: "none" }}
                  >
                    {ex.practiceName}
                  </Link>
                  {ex.published_at && (
                    <span style={{ fontSize: "0.78rem", color: "var(--bt-muted)" }}>
                      {new Date(ex.published_at).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </span>
                  )}
                </div>
                <h3 style={{ margin: "0 0 6px", fontSize: "1rem", fontWeight: 700 }}>
                  {ex.example_headline || ex.practiceName}
                </h3>
                <p style={{ margin: "0 0 8px", fontSize: "0.88rem", color: "var(--bt-ink-2)" }}>
                  {ex.what_they_did || ex.description}
                </p>
                <a
                  href={ex.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: "0.82rem", color: "var(--bt-accent)", fontWeight: 600 }}
                >
                  Read original source ({ex.source_name}) ↗
                </a>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
