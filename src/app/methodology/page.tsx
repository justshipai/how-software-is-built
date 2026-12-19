import type { Metadata } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "The actual calculations, evidence classification rules, minimum thresholds, and limitations behind Builder Trends.",
};

export default async function MethodologyPage() {
  const rows = isSnapshotMode()
    ? loadCorpusSnapshot().sources.map((s) => ({
        name: s.name,
        source_family: s.source_family,
        doc_count: s.doc_count,
        obs_count: s.obs_count ?? 0,
      }))
    : (
        await query<{
          name: string;
          source_family: string;
          doc_count: string;
          obs_count: string;
        }>(
          `SELECT s.name, s.source_family,
                  COUNT(DISTINCT d.id)::text AS doc_count,
                  COUNT(DISTINCT o.id)::text AS obs_count
           FROM sources s
           LEFT JOIN documents d ON d.source_id = s.id
           LEFT JOIN observations o ON o.document_id = d.id AND o.duplicate_group_id IS NULL
           WHERE s.is_enabled = TRUE
           GROUP BY s.id
           HAVING COUNT(DISTINCT d.id) > 0
           ORDER BY COUNT(DISTINCT d.id) DESC`
        )
      ).rows.map((r) => ({
        name: r.name,
        source_family: r.source_family,
        doc_count: Number(r.doc_count),
        obs_count: Number(r.obs_count),
      }));

  return (
    <div className="bt-container" style={{ maxWidth: "880px" }}>
      <h1 className="bt-h1" style={{ marginBottom: "8px" }}>
        Methodology and limitations
      </h1>
      <p className="bt-subtitle" style={{ marginBottom: "24px" }}>
        This page documents what Builder Trends actually computes today,
        including our minimum evidence thresholds and known limitations.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
        <section className="hs-sheet hs-sheet-pad">
          <h2 className="bt-section-title" style={{ fontSize: "1.1rem", marginBottom: "8px" }}>
            1. Two separate dimensions: momentum vs adoption maturity
          </h2>
          <p style={{ color: "var(--bt-ink-2)", marginTop: 0 }}>
            We never combine interest and real-world usage into a single score.
            A practice can draw rapid discussion while remaining mostly
            experimental, or be widely used without accelerating further.
          </p>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "14px" }}>
            <div className="hs-shift-box">
              <strong style={{ display: "block", marginBottom: "6px" }}>Momentum (is interest increasing?)</strong>
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.86rem", color: "var(--bt-ink-2)" }}>
                <li><strong>Gaining traction:</strong> At least 4 deduplicated examples across 2+ sources, at least 3 monthly buckets in the trailing 12 months, and a strictly upward slope (&ge; +15% raw average and &ge; +20% corpus-normalised rate) between the earlier and recent halves.</li>
                <li><strong>Sustained interest:</strong> At least 4 examples across 2+ sources and 3+ months, with steady or mature volume (including flat series).</li>
                <li><strong>Early signal:</strong> Fewer than 4 examples or fewer than 3 monthly buckets. Sparklines are withheld.</li>
              </ul>
            </div>
            <div className="hs-shift-box">
              <strong style={{ display: "block", marginBottom: "6px" }}>Adoption maturity (how is it used?)</strong>
              <ul style={{ margin: 0, paddingLeft: "18px", fontSize: "0.86rem", color: "var(--bt-ink-2)" }}>
                <li><strong>Demonstrated:</strong> Shown to be possible (templates, repositories, tutorials, announcements).</li>
                <li><strong>Experimented with:</strong> Tried in a meaningful context.</li>
                <li><strong>Implemented:</strong> Put into practice in real work.</li>
                <li><strong>Regularly used:</strong> Evidence of sustained day-to-day usage.</li>
                <li><strong>Adopted by teams:</strong> Wider team or organisational adoption.</li>
              </ul>
            </div>
          </div>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="bt-section-title" style={{ fontSize: "1.1rem", marginBottom: "8px" }}>
            2. Provenance, deduplication and outcome checks
          </h2>
          <ul style={{ margin: 0, paddingLeft: "18px", color: "var(--bt-ink-2)", display: "flex", flexDirection: "column", gap: "6px", fontSize: "0.9rem" }}>
            <li><strong>Author vs practitioner:</strong> We store the source author and publisher separately from the practitioner or organisation implementing the practice. Newsletter writers reporting on industry trends are not credited as implementers.</li>
            <li><strong>Origin classification:</strong> Every example is tagged across seven origins (independent practitioner, company team account, vendor case study, vendor announcement, tutorial or demonstration, template or repository, or commentary). Templates, repos and announcements are capped at <em>Demonstrated</em>.</li>
            <li><strong>Deduplication:</strong> Multiple observations pointing to the same canonical URL or document within a practice are grouped so one implementation is never counted twice.</li>
            <li><strong>Outcome grounding:</strong> Reported outcomes must be grounded in the source text. Theoretical benefits on workflow templates or generic filler claims are stripped automatically.</li>
            <li><strong>Ongoing monitoring vs targeted historical research:</strong> We separate consistent monitored sources from targeted historical backfill (Jan 2023 onwards). Historical research enriches practice pages and example counts, while momentum labels and trend charts are calculated strictly on the ongoing monitored cohort on a continuous chronological monthly axis.</li>
          </ul>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="bt-section-title" style={{ fontSize: "1.1rem", marginBottom: "8px" }}>
            3. Current limitations
          </h2>
          <p style={{ margin: 0, color: "var(--bt-ink-2)", fontSize: "0.9rem" }}>
            Public internet evidence reflects what practitioners choose to write
            about, not a random survey of the software industry. Engineering
            teams publish publicly more often than product and design teams, and
            many RSS feeds only expose recent entries rather than multi-year
            archives. We normalise monthly observation rates against active
            monitored corpus volume per month, plot continuous calendar months
            including quiet months, and withhold charts whenever history is thin.
          </p>
        </section>

        <section className="hs-sheet">
          <div className="hs-sheet-tint">
            <h2 className="bt-section-title" style={{ fontSize: "1.05rem", marginBottom: "2px" }}>
              4. Active monitored sources ({rows.length})
            </h2>
            <p className="bt-section-sub" style={{ fontSize: "0.84rem" }}>
              Only healthy sources with indexed documents are listed. Broken or inactive feeds are disabled automatically.
            </p>
          </div>
          <div className="hs-table-wrap" style={{ border: "none", borderRadius: 0 }}>
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Type</th>
                  <th>Documents</th>
                  <th>Extracted examples</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr key={s.name}>
                    <td style={{ fontWeight: 600 }}>{s.name}</td>
                    <td style={{ fontSize: "0.84rem", color: "var(--bt-muted)" }}>
                      {s.source_family.replace("_", " ")}
                    </td>
                    <td className="bt-mono">{s.doc_count}</td>
                    <td className="bt-mono">{s.obs_count}</td>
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
