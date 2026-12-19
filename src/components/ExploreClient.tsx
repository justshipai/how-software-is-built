"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { EVIDENCE_STAGE_LABEL, PracticeCard } from "./PracticeCard";
import type { Practice } from "@/lib/types";

interface ExploreClientProps {
  initialPractices: Practice[];
  initialTotal: number;
}

const DISCIPLINE_TABS = [
  { key: "all", label: "All" },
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
  const [adoption, setAdoption] = useState(searchParams.get("adoption") || "all");
  const [sort, setSort] = useState(searchParams.get("sort") || "evidenced");
  const [queryText, setQueryText] = useState(searchParams.get("q") || "");
  const [view, setView] = useState<"cards" | "table">("cards");

  const [items, setItems] = useState<Array<Practice & { matchReason?: string }>>(initialPractices);
  const [total, setTotal] = useState(initialTotal);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const urlParams = new URLSearchParams();
    if (discipline !== "all") urlParams.set("discipline", discipline);
    if (adoption !== "all") urlParams.set("adoption", adoption);
    if (sort !== "evidenced") urlParams.set("sort", sort);
    if (queryText.trim()) urlParams.set("q", queryText.trim());

    const qs = urlParams.toString();
    router.replace(qs ? `/explore?${qs}` : "/explore", { scroll: false });

    const apiParams = new URLSearchParams(urlParams);
    apiParams.set("sort", sort);

    const controller = new AbortController();
    setLoading(true);

    const endpoint =
      queryText.trim() && discipline === "all" && adoption === "all"
        ? `/api/search?q=${encodeURIComponent(queryText.trim())}`
        : `/api/practices?${apiParams.toString()}&limit=100`;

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
  }, [discipline, adoption, sort, queryText, router]);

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
          style={{ height: "36px", maxWidth: "320px", fontSize: "0.875rem" }}
          placeholder="Search practices, workflows or tools..."
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          aria-label="Search practices"
        />

        <select
          className="hs-select"
          value={adoption}
          onChange={(e) => setAdoption(e.target.value)}
          aria-label="Filter by usage evidence"
        >
          <option value="all">All usage levels</option>
          <option value="adopted_by_team">Adopted by a team</option>
          <option value="regularly_used">Regularly used</option>
          <option value="implemented">Implemented</option>
          <option value="experimented_with">Experimented with</option>
          <option value="demonstrated">Demonstrated</option>
        </select>

        <select
          className="hs-select"
          value={sort}
          onChange={(e) => setSort(e.target.value)}
          aria-label="Sort practices"
        >
          <option value="evidenced">Most examples</option>
          <option value="newest">Recently spotted</option>
          <option value="alphabetical">A to Z</option>
        </select>

        <div style={{ marginLeft: "auto", display: "flex", gap: "8px", alignItems: "center" }}>
          <span style={{ fontSize: "0.84rem", color: "var(--hs-muted)" }}>
            {loading ? "Updating..." : `${total} ${total === 1 ? "practice" : "practices"}`}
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
          No documented practices match those filters yet.
        </div>
      ) : view === "cards" ? (
        <div style={{ padding: "16px", background: "var(--bt-ground)" }}>
          <div className="bt-card-grid">
            {items.map((p) => (
              <PracticeCard key={p.id} practice={p} matchReason={p.matchReason} />
            ))}
          </div>
        </div>
      ) : (
        <div className="hs-table-wrap" style={{ border: "none" }}>
          <table className="hs-table">
            <thead>
              <tr>
                <th>Practice</th>
                <th>Disciplines</th>
                <th>Strongest evidence</th>
                <th>Examples</th>
                <th>Sources</th>
              </tr>
            </thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td style={{ minWidth: "240px" }}>
                    <Link
                      href={`/practices/${p.slug}`}
                      style={{ fontWeight: 700, color: "var(--bt-ink)", textDecoration: "none" }}
                    >
                      {p.name}
                    </Link>
                    <div style={{ fontSize: "0.82rem", color: "var(--bt-muted)", marginTop: "2px" }}>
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
                  <td style={{ fontSize: "0.85rem" }}>
                    {EVIDENCE_STAGE_LABEL[p.highestAdoptionStage] ?? "Demonstrated"}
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
