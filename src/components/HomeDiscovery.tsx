"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { Discipline, Practice } from "@/lib/types";
import {
  getMomentumKey,
  hasCredibleChartForCard,
  PracticeCard,
  type PracticeCardMeta,
} from "./PracticeCard";

const MOMENTUM_TIER: Record<string, number> = {
  gaining_traction: 3,
  sustained_interest: 2,
  early_signal: 1,
  insufficient_data: 0,
};

interface HomeDiscoveryProps {
  practices: Practice[];
  metaById: Record<string, PracticeCardMeta>;
}

const DISCIPLINES: Array<{ key: "all" | Discipline; label: string }> = [
  { key: "all", label: "All" },
  { key: "product", label: "Product" },
  { key: "design", label: "Design" },
  { key: "engineering", label: "Engineering" },
];

export function HomeDiscovery({ practices, metaById }: HomeDiscoveryProps) {
  const [discipline, setDiscipline] = useState<"all" | Discipline>("all");
  const [sort, setSort] = useState<"traction" | "recent" | "examples">("traction");
  const [search, setSearch] = useState("");
  const [showAll, setShowAll] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = practices;

    if (discipline !== "all") {
      list = list.filter((p) => p.disciplines.includes(discipline));
    }

    if (q) {
      const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
      list = list.filter((p) => {
        const tools = (metaById[p.id]?.tools ?? []).join(" ");
        const hay = `${p.name} ${p.shortDescription} ${tools}`.toLowerCase();
        return hay.includes(q) || tokens.every((t) => hay.includes(t));
      });
    }

    return [...list].sort((a, b) => {
      if (sort === "recent") {
        return (b.firstObservedAt ?? b.createdAt).localeCompare(
          a.firstObservedAt ?? a.createdAt
        );
      }
      if (sort === "examples") {
        return (
          b.observationCount - a.observationCount ||
          b.independentSourceCount - a.independentSourceCount
        );
      }
      // traction: rank strictly by momentum tier, real monitored chart, and momentum score
      const tierDiff =
        (MOMENTUM_TIER[getMomentumKey(b)] ?? 0) -
        (MOMENTUM_TIER[getMomentumKey(a)] ?? 0);
      if (tierDiff !== 0) return tierDiff;

      const chartDiff =
        Number(hasCredibleChartForCard(b, metaById[b.id])) -
        Number(hasCredibleChartForCard(a, metaById[a.id]));
      if (chartDiff !== 0) return chartDiff;

      const scoreDiff = (b.momentumScore ?? -1) - (a.momentumScore ?? -1);
      if (scoreDiff !== 0) return scoreDiff;

      return (
        b.independentSourceCount - a.independentSourceCount ||
        b.observationCount - a.observationCount
      );
    });
  }, [practices, metaById, discipline, sort, search]);

  const visible = showAll || search.trim() ? filtered : filtered.slice(0, 9);

  return (
    <div>
      {/* Immediate interactive search & discipline control strip */}
      <div className="bt-controls-panel" role="region" aria-label="Filter practices">
        <div className="bt-pill-group" role="tablist" aria-label="Filter by discipline">
          {DISCIPLINES.map((d) => (
            <button
              key={d.key}
              type="button"
              role="tab"
              aria-selected={discipline === d.key}
              className={`bt-pill ${discipline === d.key ? "is-active" : ""}`}
              onClick={() => {
                setDiscipline(d.key);
                setShowAll(false);
              }}
            >
              {d.label}
            </button>
          ))}
        </div>

        <div className="bt-search-wrap">
          <input
            type="search"
            className="bt-search-input"
            placeholder="Search practices, workflows or tools (e.g. Figma, worktrees, feedback)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search practices"
          />
        </div>

        <select
          className="bt-select"
          value={sort}
          onChange={(e) => setSort(e.target.value as "traction" | "recent" | "examples")}
          aria-label="Sort practices"
        >
          <option value="traction">Gaining traction</option>
          <option value="recent">Recently spotted</option>
          <option value="examples">Most examples</option>
        </select>
      </div>

      {/* Results header */}
      <div className="bt-section-head" style={{ marginBottom: "12px" }}>
        <div>
          <h2 className="bt-section-title">
            {search.trim()
              ? `Matching "${search.trim()}"`
              : discipline === "all"
                ? sort === "recent"
                  ? "Recently spotted"
                  : "What's gaining traction"
                : `${discipline.charAt(0).toUpperCase() + discipline.slice(1)} practices`}
          </h2>
          <p className="bt-section-sub">
            Showing {visible.length} of {filtered.length}{" "}
            {filtered.length === 1 ? "practice" : "practices"}
          </p>
        </div>
        <Link
          href={
            discipline !== "all"
              ? `/explore?discipline=${discipline}`
              : search.trim()
                ? `/explore?q=${encodeURIComponent(search.trim())}`
                : "/explore"
          }
          className="bt-btn-secondary"
        >
          Full directory →
        </Link>
      </div>

      {visible.length === 0 ? (
        <div className="hs-sheet hs-sheet-pad" style={{ color: "var(--bt-muted)" }}>
          No documented practices match &ldquo;{search}&rdquo;. Try a broader
          activity or tool name, or{" "}
          <Link href="/submit" style={{ color: "var(--bt-accent)", fontWeight: 600 }}>
            share an example
          </Link>
          .
        </div>
      ) : (
        <>
          <div className="bt-card-grid">
            {visible.map((p) => (
              <PracticeCard key={p.id} practice={p} meta={metaById[p.id]} />
            ))}
          </div>

          {!showAll && !search.trim() && filtered.length > 9 && (
            <div style={{ marginTop: "16px", textAlign: "center" }}>
              <button
                type="button"
                className="bt-btn-secondary"
                onClick={() => setShowAll(true)}
              >
                Show all {filtered.length} practices
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
