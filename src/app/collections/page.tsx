import type { Metadata } from "next";
import Link from "next/link";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections",
  description:
    "Curated editorial collections of related practices illuminating major shifts in how software is built.",
};

export default async function CollectionsPage() {
  const rows = isSnapshotMode()
    ? loadCorpusSnapshot().collections.map((c) => ({
        ...c,
        practiceCount: (c.practiceIds ?? []).length,
      }))
    : (
        await query<{
          id: string;
          slug: string;
          title: string;
          subtitle: string;
          editorial_intro: string;
          practice_count: string;
        }>(
          `SELECT c.id, c.slug, c.title, c.subtitle, c.editorial_intro,
                  COUNT(cp.practice_id)::text AS practice_count
           FROM collections c
           LEFT JOIN collection_practices cp ON cp.collection_id = c.id
           WHERE c.is_published = TRUE
           GROUP BY c.id
           ORDER BY c.display_order ASC`
        )
      ).rows.map((r) => ({ ...r, practiceCount: Number(r.practice_count) }));

  return (
    <div className="bt-container">
      <div style={{ marginBottom: "22px" }}>
        <h1 className="bt-h1">Collections</h1>
        <p className="bt-subtitle">
          Curated groups of related practices exploring structural shifts across
          product management, design and engineering.
        </p>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(320px, 1fr))",
          gap: "16px",
        }}
      >
        {rows.map((c) => (
          <Link key={c.id} href={`/collections/${c.slug}`} className="bt-card">
            <div>
              <div className="bt-card-top" style={{ marginBottom: "6px" }}>
                <span className="hs-badge hs-badge-stage">
                  {c.practiceCount} curated{" "}
                  {c.practiceCount === 1 ? "practice" : "practices"}
                </span>
              </div>
              <h2 className="bt-card-title" style={{ fontSize: "1.15rem" }}>
                {c.title}
              </h2>
              <div
                style={{
                  fontSize: "0.86rem",
                  fontWeight: 600,
                  color: "var(--bt-accent)",
                  marginBottom: "8px",
                }}
              >
                {c.subtitle}
              </div>
              <p
                style={{
                  margin: 0,
                  fontSize: "0.88rem",
                  color: "var(--bt-muted)",
                  lineHeight: 1.5,
                }}
              >
                {c.editorial_intro}
              </p>
            </div>
            <div className="bt-card-footer">
              <span>Editorial briefing</span>
              <span className="bt-card-cta">Read collection →</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
