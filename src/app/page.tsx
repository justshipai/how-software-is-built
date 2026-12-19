import Link from "next/link";
import { listPractices } from "@/lib/queries";
import { PracticeCard } from "@/components/PracticeCard";

export const dynamic = "force-dynamic";

const EXAMPLE_SEARCHES = [
  "Triage customer feedback",
  "Run coding agents in parallel",
  "Extract design tokens",
  "Prototype with production components",
];

export default async function HomePage() {
  const [tractionRes, recentRes, productRes, designRes, engRes] =
    await Promise.all([
      listPractices({ sort: "evidenced", limit: 6 }),
      listPractices({ sort: "newest", limit: 6 }),
      listPractices({ discipline: "product", sort: "evidenced", limit: 3 }),
      listPractices({ discipline: "design", sort: "evidenced", limit: 3 }),
      listPractices({ discipline: "engineering", sort: "evidenced", limit: 3 }),
    ]);

  return (
    <div className="hs-container">
      {/* Hero */}
      <section className="hs-hero">
        <h1 className="hs-hero-title">
          How software is being built is changing.
        </h1>
        <p className="hs-hero-sub">
          Discover how product managers, designers and engineers are using AI in
          their everyday work. Real examples from real practitioners.
        </p>

        <form action="/explore" method="GET" className="hs-search-form">
          <input
            type="search"
            name="q"
            className="hs-search-input"
            placeholder="Search by activity, workflow, problem or tool..."
            aria-label="Search emerging software practices"
          />
          <button type="submit" className="hs-btn-primary">
            Search
          </button>
        </form>

        <div className="hs-example-chips">
          <span style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
            Try:
          </span>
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

      {/* What's gaining traction */}
      <section className="hs-section" style={{ marginTop: "20px" }}>
        <div className="hs-section-head">
          <div>
            <h2 className="hs-section-title">What&apos;s gaining traction</h2>
            <p className="hs-section-sub">
              Practices showing up across multiple independent teams and sources.
            </p>
          </div>
          <Link href="/explore" className="hs-btn-secondary">
            Explore all practices →
          </Link>
        </div>

        <div className="hs-card-grid">
          {tractionRes.items.map((p) => (
            <PracticeCard key={p.id} practice={p} />
          ))}
        </div>
      </section>

      {/* Recently spotted */}
      {recentRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Recently spotted</h2>
              <p className="hs-section-sub">
                New ways of working that practitioners have started sharing.
              </p>
            </div>
            <Link href="/explore?sort=newest" className="hs-btn-secondary">
              See more recent →
            </Link>
          </div>
          <div className="hs-card-grid">
            {recentRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        </section>
      )}

      {/* Product */}
      {productRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Product</h2>
              <p className="hs-section-sub">
                How product managers are handling discovery, specs and customer feedback.
              </p>
            </div>
            <Link href="/explore?discipline=product" className="hs-btn-secondary">
              All product practices →
            </Link>
          </div>
          <div className="hs-card-grid">
            {productRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        </section>
      )}

      {/* Design */}
      {designRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Design</h2>
              <p className="hs-section-sub">
                How designers are prototyping, auditing systems and working closer to code.
              </p>
            </div>
            <Link href="/explore?discipline=design" className="hs-btn-secondary">
              All design practices →
            </Link>
          </div>
          <div className="hs-card-grid">
            {designRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        </section>
      )}

      {/* Engineering */}
      {engRes.items.length > 0 && (
        <section className="hs-section">
          <div className="hs-section-head">
            <div>
              <h2 className="hs-section-title">Engineering</h2>
              <p className="hs-section-sub">
                How engineers are running agents, testing changes and reviewing code.
              </p>
            </div>
            <Link href="/explore?discipline=engineering" className="hs-btn-secondary">
              All engineering practices →
            </Link>
          </div>
          <div className="hs-card-grid">
            {engRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} />
            ))}
          </div>
        </section>
      )}

      {/* Changing ways of working */}
      <section className="hs-section">
        <div className="hs-section-head">
          <div>
            <h2 className="hs-section-title">Changing ways of working</h2>
            <p className="hs-section-sub">
              Where established habits are giving way to new workflows.
            </p>
          </div>
          <Link href="/collections" className="hs-btn-secondary">
            Browse collections →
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
                <strong style={{ display: "block", marginTop: "4px" }}>Written specs</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)", marginTop: "4px" }}>
                  PRD → Design → Build
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-cobalt)", textTransform: "uppercase" }}>
                  Emerging approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Working prototypes</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-cobalt)", marginTop: "4px" }}>
                  Prototype → Test → Refine
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--hs-ink-2)" }}>
              Product managers and designers are building interactive prototypes with real UI components before writing long requirements docs.
            </p>
          </div>

          <div className="hs-shift-card">
            <span className="hs-badge hs-badge-engineering">Engineering workflow</span>
            <div className="hs-shift-compare">
              <div className="hs-shift-box">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-muted)", textTransform: "uppercase" }}>
                  Established approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>One branch at a time</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-muted)", marginTop: "4px" }}>
                  Checkout → Edit → PR
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.72rem", color: "var(--hs-cobalt)", textTransform: "uppercase" }}>
                  Emerging approach
                </div>
                <strong style={{ display: "block", marginTop: "4px" }}>Parallel agent worktrees</strong>
                <div className="hs-mono" style={{ fontSize: "0.78rem", color: "var(--hs-cobalt)", marginTop: "4px" }}>
                  Worktrees → Agents → Review
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.875rem", color: "var(--hs-ink-2)" }}>
              Developers are spinning up isolated Git worktrees so several coding agents can work on separate tasks concurrently without clashing.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
