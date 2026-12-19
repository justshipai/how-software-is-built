import type { Metadata } from "next";
import Link from "next/link";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Collections",
  description:
    "Curated groups of emerging software development practices organised around major workflow shifts.",
};

export default async function CollectionsPage() {
  const rows = isSnapshotMode()
    ? loadCorpusSnapshot().collections
    : (
        await query<{
          id: string;
          slug: string;
          title: string;
          subtitle: string;
          editorial_intro: string;
        }>(
          `SELECT id, slug, title, subtitle, editorial_intro
           FROM collections
           WHERE is_published = TRUE
           ORDER BY display_order ASC`
        )
      ).rows;
  const colsRes = { rows };

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "24px" }}>
        <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
          Collections
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: 0 }}>
          Editorial groupings of granular practices illuminating broader shifts
          in how product, design, and engineering teams operate.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: "18px" }}>
        {colsRes.rows.map((c) => (
          <article key={c.id} className="hs-sheet hs-sheet-pad">
            <h2 className="hs-section-title" style={{ fontSize: "1.3rem" }}>
              {c.title}
            </h2>
            <div style={{ fontSize: "0.9rem", fontWeight: 600, color: "var(--hs-cobalt)", marginBottom: "10px" }}>
              {c.subtitle}
            </div>
            <p style={{ margin: "0 0 16px", fontSize: "0.92rem", color: "var(--hs-ink-2)" }}>
              {c.editorial_intro}
            </p>
            <Link
              href={`/explore?q=${encodeURIComponent(c.title)}`}
              className="hs-btn-secondary"
            >
              Explore related practices →
            </Link>
          </article>
        ))}
      </div>
    </div>
  );
}
