import Link from "next/link";
import { query } from "@/db/pool";
import { getCorpusStats, listPractices } from "@/lib/queries";
import { isSnapshotMode, loadCorpusSnapshot } from "@/lib/snapshot";
import { HomeDiscovery } from "@/components/HomeDiscovery";
import { PracticeCard, type PracticeCardMeta } from "@/components/PracticeCard";

export const dynamic = "force-dynamic";

async function loadHomeExtras(): Promise<{
  metaById: Record<string, PracticeCardMeta>;
  collections: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
  }>;
}> {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const metaById: Record<string, PracticeCardMeta> = {};

    for (const p of snap.practices) {
      metaById[p.id] = { sparkline: [], tools: [] };
    }
    for (const t of snap.trends) {
      if (!metaById[t.practiceId]) metaById[t.practiceId] = { sparkline: [], tools: [] };
      metaById[t.practiceId].sparkline!.push({
        period: t.periodStart,
        count: t.rawObservationCount,
      });
    }
    for (const tool of snap.tools) {
      if (!metaById[tool.practice_id]) metaById[tool.practice_id] = { sparkline: [], tools: [] };
      if (!metaById[tool.practice_id].tools!.includes(tool.name)) {
        metaById[tool.practice_id].tools!.push(tool.name);
      }
    }

    return { metaById, collections: snap.collections };
  }

  const [trendsRes, toolsRes, colsRes] = await Promise.all([
    query<{ practice_id: string; period_start: string; raw_observation_count: number }>(
      `SELECT practice_id, period_start::text, raw_observation_count
       FROM trend_snapshots
       ORDER BY period_start ASC`
    ),
    query<{ practice_id: string; name: string }>(
      `SELECT pt.practice_id, t.name
       FROM practice_tools pt
       JOIN tools t ON t.id = pt.tool_id
       ORDER BY pt.observation_count DESC, t.name ASC`
    ),
    query<{ id: string; slug: string; title: string; subtitle: string }>(
      `SELECT id, slug, title, subtitle FROM collections WHERE is_published = TRUE ORDER BY display_order ASC`
    ),
  ]);

  const metaById: Record<string, PracticeCardMeta> = {};
  for (const t of trendsRes.rows) {
    if (!metaById[t.practice_id]) metaById[t.practice_id] = { sparkline: [], tools: [] };
    metaById[t.practice_id].sparkline!.push({
      period: t.period_start,
      count: t.raw_observation_count,
    });
  }
  for (const tool of toolsRes.rows) {
    if (!metaById[tool.practice_id]) metaById[tool.practice_id] = { sparkline: [], tools: [] };
    if (!metaById[tool.practice_id].tools!.includes(tool.name)) {
      metaById[tool.practice_id].tools!.push(tool.name);
    }
  }

  return { metaById, collections: colsRes.rows };
}

