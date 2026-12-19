import Link from "next/link";
import { query } from "@/db/pool";
import { listPractices } from "@/lib/queries";
import { PracticeCard } from "@/components/PracticeCard";

export const dynamic = "force-dynamic";

const EXAMPLE_SEARCHES = [
  "How are teams replacing PRDs?",
  "Parallel coding agents",
  "Generating evals from traces",
  "Design tokens from live sites",
];

export default async function HomePage() {
  const [trendingRes, earlyRes, recentRes, statsRes] = await Promise.all([
    listPractices({ sort: "evidenced", limit: 6, includeDrafts: true }),
    listPractices({ trendStage: "early_signal", sort: "newest", limit: 4, includeDrafts: true }),
    listPractices({ sort: "newest", limit: 6, includeDrafts: true }),
    query<{
      docs: string;
      obs: string;
      practices: string;
      sources: string;
      last_ingest: Date | null;
    }>(
      `SELECT
         (SELECT COUNT(*)::text FROM documents) AS docs,
         (SELECT COUNT(*)::text FROM observations WHERE review_status <> 'rejected') AS obs,
         (SELECT COUNT(*)::text FROM practices WHERE publication_status IN ('published', 'draft')) AS practices,
         (SELECT COUNT(*)::text FROM sources WHERE is_enabled = TRUE) AS sources,
         (SELECT MAX(last_successful_at) FROM sources) AS last_ingest`
    ),
  ]);

  const stats = statsRes.rows[0];
  const lastUpdated = stats?.last_ingest
    ? new Date(stats.last_ingest).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Initial pilot";

  return (
    <div className="hs-container">
      {/* 6.1 Hero */}
      <section className="hs-hero">
        <h1 className="hs-hero-title">Discover new ways to build software.</h1>
        <p className="hs-hero-sub">
          Explore the granular, emerging practices, workflows, and techniques
          changing how product managers, designers, and engineers work—grounded
          in attributable public evidence.
        </p>

        <form action="/explore" method="GET" className="hs-search-form">
          <input
            type="search"
            name="q"
            className="hs-search-input"
            placeholder="Search by activity, workflow, problem, or tool..."
            aria-label="Search emerging software practices"
          />
          <button type="submit" className="hs-btn-primary">
            Search
          </button>
        </form>

        <div className="hs-example-chips">
          <span style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>Try:</span>
          {EXAMPLE_SEARCHES.map((q) => (
            <Link
              key={q}
              href={`/explore?q=${encodeURIComponent(q)}`}
              className="hs-chip"
            >
              {q}
            </Link>
          ))}
        </div>
      </section>

      {/* Live Intelligence Telemetry Strip */}
      <div
        className="hs-sheet"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
          gap: "1px",
          background: "var(--hs-rule)",
          marginBottom: "32px",
        }}
      >
        {[
          { label: "Discovered practices", value: stats?.practices ?? "0" },
          { label: "Grounded observations", value: stats?.obs ?? "0" },
          { label: "Documents analysed", value: stats?.docs ?? "0" },
          { label: "Active source feeds", value: stats?.sources ?? "0" },
          { label: "Last intelligence update", value: lastUpdated },
        ].map((item) => (
          <div
            key={item.label}
            style={{ background: "var(--hs-surface)", padding: "14px 18px" }}
          >
            <div style={{ fontSize: "0.75rem", color: "var(--hs-muted)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
              {item.label}
            </div>
            <div className="hs-mono" style={{ fontSize: "1.25rem", fontWeight: 600, color: "var(--hs-navy)", marginTop: "2px" }}>
              {item.value}
            </div>
          </div>
        ))}
      </div>

      {/* 6.2 Trending / Most Evidenced Practices */}
      <section className="hs-section">
        <div className="hs-section-head">
          <div>
            <h2 className="hs-section-title">Highest-momentum &amp; evidenced practices</h2>
            <p className="hs-section-sub">
              Specific activities observed across independent practitioners, repositories, and publications.
            </p>
          </div>
          <Link href="/explore" className="hs-btn-secondary">
            Explore all practices →
          </Link>
        </div>

        {trendingRes.items.length > 0 ? (
          <div className="hs-card-grid">
            {trendingRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        ) : (
          <div className="hs-sheet hs-sheet-pad" style={{ color: "var(--hs-muted)" }}>
            Practice extraction is currently running. Refresh shortly to view newly discovered practices.
          </div>
        )}
      </section>

      {/* 6.3 Early Signals */}
      {earlyRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Early signals</h2>
              <p className="hs-section-sub">
                Credible emerging activities with limited historical volume—surfaced without inventing growth percentages.
              </p>
            </div>
            <Link href="/explore?trend=early_signal" className="hs-btn-secondary">
              View all early signals →
            </Link>
          </div>
          <div className="hs-card-grid">
            {earlyRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        </section>
      )}

      {/* 6.4 Recently Discovered */}
      {recentRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Recently discovered</h2>
              <p className="hs-section-sub">
                Chronological feed of the newest granular practices entering the database.
              </p>
            </div>
            <Link href="/explore?sort=newest" className="hs-btn-secondary">
              Browse newest →
            </Link>
          </div>
          <div className="hs-table-wrap">
            <table className="hs-table">
              <thead>
                <tr>
                  <th>Practice</th>
                  <th>Disciplines</th>
                  <th>Highest signal</th>
                  <th>First observed</th>
                  <th>Evidence</th>
                </tr>
              </thead>
              <tbody>
                {recentRes.items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <Link
                        href={`/practices/${p.slug}`}
                        style={{ fontWeight: 600, color: "var(--hs-navy)", textDecoration: "none" }}
                      >
                        {p.name}
                      </Link>
                      <div style={{ fontSize: "0.82rem", color: "var(--hs-muted)", marginTop: "2px" }}>
                        {p.shortDescription}
                      </div>
                    </td>
                    <td>
                      <div className="hs-badges">
                        {p.disciplines.map((d) => (
                          <span key={d} className={`hs-badge hs-badge-${d}`}>
                            {d}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.8rem" }}>
                      {p.highestAdoptionStage.replace("_", " ")}
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
                      {p.firstObservedAt
                        ? new Date(p.firstObservedAt).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })
                        : "—"}
                    </td>
                    <td className="hs-mono" style={{ fontSize: "0.82rem" }}>
                      {p.observationCount} obs · {p.independentSourceCount} src
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 6.5 Changing Ways of Working */}
      <section className="hs-section">
        <div className="hs-section-head">
          <div>
            <h2 className="hs-section-title">Changing ways of working</h2>
            <p className="hs-section-sub">
              Editorial comparisons showing how established activities are evolving alongside emerging workflows.
            </p>
          </div>
          <Link href="/collections" className="hs-btn-secondary">
            View collections →
          </Link>
        </div>

        <div className="hs-shift-grid">
          <div className="hs-shift-card">
            <span className="hs-badge hs-badge-product">Product discovery</span>
            <div className="hs-shift-compare">
              <div className="hs-shift-box">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
                  Established approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Written requirements</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)", marginTop: "4px" }}>
                  PRD → Design → Build
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-cobalt)", textTransform: "uppercase" }}>
                  Emerging approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Functional specifications</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-cobalt)", marginTop: "4px" }}>
                  Prototype → Test → Refine
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--hs-ink-2)" }}>
              Some teams are experimenting with executable prototypes alongside or ahead of written PRDs to validate interactions before engineering handoff.
            </p>
          </div>

          <div className="hs-shift-card">
            <span className="hs-badge hs-badge-engineering">Engineering workflow</span>
            <div className="hs-shift-compare">
              <div className="hs-shift-box">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
                  Established approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Single linear branch</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)", marginTop: "4px" }}>
                  Checkout → Edit → PR
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-cobalt)", textTransform: "uppercase" }}>
                  Emerging approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Isolated parallel worktrees</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-cobalt)", marginTop: "4px" }}>
                  Worktrees → Agents → Review
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--hs-ink-2)" }}>
              Engineers are using Git worktrees and disposable environments to supervise multiple independent coding agents without branch collisions.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
