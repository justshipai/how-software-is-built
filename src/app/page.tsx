import Link from "next/link";
import { query } from "@/db/pool";
import { getCorpusStats, listPractices } from "@/lib/queries";
import {
  isSnapshotMode,
  loadCorpusSnapshot,
  type SnapshotWeeklyBriefing,
} from "@/lib/snapshot";
import { HomeDiscovery } from "@/components/HomeDiscovery";
import { type PracticeCardMeta } from "@/components/PracticeCard";

export const dynamic = "force-dynamic";

async function loadHomeExtras(): Promise<{
  metaById: Record<string, PracticeCardMeta>;
  collections: Array<{
    id: string;
    slug: string;
    title: string;
    subtitle: string;
    practiceCount: number;
  }>;
  latestBriefing: SnapshotWeeklyBriefing | null;
}> {
  if (isSnapshotMode()) {
    const snap = loadCorpusSnapshot();
    const metaById: Record<string, PracticeCardMeta> = {};

    for (const p of snap.practices) {
      metaById[p.id] = { sparkline: [], tools: [], monitoredCount: 0, backfillCount: 0 };
    }
    for (const o of snap.observations) {
      if (!metaById[o.practice_id]) {
        metaById[o.practice_id] = { sparkline: [], tools: [], monitoredCount: 0, backfillCount: 0 };
      }
      if (o.collection_mode === "targeted_backfill") {
        metaById[o.practice_id].backfillCount = (metaById[o.practice_id].backfillCount ?? 0) + 1;
      } else {
        metaById[o.practice_id].monitoredCount = (metaById[o.practice_id].monitoredCount ?? 0) + 1;
      }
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

    return {
      metaById,
      collections: snap.collections.map((c) => ({
        id: c.id,
        slug: c.slug,
        title: c.title,
        subtitle: c.subtitle,
        practiceCount: (c.practiceIds ?? []).length,
      })),
      latestBriefing: snap.weeklyBriefings?.[0] ?? null,
    };
  }

  const [trendsRes, toolsRes, colsRes, countsRes] = await Promise.all([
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
    query<{ id: string; slug: string; title: string; subtitle: string; practice_count: string }>(
      `SELECT c.id, c.slug, c.title, c.subtitle, COUNT(cp.practice_id)::text AS practice_count
       FROM collections c
       LEFT JOIN collection_practices cp ON cp.collection_id = c.id
       WHERE c.is_published = TRUE
       GROUP BY c.id
       ORDER BY c.display_order ASC`
    ),
    query<{ practice_id: string; collection_mode: string; cnt: string }>(
      `SELECT po.practice_id, o.collection_mode, COUNT(DISTINCT o.id)::text AS cnt
       FROM practice_observations po
       JOIN observations o ON o.id = po.observation_id
       WHERE o.duplicate_group_id IS NULL AND o.review_status <> 'rejected'
       GROUP BY 1, 2`
    ),
  ]);

  const metaById: Record<string, PracticeCardMeta> = {};
  for (const c of countsRes.rows) {
    if (!metaById[c.practice_id]) {
      metaById[c.practice_id] = { sparkline: [], tools: [], monitoredCount: 0, backfillCount: 0 };
    }
    if (c.collection_mode === "targeted_backfill") {
      metaById[c.practice_id].backfillCount = Number(c.cnt);
    } else {
      metaById[c.practice_id].monitoredCount = Number(c.cnt);
    }
  }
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

  return {
    metaById,
    collections: colsRes.rows.map((c) => ({
      ...c,
      practiceCount: Number(c.practice_count),
    })),
    latestBriefing: null,
  };
}

export default async function HomePage() {
  const [allRes, stats, extras] = await Promise.all([
    listPractices({ sort: "evidenced", limit: 200 }),
    getCorpusStats(),
    loadHomeExtras(),
  ]);
  const primaryPractices = allRes.items.filter(
    (p) => !("editorialStatus" in p && p.editorialStatus === "archived_established")
  );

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
          <h1 className="bt-h1">Stay ahead of how software is built.</h1>
          <p className="bt-subtitle">
            Discover emerging ways of working across product, design and
            engineering. Learn what&apos;s working for others, what to try next
            and how to stay relevant as AI reshapes your profession.
          </p>
        </div>
        <span className="bt-updated-pill">Updated {lastUpdated}</span>
      </section>

      {/* Prominent Weekly Intelligence Briefing: What's new this week */}
      {extras.latestBriefing && extras.latestBriefing.items.length > 0 && (
        <section
          className="hs-sheet"
          style={{ marginBottom: "24px", borderColor: "#d6dff5" }}
          aria-labelledby="weekly-briefing-heading"
        >
          <div
            className="hs-sheet-tint"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: "10px",
              background: "#f6f8fe",
            }}
          >
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h2
                  id="weekly-briefing-heading"
                  className="bt-section-title"
                  style={{ fontSize: "1.05rem", margin: 0 }}
                >
                  What&apos;s new this week
                </h2>
                <span className="hs-badge hs-badge-engineering">
                  Edition #{extras.latestBriefing.edition_number}
                </span>
                <span style={{ fontSize: "0.78rem", color: "var(--bt-muted)" }}>
                  {new Date(extras.latestBriefing.week_start).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  to{" "}
                  {new Date(extras.latestBriefing.week_end).toLocaleDateString("en-GB", {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </span>
              </div>
              <p style={{ margin: "3px 0 0", fontSize: "0.85rem", color: "var(--bt-muted)" }}>
                {extras.latestBriefing.summary}
              </p>
            </div>
            <Link
              href={`/briefings/${extras.latestBriefing.slug}`}
              className="bt-btn-secondary"
            >
              Read full briefing →
            </Link>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: "1px",
              background: "var(--bt-border)",
            }}
          >
            {extras.latestBriefing.items.slice(0, 4).map((item) => (
              <div
                key={item.id}
                style={{
                  background: "#ffffff",
                  padding: "14px 16px",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "8px",
                }}
              >
                <div>
                  <div style={{ fontSize: "0.72rem", color: "var(--bt-muted)", marginBottom: "4px" }}>
                    {new Date(item.source_published_at).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "short",
                    })}{" "}
                    · {item.source_name}
                  </div>
                  <div style={{ fontWeight: 700, fontSize: "0.9rem", color: "var(--bt-ink)", lineHeight: 1.35, marginBottom: "5px" }}>
                    {item.headline}
                  </div>
                  <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--bt-muted)", lineHeight: 1.48 }}>
                    {item.why_it_matters}
                  </p>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "8px", fontSize: "0.78rem", paddingTop: "6px" }}>
                  {item.practice_slug ? (
                    <Link
                      href={`/practices/${item.practice_slug}`}
                      style={{ color: "var(--bt-accent)", fontWeight: 700, textDecoration: "none" }}
                    >
                      {item.practice_name} →
                    </Link>
                  ) : (
                    <span />
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Immediate interactive discovery grid (discipline filter + search + sort) */}
      <HomeDiscovery practices={primaryPractices} metaById={extras.metaById} />

      {/* Curated editorial collections (linking to dedicated collection pages) */}
      {extras.collections.length > 0 && (
        <section className="bt-section">
          <div className="bt-section-head">
            <div>
              <h2 className="bt-section-title">Curated collections</h2>
              <p className="bt-section-sub">
                Editorial groupings exploring broader shifts across product, design and engineering.
              </p>
            </div>
            <Link href="/collections" className="bt-btn-secondary">
              All collections →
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
                href={`/collections/${c.slug}`}
                className="bt-card"
                style={{ padding: "16px 18px" }}
              >
                <div>
                  <span className="hs-badge hs-badge-stage" style={{ marginBottom: "6px" }}>
                    {c.practiceCount} practices
                  </span>
                  <h3 className="bt-card-title" style={{ marginTop: "4px" }}>
                    {c.title}
                  </h3>
                  <p className="bt-card-desc">{c.subtitle}</p>
                </div>
                <span className="bt-card-cta">Read collection →</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
