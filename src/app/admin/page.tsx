import type { Metadata } from "next";
import { query } from "@/db/pool";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Editorial & Ingestion Admin",
};

export default async function AdminPage() {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const c = {
      docs: String(snap.stats.docs),
      relevant_docs: String(snap.stats.relevantDocs),
      valid_obs: String(snap.stats.validObs),
      practices: String(snap.stats.practices),
      pending_review: String(snap.stats.pendingReview),
    };
    const sourcesRes = {
      rows: snap.sources.map((s) => ({
        ...s,
        doc_count: String(s.doc_count),
        last_successful_at: s.last_successful_at ? new Date(s.last_successful_at) : null,
      })),
    };
    const reviewRes = {
      rows: snap.reviewQueue.map((r) => ({
        ...r,
        created_at: new Date(r.created_at),
      })),
    };
    const costRes = { rows: snap.costLedger };

    return (
      <div className="hs-container">
        <div style={{ marginBottom: "22px" }}>
          <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
            Editorial &amp; ingestion overview
          </h1>
          <p className="hs-hero-sub" style={{ marginBottom: 0 }}>
            Live operational health, source coverage, AI processing costs, and
            items awaiting editorial review (snapshot exported{" "}
            {new Date(snap.exportedAt).toLocaleDateString("en-GB")}).
          </p>
        </div>

        <div
          className="hs-sheet"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
            gap: "1px",
            background: "var(--hs-rule)",
            marginBottom: "28px",
          }}
        >
          {[
            { label: "Documents processed", value: c.docs },
            { label: "Relevant documents", value: c.relevant_docs },
            { label: "Valid observations", value: c.valid_obs },
            { label: "Canonical practices", value: c.practices },
            { label: "Awaiting review", value: c.pending_review },
          ].map((k) => (
            <div key={k.label} style={{ background: "#ffffff", padding: "14px 18px" }}>
              <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
                {k.label}
              </div>
              <div className="hs-mono" style={{ fontSize: "1.35rem", fontWeight: 600, color: "var(--hs-navy)" }}>
                {k.value}
              </div>
            </div>
          ))}
        </div>

        <section className="hs-section" style={{ marginTop: 0 }}>
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
            Source ingestion health
          </h2>
          <div className="hs-table-wrap">
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Source</th>
                  <th>Family</th>
                  <th>Documents</th>
                  <th>Status</th>
                  <th>Last successful run</th>
                </tr>
              </thead>
              <tbody>
                {sourcesRes.rows.map((s) => (
                  <tr key={s.name}>
                    <td style={{ fontWeight: 500 }}>{s.name}</td>
                    <td className="hs-mono" style={{ fontSize: "0.8rem" }}>{s.source_family}</td>
                    <td className="hs-mono">{s.doc_count}</td>
                    <td>
                      <span
                        className={`hs-badge ${
                          s.last_error_message ? "hs-badge-early" : "hs-badge-accelerating"
                        }`}
                      >
                        {s.last_error_message ? "Needs attention" : "Healthy"}
                      </span>
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
                      {s.last_successful_at
                        ? new Date(s.last_successful_at).toLocaleString("en-GB")
                        : "Never"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hs-section">
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
            AI processing cost ledger
          </h2>
          <div className="hs-table-wrap">
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Operation</th>
                  <th>Calls</th>
                  <th>Input tokens</th>
                  <th>Output tokens</th>
                  <th>Actual cost (USD)</th>
                </tr>
              </thead>
              <tbody>
                {costRes.rows.map((r) => (
                  <tr key={r.operation}>
                    <td className="hs-mono">{r.operation}</td>
                    <td className="hs-mono">{r.calls}</td>
                    <td className="hs-mono">{Number(r.input_tokens).toLocaleString("en-GB")}</td>
                    <td className="hs-mono">{Number(r.output_tokens).toLocaleString("en-GB")}</td>
                    <td className="hs-mono">${r.total_usd}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hs-section">
          <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
            Review queue ({reviewRes.rows.length} shown)
          </h2>
          <div className="hs-table-wrap">
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Reason</th>
                  <th>Details</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {reviewRes.rows.map((item) => (
                  <tr key={item.id}>
                    <td className="hs-mono" style={{ fontSize: "0.78rem" }}>{item.item_type}</td>
                    <td>{item.reason}</td>
                    <td className="hs-mono" style={{ fontSize: "0.75rem", color: "var(--hs-muted)" }}>
                      {JSON.stringify(item.payload).slice(0, 140)}
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)" }}>
                      {new Date(item.created_at).toLocaleDateString("en-GB")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    );
  }

  const [countsRes, sourcesRes, reviewRes, costRes] = await Promise.all([
    query<{
      docs: string;
      relevant_docs: string;
      valid_obs: string;
      practices: string;
      pending_review: string;
    }>(
      `SELECT
         (SELECT COUNT(*)::text FROM documents) AS docs,
         (SELECT COUNT(*)::text FROM documents WHERE relevance_status = 'relevant') AS relevant_docs,
         (SELECT COUNT(*)::text FROM observations WHERE review_status <> 'rejected') AS valid_obs,
         (SELECT COUNT(*)::text FROM practices WHERE publication_status <> 'merged') AS practices,
         (SELECT COUNT(*)::text FROM review_queue WHERE status = 'pending') AS pending_review`
    ),
    query<{
      name: string;
      source_family: string;
      doc_count: string;
      last_successful_at: Date | null;
      last_error_message: string | null;
    }>(
      `SELECT s.name, s.source_family, COUNT(d.id)::text AS doc_count,
              s.last_successful_at, s.last_error_message
       FROM sources s
       LEFT JOIN documents d ON d.source_id = s.id
       GROUP BY s.id
       ORDER BY COUNT(d.id) DESC`
    ),
    query<{
      id: string;
      item_type: string;
      reason: string;
      payload: Record<string, unknown>;
      created_at: Date;
    }>(
      `SELECT id, item_type, reason, payload, created_at
       FROM review_queue
       WHERE status = 'pending'
       ORDER BY created_at DESC
       LIMIT 25`
    ),
    query<{
      operation: string;
      calls: string;
      total_usd: string;
      input_tokens: string;
      output_tokens: string;
    }>(
      `SELECT operation,
              COUNT(*)::text AS calls,
              ROUND(COALESCE(SUM(actual_usd), 0)::numeric, 5)::text AS total_usd,
              COALESCE(SUM(input_tokens), 0)::text AS input_tokens,
              COALESCE(SUM(output_tokens), 0)::text AS output_tokens
       FROM cost_ledger
       WHERE status = 'settled'
       GROUP BY operation
       ORDER BY SUM(actual_usd) DESC`
    ),
  ]);

  const c = countsRes.rows[0];

  return (
    <div className="hs-container">
      <div style={{ marginBottom: "22px" }}>
        <h1 className="hs-hero-title" style={{ fontSize: "2rem" }}>
          Editorial &amp; ingestion overview
        </h1>
        <p className="hs-hero-sub" style={{ marginBottom: 0 }}>
          Live operational health, source coverage, AI processing costs, and
          items awaiting editorial review.
        </p>
      </div>

      {/* KPI Strip */}
      <div
        className="hs-sheet"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: "1px",
          background: "var(--hs-rule)",
          marginBottom: "28px",
        }}
      >
        {[
          { label: "Documents processed", value: c?.docs ?? "0" },
          { label: "Relevant documents", value: c?.relevant_docs ?? "0" },
          { label: "Valid observations", value: c?.valid_obs ?? "0" },
          { label: "Canonical practices", value: c?.practices ?? "0" },
          { label: "Awaiting review", value: c?.pending_review ?? "0" },
        ].map((k) => (
          <div key={k.label} style={{ background: "#ffffff", padding: "14px 18px" }}>
            <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
              {k.label}
            </div>
            <div className="hs-mono" style={{ fontSize: "1.35rem", fontWeight: 600, color: "var(--hs-navy)" }}>
              {k.value}
            </div>
          </div>
        ))}
      </div>

      {/* Source Health */}
      <section className="hs-section" style={{ marginTop: 0 }}>
        <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
          Source ingestion health
        </h2>
        <div className="hs-table-wrap">
          <table className="hs-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Family</th>
                <th>Documents</th>
                <th>Status</th>
                <th>Last successful run</th>
              </tr>
            </thead>
            <tbody>
              {sourcesRes.rows.map((s) => (
                <tr key={s.name}>
                  <td style={{ fontWeight: 500 }}>{s.name}</td>
                  <td className="hs-mono" style={{ fontSize: "0.8rem" }}>{s.source_family}</td>
                  <td className="hs-mono">{s.doc_count}</td>
                  <td>
                    <span
                      className={`hs-badge ${
                        s.last_error_message ? "hs-badge-early" : "hs-badge-accelerating"
                      }`}
                    >
                      {s.last_error_message ? "Needs attention" : "Healthy"}
                    </span>
                  </td>
                  <td className="hs-mono" style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
                    {s.last_successful_at
                      ? new Date(s.last_successful_at).toLocaleString("en-GB")
                      : "Never"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* AI Processing Cost Ledger */}
      <section className="hs-section">
        <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
          AI processing cost ledger
        </h2>
        <div className="hs-table-wrap">
          <table className="hs-table">
            <thead>
              <tr>
                <th>Operation</th>
                <th>Calls</th>
                <th>Input tokens</th>
                <th>Output tokens</th>
                <th>Actual cost (USD)</th>
              </tr>
            </thead>
            <tbody>
              {costRes.rows.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ color: "var(--hs-muted)" }}>
                    No settled AI calls recorded yet.
                  </td>
                </tr>
              ) : (
                costRes.rows.map((r) => (
                  <tr key={r.operation}>
                    <td className="hs-mono">{r.operation}</td>
                    <td className="hs-mono">{r.calls}</td>
                    <td className="hs-mono">{Number(r.input_tokens).toLocaleString("en-GB")}</td>
                    <td className="hs-mono">{Number(r.output_tokens).toLocaleString("en-GB")}</td>
                    <td className="hs-mono">${r.total_usd}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Editorial Review Queue */}
      <section className="hs-section">
        <h2 className="hs-section-title" style={{ fontSize: "1.25rem", marginBottom: "10px" }}>
          Review queue ({reviewRes.rows.length} shown)
        </h2>
        <div className="hs-table-wrap">
          <table className="hs-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Reason</th>
                <th>Details</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {reviewRes.rows.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ color: "var(--hs-muted)" }}>
                    Review queue is currently clear.
                  </td>
                </tr>
              ) : (
                reviewRes.rows.map((item) => (
                  <tr key={item.id}>
                    <td className="hs-mono" style={{ fontSize: "0.78rem" }}>{item.item_type}</td>
                    <td>{item.reason}</td>
                    <td className="hs-mono" style={{ fontSize: "0.75rem", color: "var(--hs-muted)" }}>
                      {JSON.stringify(item.payload).slice(0, 140)}
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)" }}>
                      {new Date(item.created_at).toLocaleDateString("en-GB")}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
