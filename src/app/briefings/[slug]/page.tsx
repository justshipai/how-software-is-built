import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

const CATEGORY_LABEL: Record<string, string> = {
  new_practice: "Newly discovered practice",
  new_evidence: "Significant new evidence",
  notable_implementation: "Notable implementation",
  emerging_approach: "Emerging approach",
  enabling_capability: "Enabling capability",
  assumption_challenged: "Assumption challenged",
};

async function loadBriefing(slug: string) {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    return (snap.weeklyBriefings ?? []).find((b) => b.slug === slug) ?? null;
  }

  const bRes = await query<{
    id: string;
    slug: string;
    edition_number: number;
    edition_date: string;
    week_start: string;
    week_end: string;
    title: string;
    summary: string;
    published_at: Date;
  }>(
    `SELECT id, slug, edition_number, edition_date::text, week_start::text, week_end::text, title, summary, published_at
     FROM weekly_briefings WHERE slug = $1 AND status = 'published' LIMIT 1`,
    [slug]
  );
  if (bRes.rows.length === 0) return null;
  const b = bRes.rows[0];

  const itemsRes = await query<{
    id: string;
    briefing_id: string;
    category: string;
    headline: string;
    what_happened: string;
    why_it_matters: string;
    practice_id: string | null;
    practice_slug: string | null;
    practice_name: string | null;
    source_url: string;
    source_name: string;
    source_published_at: Date;
  }>(
    `SELECT bi.id, bi.briefing_id, bi.category, bi.headline, bi.what_happened, bi.why_it_matters,
            bi.practice_id, p.slug AS practice_slug, p.name AS practice_name,
            bi.source_url, bi.source_name, bi.source_published_at
     FROM briefing_items bi
     LEFT JOIN practices p ON p.id = bi.practice_id
     WHERE bi.briefing_id = $1
     ORDER BY bi.display_order ASC`,
    [b.id]
  );

  return {
    ...b,
    published_at: b.published_at.toISOString(),
    items: itemsRes.rows.map((it) => ({
      ...it,
      source_published_at: it.source_published_at.toISOString(),
    })),
  };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const b = await loadBriefing(slug);
  if (!b) return { title: "Briefing not found" };
  return {
    title: `${b.title} (Edition #${b.edition_number})`,
    description: b.summary,
    openGraph: {
      title: `${b.title} · Builder Trends`,
      description: b.summary,
      type: "article",
    },
  };
}

export default async function BriefingDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const briefing = await loadBriefing(slug);
  if (!briefing) notFound();

  return (
    <div className="bt-container" style={{ maxWidth: "860px" }}>
      <div style={{ marginBottom: "14px", fontSize: "0.85rem" }}>
        <Link href="/briefings" style={{ textDecoration: "none", color: "var(--bt-accent)", fontWeight: 600 }}>
          ← All weekly briefings
        </Link>
      </div>

      <header className="hs-sheet hs-sheet-pad" style={{ marginBottom: "22px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
          <span className="hs-badge hs-badge-accelerating">
            Weekly Briefing #{briefing.edition_number}
          </span>
          <span style={{ fontSize: "0.82rem", color: "var(--bt-muted)" }}>
            Covering{" "}
            {new Date(briefing.week_start).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
            })}{" "}
            to{" "}
            {new Date(briefing.week_end).toLocaleDateString("en-GB", {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </span>
        </div>
        <h1 className="bt-h1" style={{ marginBottom: "8px" }}>
          {briefing.title}
        </h1>
        <p style={{ margin: 0, fontSize: "0.98rem", color: "var(--bt-ink-2)" }}>
          {briefing.summary}
        </p>
      </header>

      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {briefing.items.map((item, idx) => (
          <article key={item.id} className="hs-sheet hs-sheet-pad">
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "8px", marginBottom: "8px" }}>
              <span className="hs-badge hs-badge-stage">
                {idx + 1}. {CATEGORY_LABEL[item.category] ?? item.category}
              </span>
              <span style={{ fontSize: "0.8rem", color: "var(--bt-muted)" }}>
                Published{" "}
                {new Date(item.source_published_at).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                })}
              </span>
            </div>

            <h2 style={{ margin: "0 0 10px", fontSize: "1.12rem", fontWeight: 700, color: "var(--bt-ink)" }}>
              {item.headline}
            </h2>

            <p style={{ margin: "0 0 10px", fontSize: "0.93rem", color: "var(--bt-ink-2)" }}>
              <strong style={{ color: "var(--bt-ink)" }}>What happened: </strong>
              {item.what_happened}
            </p>

            <p style={{ margin: "0 0 14px", fontSize: "0.93rem", color: "var(--bt-ink-2)" }}>
              <strong style={{ color: "var(--bt-ink)" }}>Why it matters: </strong>
              {item.why_it_matters}
            </p>

            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: "12px", paddingTop: "10px", borderTop: "1px solid #f0efe9", fontSize: "0.84rem" }}>
              {item.practice_slug ? (
                <Link
                  href={`/practices/${item.practice_slug}`}
                  style={{ color: "var(--bt-accent)", fontWeight: 700, textDecoration: "none" }}
                >
                  Explore practice: {item.practice_name} →
                </Link>
              ) : (
                <span />
              )}
              <a
                href={item.source_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: "var(--bt-muted)", fontWeight: 500 }}
              >
                Original source ({item.source_name}) ↗
              </a>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}
