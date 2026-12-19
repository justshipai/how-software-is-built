"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PracticeCard } from "./PracticeCard";
import type { Practice } from "@/lib/types";

interface ExploreClientProps {
  initialPractices: Practice[];
  initialTotal: number;
}

const DISCIPLINE_TABS = [
  { key: "all", label: "All disciplines" },
  { key: "product", label: "Product" },
  { key: "design", label: "Design" },
  { key: "engineering", label: "Engineering" },
] as const;

export function ExploreClient({
  initialPractices,
  initialTotal,
}: ExploreClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [discipline, setDiscipline] = useState(searchParams.get("discipline") || "all");
  const [trend, setTrend] = useState(searchParams.get("trend") || "all");
  const [adoption, setAdoption] = useState(searchParams.get("adoption") || "all");
  const [technology, setTechnology] = useState(searchParams.get("technology") || "all");
  const [sort, setSort] = useState(searchParams.get("sort") || "momentum");
  const [queryText, setQueryText] = useState(searchParams.get("q") || "");
  const [view, setView] = useState<"cards" | "table">("cards");

  const [items, setItems] = useState<Array<Practice & { matchReason?: string }>>(initialPractices);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams();
    if (discipline !== "all") params.set("discipline", discipline);
    if (trend !== "all") params.set("trend", trend);
    if (adoption !== "all") params.set("adoption", adoption);
    if (technology !== "all") params.set("technology", technology);
    if (sort !== "momentum") params.set("sort", sort);
    if (queryText.trim()) params.set("q", queryText.trim());

    const qs = params.toString();
    router.replace(qs ? `/explore?${qs}` : "/explore", { scroll: false });

    const controller = new AbortController();
    setLoading(true);

    const endpoint =
      queryText.trim() &&
      discipline === "all" &&
      trend === "all" &&
      adoption === "all" &&
      technology === "all"
        ? `/api/search?q=${encodeURIComponent(queryText.trim())}`
        : `/api/practices?${params.toString()}&includeDrafts=true&limit=100`;

    fetch(endpoint, { signal: controller.signal })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.items)) {
          setItems(data.items);
          setTotal(typeof data.total === "number" ? data.total : data.items.length);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));

    return () => controller.abort();
  }, [discipline, trend, adoption, technology, sort, queryText, router]);

  return (
    <div className="hs-sheet">
      <div className="hs-tabs" role="tablist" aria-label="Filter by discipline">
        {DISCIPLINE_TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={discipline === t.key}
            className={`hs-tab ${discipline === t.key ? "is-active" : ""}`}
            onClick={() => setDiscipline(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="hs-filter-bar">
        <input
          type="search"
          className="hs-search-input"
          style={{ height: "36px", maxWidth: "300px", fontSize: "0.875rem" }}
          placeholder="Search practices, workflows, tools..."
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          aria-label="Search practices"
        />

        <select
          className="hs-select"
          value={trend}
          onChange={(e) => setTrend(e.target.value)}
          aria-label="Filter by trend stage"
        >
          <option value="all">All trend stages</option>
          <option value="accelerating">Accelerating</option>
          <option value="emerging">Emerging</option>
          <option value="early_signal">Early signal</option>
          <option value="established">Established</option>
          <option value="stable">Stable</option>
          <option value="declining">Declining</option>
        </select>

        <select
          className="hs-select"
          value={adoption}
          onChange={(e) => setAdoption(e.target.value)}
          aria-label="Filter by adoption stage"
        >
          <option value="all">All adoption levels</option>
          <option value="organisational_adoption">L5 · Organisational adoption</option>
          <option value="repeated_use">L4 · Repeated use</option>
          <option value="implementation">L3 · Implementation</option>
          <option value="experimentation">L2 · Experimentation</option>
          <option value="attention">L1 · Attention</option>
        </select>

        <select
          className="hs-select"
          value={technology}
          onChange={(e) => setTechnology(e.target.value)}
          aria-label="Filter by technology type"
        >
          <option value="all">All technologies</option>
          <option value="ai_enabled">AI-enabled</option>
          <option value="non_ai">Non-AI</option>
          <option value="hybrid">Hybrid</option>
        </select>

        <select
          className="hs-select"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort practices"
        >
          <option value="momentum">Sort: Momentum</option>
          <option value="evidenced">Sort: Most evidenced</option>
          <option value="newest">Sort: Newly discovered</option>
          <option value="fastest">Sort: Fastest growing</option>
          <option value="alphabetical">Sort: A–Z</option>
        </select>

        <div style={{ marginLeft: "auto", display: "flex", gap: "6px", alignItems: "center" }}>
          <span className="hs-mono" style={{ fontSize: "0.8rem", color: "var(--hs-muted)" }}>
            {loading ? "Updating…" : `${total} practice${total === 1 ? "" : "s"}`}
          </span>
          <button
            type="button"
            className="hs-btn-secondary"
            onClick={() => setView(view === "cards" ? "table" : "cards")}
          >
            {view === "cards" ? "Table view" : "Card view"}
          </button>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="hs-sheet-pad" style={{ color: "var(--hs-muted)" }}>
          No evidence-backed practices match your current filters. We never
          generate fictional practices to satisfy a query.
        </div>
      ) : view === "cards" ? (
        <div className="hs-card-grid" style={{ border: "none" }}>
          {items.map((p) => (
            <PracticeCard key={p.id} practice={p} matchReason={p.matchReason} />
          ))}
        </div>
      ) : (
        <div className="hs-table-wrap" style={{ border: "none" }}>
          <table className="hs-table">
            <thead>
              <tr>
                <th>Practice</th>
                <th>Disciplines</th>
                <th>Trend</th>
                <th>Highest evidence</th>
                <th>Observations</th>
                <th>Sources</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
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
                    {p.trendStage.replace("_", " ")}
                  </td>
                  <td className="hs-mono" style={{ fontSize: "0.8rem" }}>
                    {p.highestAdoptionStage.replace("_", " ")}
                  </td>
                  <td className="hs-mono">{p.observationCount}</td>
                  <td className="hs-mono">{p.independentSourceCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
