import type { Metadata } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "How Builder Trends identifies practices, classifies real-world evidence, and avoids overclaiming adoption.",
};

export default async function MethodologyPage() {
  const rows = isSnapshotMode()
    ? loadCorpusSnapshot().sources.map((s) => ({
        ...s,
        doc_count: String(s.doc_count),
      }))
    : (
        await query<{
          name: string;
          source_family: string;
          reliability_tier: string;
          historical_availability: string | null;
          doc_count: string;
        }>(
          `SELECT s.name, s.source_family, s.reliability_tier, s.historical_availability,
                  COUNT(d.id)::text AS doc_count
           FROM sources s
           LEFT JOIN documents d ON d.source_id = s.id
           WHERE s.is_enabled = TRUE
           GROUP BY s.id
           ORDER BY COUNT(d.id) DESC`
        )
      ).rows;

  return (
    <div className="hs-container" style={{ maxWidth: "860px" }}>
      <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
        How Builder Trends works
      </h1>
      <p className="hs-hero-sub">
        Every practice on this site is grounded in real public examples. We
        separate people demonstrating an idea from teams using it in production,
        and we never invent historical charts when data is thin.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.2rem" }}>
            1. What counts as a practice
          </h2>
          <p style={{ color: "var(--hs-ink-2)", marginBottom: 0 }}>
            A practice is a specific, repeatable activity that a product manager,
            designer or engineer would recognise, independent of any single tool
            or vendor. Different implementations of the same activity live
            together as examples under one practice. Different activities stay
            separate.
          </p>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.2rem" }}>
            2. How we classify evidence
          </h2>
          <p style={{ color: "var(--hs-ink-2)" }}>
            A workflow template, a product launch post and an engineer writing
            about six months of production use are very different signals. Each
            example is classified into one of five plain-English categories:
          </p>
          <ul style={{ margin: 0, paddingLeft: "20px", color: "var(--hs-ink-2)", display: "flex", flexDirection: "column", gap: "6px" }}>
            <li><strong>Demonstrated:</strong> Someone has shown how something can work (for example a template, repository or walkthrough).</li>
            <li><strong>Experimented with:</strong> Someone has tried it in a meaningful context.</li>
            <li><strong>Implemented:</strong> Someone has put it into practice in their work.</li>
            <li><strong>Regularly used:</strong> There is evidence of sustained day-to-day usage.</li>
            <li><strong>Adopted by a team:</strong> There is evidence of wider organisational adoption.</li>
          </ul>
          <p style={{ color: "var(--hs-ink-2)", marginTop: "12px", marginBottom: 0 }}>
            We also distinguish vendor-produced templates and announcements from
            independent practitioner accounts, and deduplicate syndicated posts
            referring to the same underlying implementation so nothing is
            double-counted.
          </p>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.2rem" }}>
            3. Trends and early signals
          </h2>
          <p style={{ color: "var(--hs-ink-2)", marginBottom: 0 }}>
            We only describe a practice as growing when there is comparable
            historical evidence normalised against the size of our corpus.
            Adding new publications will never manufacture fake growth. When
            history is limited, we label the practice as an early signal rather
            than showing a misleading percentage.
          </p>
        </section>

        <section className="hs-sheet">
          <div className="hs-sheet-tint">
            <h2 className="hs-section-title" style={{ fontSize: "1.15rem", marginBottom: "2px" }}>
              4. Current sources ({rows.length})
            </h2>
            <p className="hs-section-sub" style={{ fontSize: "0.85rem" }}>
              Public feeds, repositories and practitioner publications we monitor.
            </p>
          </div>
          <div className="hs-table-wrap" style={{ border: "none" }}>
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Documents indexed</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.name}>
                    <td style={{ fontWeight: 500 }}>{s.name}</td>
                    <td style={{ fontSize: "0.85rem", color: "var(--hs-muted)" }}>
                      {s.source_family.replace("_", " ")}
                    </td>
                    <td className="hs-mono">{s.doc_count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
