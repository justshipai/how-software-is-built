import type { Metadata } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Methodology",
  description:
    "How practices are discovered, evidence is classified across five adoption levels, and momentum is normalised against corpus coverage.",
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
  const sourcesRes = { rows };

  return (
    <div className="hs-container" style={{ maxWidth: "880px" }}>
      <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
        Methodology &amp; evidence standards
      </h1>
      <p className="hs-hero-sub">
        Builder Trends tracks specific, repeatable activities grounded in
        attributable public evidence. We never fabricate historical series or
        conflate observation growth with market-wide adoption.
      </p>

      <div style={{ display: "flex", flexDirection: "column", gap: "20px" }}>
        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem" }}>
            1. The atomic unit: a granular practice
          </h2>
          <p style={{ color: "var(--hs-ink-2)", marginBottom: 0 }}>
            Every entry must describe an identifiable, repeatable activity
            expressible as <em>perform an activity using a particular method to
            achieve an outcome</em>. Broad industry themes (such as &ldquo;AI
            prototyping&rdquo; or &ldquo;agentic engineering&rdquo;) and bare
            tool mentions are programmatically rejected before resolution.
          </p>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem" }}>
            2. Five-level evidence classification
          </h2>
          <p style={{ color: "var(--hs-ink-2)" }}>
            Talking about a technique is not the same as shipping it or using it
            routinely. Every extracted observation is classified on a five-level
            adoption scale:
          </p>
          <ol style={{ margin: 0, paddingLeft: "20px", color: "var(--hs-ink-2)" }}>
            <li><strong>Level 1 · Attention:</strong> Discussion, prediction, or expression of interest.</li>
            <li><strong>Level 2 · Experimentation:</strong> A practitioner describes trying the practice.</li>
            <li><strong>Level 3 · Implementation:</strong> A working repository, skill file, workflow template, or live demonstration exists.</li>
            <li><strong>Level 4 · Repeated use:</strong> A practitioner reports using the workflow regularly.</li>
            <li><strong>Level 5 · Organisational adoption:</strong> Evidence of integration into a team&apos;s established process.</li>
          </ol>
        </section>

        <section className="hs-sheet hs-sheet-pad">
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem" }}>
            3. Corpus normalisation &amp; early signals
          </h2>
          <p style={{ color: "var(--hs-ink-2)", marginBottom: 0 }}>
            Raw mention counts are misleading whenever new feeds are added. Each
            monthly trend snapshot records both raw observation volume and a
            normalised rate relative to eligible corpus documents published in
            the same period. Practices with small baselines (for example, 1 → 4
            observations) are labelled as <strong>Early signals</strong> with
            percentage growth explicitly withheld rather than showing inflated
            growth claims.
          </p>
        </section>

        <section className="hs-sheet">
          <div className="hs-sheet-tint">
            <h2 className="hs-section-title" style={{ fontSize: "1.2rem", marginBottom: "2px" }}>
              4. Active source coverage
            </h2>
            <p className="hs-section-sub" style={{ fontSize: "0.85rem" }}>
              Live document counts currently indexed across configured source families.
            </p>
          </div>
          <div className="hs-table-wrap" style={{ border: "none" }}>
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Family</th>
                  <th>Historical coverage</th>
                  <th>Documents</th>
                </tr>
              </thead>
              <tbody>
                {sourcesRes.rows.map((s) => (
                  <tr key={s.name}>
                    <td style={{ fontWeight: 500 }}>{s.name}</td>
                    <td className="hs-mono" style={{ fontSize: "0.8rem" }}>{s.source_family}</td>
                    <td style={{ fontSize: "0.85rem", color: "var(--hs-muted)" }}>
                      {s.historical_availability ?? "Recent"}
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
