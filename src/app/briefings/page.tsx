import type { Metadata } from "next";
import Link from "next/link";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Weekly briefings",
  description:
    "Weekly intelligence briefings highlighting genuine new practitioner developments across product, design and engineering.",
};

export default async function BriefingsArchivePage() {
  const briefings = isSnapshotMode()
    ? (loadCorpusSnapshot().weeklyBriefings ?? [])
    : (
        await query<{
          id: string;
          slug: string;
          edition_number: number;
          edition_date: string;
          week_start: string;
          week_end: string;
          title: string;
          summary: string;
        }>(
          `SELECT id, slug, edition_number, edition_date::text, week_start::text, week_end::text, title, summary
           FROM weekly_briefings WHERE status = 'published' ORDER BY edition_date DESC`
        )
      ).rows.map((b) => ({ ...b, items: [] }));

  return (
    <div className="bt-container" style={{ maxWidth: "880px" }}>
      <div style={{ marginBottom: "22px" }}>
        <h1 className="bt-h1">Weekly briefings</h1>
        <p className="bt-subtitle">
          Concise weekly intelligence covering meaningful developments published
          over the previous seven days.
        </p>
      </div>

      {briefings.length === 0 ? (
        <div className="hs-sheet hs-sheet-pad" style={{ color: "var(--bt-muted)" }}>
          No weekly briefings published yet.
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
          {briefings.map((b) => (
            <Link key={b.id} href={`/briefings/${b.slug}`} className="bt-card">
              <div>
                <div className="bt-card-top">
                  <span className="hs-badge hs-badge-accelerating">
                    Edition #{b.edition_number}
                  </span>
                  <span style={{ fontSize: "0.8rem", color: "var(--bt-muted)" }}>
                    {new Date(b.week_start).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                    })}{" "}
                    to{" "}
                    {new Date(b.week_end).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                    })}
                  </span>
                </div>
                <h2 className="bt-card-title" style={{ fontSize: "1.18rem" }}>
                  {b.title}
                </h2>
                <p style={{ margin: 0, fontSize: "0.9rem", color: "var(--bt-ink-2)" }}>
                  {b.summary}
                </p>
              </div>
              <div className="bt-card-footer">
                <span>
                  {b.items?.length
                    ? `${b.items.length} selected developments`
                    : "Weekly intelligence edition"}
                </span>
                <span className="bt-card-cta">Read briefing →</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