export default async function HomePage() {
  const [allRes, recentRes, stats, extras] = await Promise.all([
    listPractices({ sort: "evidenced", limit: 100 }),
    listPractices({ sort: "newest", limit: 3 }),
    getCorpusStats(),
    loadHomeExtras(),
  ]);

  const lastUpdated = stats?.last_ingest
    ? new Date(stats.last_ingest).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "Recently updated";

  return (
    <div className="bt-container">
      {/* Compact product-first header */}
      <section className="bt-intro-bar">
        <div>
          <h1 className="bt-h1">How software is being built is changing.</h1>
          <p className="bt-subtitle">
            Discover how product managers, designers and engineers are using AI
            in their everyday work. Real examples from real practitioners.
          </p>
        </div>
        <span className="bt-updated-pill">Updated {lastUpdated}</span>
      </section>

      {/* Immediate interactive discovery grid */}
      <HomeDiscovery practices={allRes.items} metaById={extras.metaById} />

      {/* Recently spotted */}
      {recentRes.items.length > 0 && (
        <section className="bt-section">
          <div className="bt-section-head">
            <div>
              <h2 className="bt-section-title">Recently spotted</h2>
              <p className="bt-section-sub">
                The newest workflows practitioners have started sharing.
              </p>
            </div>
            <Link href="/explore?sort=newest" className="bt-btn-secondary">
              All recent →
            </Link>
          </div>
          <div className="bt-card-grid">
            {recentRes.items.map((p) => (
              <PracticeCard key={p.id} practice={p} meta={extras.metaById[p.id]} />
            ))}
          </div>
        </section>
      )}

      {/* Curated collections */}
      {extras.collections.length > 0 && (
        <section className="bt-section">
          <div className="bt-section-head">
            <div>
              <h2 className="bt-section-title">Curated collections</h2>
              <p className="bt-section-sub">
                Related practices grouped around how teams are shifting their workflows.
              </p>
            </div>
            <Link href="/collections" className="bt-btn-secondary">
              View collections →
            </Link>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: "14px",
            }}
          >
            {extras.collections.map((c) => (
              <Link
                key={c.id}
                href={`/explore?q=${encodeURIComponent(c.title.split(" ").slice(-1)[0])}`}
                className="bt-card"
                style={{ padding: "16px 18px" }}
              >
                <div>
                  <h3 className="bt-card-title" style={{ marginTop: 0 }}>
                    {c.title}
                  </h3>
                  <p className="bt-card-desc">{c.subtitle}</p>
                </div>
                <span className="bt-card-cta">Explore collection →</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Changing ways of working */}
      <section className="bt-section">
        <div className="bt-section-head">
          <div>
            <h2 className="bt-section-title">Changing ways of working</h2>
            <p className="bt-section-sub">
              Where established habits are giving way to new approaches.
            </p>
          </div>
        </div>

        <div className="hs-shift-grid">
          <div className="hs-shift-card">
            <span className="hs-badge hs-badge-product">Product discovery</span>
            <div className="hs-shift-compare">
              <div className="hs-shift-box">
                <div style={{ fontSize: "0.7rem", color: "var(--bt-muted)", textTransform: "uppercase", fontWeight: 700 }}>
                  Established
                </div>
                <strong style={{ display: "block", marginTop: "3px", fontSize: "0.9rem" }}>
                  Written specs
                </strong>
                <div className="bt-mono" style={{ fontSize: "0.74rem", color: "var(--bt-muted)", marginTop: "3px" }}>
                  PRD → Design → Build
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.7rem", color: "var(--bt-accent)", textTransform: "uppercase", fontWeight: 700 }}>
                  Emerging
                </div>
                <strong style={{ display: "block", marginTop: "3px", fontSize: "0.9rem" }}>
                  Working prototypes
                </strong>
                <div className="bt-mono" style={{ fontSize: "0.74rem", color: "var(--bt-accent)", marginTop: "3px" }}>
                  Prototype → Test → Refine
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--bt-muted)" }}>
              Product managers and designers are building interactive prototypes with real UI components before writing long requirements docs.
            </p>
          </div>

          <div className="hs-shift-card">
            <span className="hs-badge hs-badge-engineering">Engineering workflow</span>
            <div className="hs-shift-compare">
              <div className="hs-shift-box">
                <div style={{ fontSize: "0.7rem", color: "var(--bt-muted)", textTransform: "uppercase", fontWeight: 700 }}>
                  Established
                </div>
                <strong style={{ display: "block", marginTop: "3px", fontSize: "0.9rem" }}>
                  One branch at a time
                </strong>
                <div className="bt-mono" style={{ fontSize: "0.74rem", color: "var(--bt-muted)", marginTop: "3px" }}>
                  Checkout → Edit → PR
                </div>
              </div>
              <div className="hs-shift-box hs-shift-box-emerging">
                <div style={{ fontSize: "0.7rem", color: "var(--bt-accent)", textTransform: "uppercase", fontWeight: 700 }}>
                  Emerging
                </div>
                <strong style={{ display: "block", marginTop: "3px", fontSize: "0.9rem" }}>
                  Parallel agent worktrees
                </strong>
                <div className="bt-mono" style={{ fontSize: "0.74rem", color: "var(--bt-accent)", marginTop: "3px" }}>
                  Worktrees → Agents → Review
                </div>
              </div>
            </div>
            <p style={{ margin: 0, fontSize: "0.86rem", color: "var(--bt-muted)" }}>
              Developers are spinning up isolated Git worktrees so several coding agents can work on separate tasks concurrently without clashing.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
