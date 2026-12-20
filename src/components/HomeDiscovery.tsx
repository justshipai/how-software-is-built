"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Discipline } from "@/lib/types";
import type { SnapshotPractice } from "@/lib/snapshot";
import {
  getMomentumKey,
  hasCredibleChartForCard,
  PracticeCard,
  type PracticeCardMeta,
} from "./PracticeCard";

type DisciplineFilter = "all" | Discipline;
type MomentumFilter = "all" | "gaining_traction" | "early_signal" | "sustained_interest";
type SortOption = "recommended" | "recent" | "alpha";

const DISCIPLINES: Array<{ key: DisciplineFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "product", label: "Product" },
  { key: "design", label: "Design" },
  { key: "engineering", label: "Engineering" },
];

const MOMENTUM_FILTERS: Array<{
  key: MomentumFilter;
  label: string;
  icon?: "trending" | "sparkle";
}> = [
  { key: "all", label: "All practices" },
  { key: "gaining_traction", label: "Gaining traction", icon: "trending" },
  { key: "early_signal", label: "Early signals", icon: "sparkle" },
  { key: "sustained_interest", label: "Sustained interest" },
];

const SORT_OPTIONS: Array<{ key: SortOption; label: string }> = [
  { key: "recommended", label: "Recommended" },
  { key: "recent", label: "Recently added" },
  { key: "alpha", label: "A–Z" },
];

const ADOPTION_BONUS: Record<string, number> = {
  adopted_by_team: 1.2,
  organisational_adoption: 1.2,
  regularly_used: 1.0,
  repeated_use: 1.0,
  implemented: 0.8,
  implementation: 0.8,
  experimented_with: 0.45,
  experimentation: 0.45,
  demonstrated: 0.15,
  attention: 0.15,
};

/**
 * Keep early_signal strictly separate from insufficient_data so filter pills,
 * card badges and backend classifications always agree.
 */
function getDisplayedMomentumKey(
  practice: SnapshotPractice
): "gaining_traction" | "early_signal" | "sustained_interest" | "insufficient_data" {
  const key = getMomentumKey(practice);
  if (key === "gaining_traction") return "gaining_traction";
  if (key === "sustained_interest") return "sustained_interest";
  if (key === "early_signal") return "early_signal";
  return "insufficient_data";
}

/**
 * Recommended ranking prioritises editorial relevance, emerging/evolving
 * nature, credible momentum and verified evidence quality rather than raw
 * observation volume.
 */
function getRecommendedScore(practice: SnapshotPractice, meta?: PracticeCardMeta): number {
  let score = 0;

  // 1. Practice nature (emerging and evolving ways of working first)
  if (practice.practiceNature === "emerging") score += 3.0;
  else if (practice.practiceNature === "evolving") score += 2.5;

  // 2. Editorial depth (substantive insight / explicit workflow shift)
  if (practice.workflowShift?.traditional && practice.workflowShift?.emerging) {
    score += 2.0;
  }
  if (
    (practice.whatWereLearning && practice.whatWereLearning.trim().length > 40) ||
    (practice.insightClaims && practice.insightClaims.length > 0)
  ) {
    score += 1.5;
  }

  // 3. Credible momentum tier & honest chart availability
  const rawMomentum = getMomentumKey(practice);
  if (rawMomentum === "gaining_traction") score += 4.0;
  else if (rawMomentum === "sustained_interest") score += 2.8;
  else if (rawMomentum === "early_signal") score += 1.5;
  else score += 0.4;

  if (hasCredibleChartForCard(practice, meta)) {
    score += 1.2;
  }

  // 4. Evidence quality (capped so sheer count never dominates editorial relevance)
  const verifiedImpl = practice.verifiedImplementationCount ?? 0;
  const publishers =
    practice.independentPublisherCount ?? practice.independentSourceCount ?? 0;
  const orgs = practice.independentOrgCount ?? 0;

  score += Math.min(verifiedImpl, 6) * 0.45;
  score += Math.min(publishers, 6) * 0.35;
  score += Math.min(orgs, 4) * 0.25;
  score += ADOPTION_BONUS[practice.highestAdoptionStage] ?? 0.1;

  return score;
}

function getResultSummary(
  visibleCount: number,
  totalCount: number,
  discipline: DisciplineFilter,
  momentum: MomentumFilter,
  hasSearch: boolean
): string {
  const parts: string[] = [];
  if (discipline !== "all") {
    parts.push(discipline);
  }
  if (momentum === "gaining_traction") parts.push("gaining traction");
  else if (momentum === "early_signal") parts.push("early signal");
  else if (momentum === "sustained_interest") parts.push("sustained interest");

  const noun = totalCount === 1 ? "practice" : "practices";
  const qualifier = parts.length > 0 ? `${parts.join(" ")} ` : "";

  if (hasSearch) {
    return `${totalCount} matching ${qualifier}${noun}`;
  }
  if (visibleCount < totalCount) {
    return `Showing ${visibleCount} of ${totalCount} ${qualifier}${noun}`;
  }
  return `${totalCount} ${qualifier}${noun}`;
}

function SearchIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function TrendIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="m22 7-8.5 8.5-5-5L2 17" />
      <path d="M16 7h6v6" />
    </svg>
  );
}

function SparkleIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3l1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
    </svg>
  );
}

function ChevronDownIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{
        transform: open ? "rotate(180deg)" : "rotate(0deg)",
        transition: "transform 0.16s ease",
      }}
    >
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

interface HomeDiscoveryProps {
  practices: SnapshotPractice[];
  metaById: Record<string, PracticeCardMeta>;
}

export function HomeDiscovery({ practices, metaById }: HomeDiscoveryProps) {
  const [discipline, setDiscipline] = useState<DisciplineFilter>("all");
  const [momentum, setMomentum] = useState<MomentumFilter>("all");
  const [sort, setSort] = useState<SortOption>("recommended");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [shortcutLabel, setShortcutLabel] = useState("⌘ K");

  const searchInputRef = useRef<HTMLInputElement>(null);
  const sortRef = useRef<HTMLDivElement>(null);
  const tabListRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [indicatorStyle, setIndicatorStyle] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0,
  });

  // Detect platform shortcut hint on client only (avoids hydration mismatch)
  useEffect(() => {
    const isMac =
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
    setShortcutLabel(isMac ? "⌘ K" : "Ctrl K");
  }, []);

  // Cmd/Ctrl+K activates expandable search
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen(true);
        requestAnimationFrame(() => {
          searchInputRef.current?.focus();
        });
      }
      if (e.key === "Escape") {
        if (sortOpen) {
          setSortOpen(false);
        } else if (searchOpen && !search.trim()) {
          setSearchOpen(false);
        }
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [sortOpen, searchOpen, search]);

  // Close sort menu on outside click
  useEffect(() => {
    if (!sortOpen) return;
    function handleClick(e: MouseEvent) {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) {
        setSortOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [sortOpen]);

  // Keep active underline aligned with active discipline tab
  useEffect(() => {
    function updateIndicator() {
      const container = tabListRef.current;
      const activeEl = tabRefs.current[discipline];
      if (!container || !activeEl) return;
      setIndicatorStyle({
        left: activeEl.offsetLeft,
        width: activeEl.offsetWidth,
      });
    }
    updateIndicator();
    window.addEventListener("resize", updateIndicator);
    return () => window.removeEventListener("resize", updateIndicator);
  }, [discipline]);

  // Focus input when opening search
  useEffect(() => {
    if (searchOpen) {
      requestAnimationFrame(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [searchOpen]);

  const availableMomentumFilters = useMemo(() => {
    const counts: Record<string, number> = {
      gaining_traction: 0,
      early_signal: 0,
      sustained_interest: 0,
    };
    for (const p of practices) {
      const key = getDisplayedMomentumKey(p);
      if (key in counts) counts[key]++;
    }
    return MOMENTUM_FILTERS.filter((m) => m.key === "all" || counts[m.key] > 0);
  }, [practices]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = practices;

    if (discipline !== "all") {
      list = list.filter((p) => p.disciplines.includes(discipline));
    }

    if (momentum !== "all") {
      list = list.filter((p) => getDisplayedMomentumKey(p) === momentum);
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
        return (
          (b.firstObservedAt ?? b.createdAt).localeCompare(
            a.firstObservedAt ?? a.createdAt
          ) || a.name.localeCompare(b.name)
        );
      }
      if (sort === "alpha") {
        return a.name.localeCompare(b.name, "en-GB");
      }
      // Recommended: editorial relevance, nature, credible momentum and evidence quality
      const scoreDiff =
        getRecommendedScore(b, metaById[b.id]) -
        getRecommendedScore(a, metaById[a.id]);
      if (Math.abs(scoreDiff) > 0.001) return scoreDiff;

      const pubDiff =
        (b.independentPublisherCount ?? b.independentSourceCount ?? 0) -
        (a.independentPublisherCount ?? a.independentSourceCount ?? 0);
      if (pubDiff !== 0) return pubDiff;

      return a.name.localeCompare(b.name, "en-GB");
    });
  }, [practices, metaById, discipline, momentum, sort, search]);

  const visible = showAll || search.trim() ? filtered : filtered.slice(0, 9);
  const currentSortLabel =
    SORT_OPTIONS.find((o) => o.key === sort)?.label ?? "Recommended";
  const resultSummary = getResultSummary(
    visible.length,
    filtered.length,
    discipline,
    momentum,
    Boolean(search.trim())
  );

  const directoryHref = useMemo(() => {
    const params = new URLSearchParams();
    if (discipline !== "all") params.set("discipline", discipline);
    if (search.trim()) params.set("q", search.trim());
    const qs = params.toString();
    return qs ? `/explore?${qs}` : "/explore";
  }, [discipline, search]);

  const transitionKey = `${discipline}-${momentum}-${sort}`;

  return (
    <section className="bt-discovery" aria-label="Explore practices">
      {/* Row 1: Heading + compact expandable search */}
      <div className="bt-discovery-top">
        <h2 className="bt-discovery-heading">Explore practices</h2>

        <div className={`bt-inline-search ${searchOpen || search ? "is-open" : ""}`}>
          {searchOpen || search ? (
            <div className="bt-inline-search-box">
              <SearchIcon />
              <input
                ref={searchInputRef}
                type="search"
                className="bt-inline-search-input"
                placeholder="Search practices or tools..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onBlur={() => {
                  if (!search.trim()) setSearchOpen(false);
                }}
                aria-label="Search practices"
              />
              {search ? (
                <button
                  type="button"
                  className="bt-inline-search-clear"
                  aria-label="Clear search"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSearch("");
                    searchInputRef.current?.focus();
                  }}
                >
                  ×
                </button>
              ) : (
                <kbd className="bt-kbd">{shortcutLabel}</kbd>
              )}
            </div>
          ) : (
            <button
              type="button"
              className="bt-search-trigger"
              onClick={() => setSearchOpen(true)}
              aria-label={`Search practices (${shortcutLabel})`}
            >
              <SearchIcon />
              <span>Search</span>
              <kbd className="bt-kbd">{shortcutLabel}</kbd>
            </button>
          )}
        </div>
      </div>

      {/* Row 2: Clean discipline text tabs with animated active underline */}
      <div className="bt-tabs-bar">
        <div
          ref={tabListRef}
          className="bt-tabs-list"
          role="tablist"
          aria-label="Filter by discipline"
        >
          {DISCIPLINES.map((d) => (
            <button
              key={d.key}
              ref={(el) => {
                tabRefs.current[d.key] = el;
              }}
              type="button"
              role="tab"
              aria-selected={discipline === d.key}
              className={`bt-disc-tab ${discipline === d.key ? "is-active" : ""}`}
              onClick={() => {
                setDiscipline(d.key);
                setShowAll(false);
              }}
            >
              {d.label}
            </button>
          ))}
          <span
            className="bt-tab-indicator"
            aria-hidden="true"
            style={{
              transform: `translateX(${indicatorStyle.left}px)`,
              width: `${indicatorStyle.width}px`,
              opacity: indicatorStyle.width > 0 ? 1 : 0,
            }}
          />
        </div>
      </div>

      {/* Row 3: Borderless momentum filter pills (options with 0 qualifying practices are hidden) */}
      <div
        className="bt-momentum-pills"
        role="group"
        aria-label="Filter by momentum"
      >
        {availableMomentumFilters.map((m) => (
          <button
            key={m.key}
            type="button"
            aria-pressed={momentum === m.key}
            className={`bt-filter-pill ${momentum === m.key ? "is-active" : ""}`}
            onClick={() => {
              setMomentum(m.key);
              setShowAll(false);
            }}
          >
            {m.icon === "trending" && <TrendIcon />}
            {m.icon === "sparkle" && <SparkleIcon />}
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      {/* Row 4: Consolidated result count + discreet text link + text sort menu */}
      <div className="bt-meta-row">
        <div className="bt-result-line">
          <span>{resultSummary}</span>
          <span className="bt-meta-dot" aria-hidden="true">·</span>
          <Link href={directoryHref} className="bt-text-link">
            Full directory →
          </Link>
        </div>

        <div className="bt-sort-wrap" ref={sortRef}>
          <button
            type="button"
            className="bt-sort-trigger"
            aria-haspopup="listbox"
            aria-expanded={sortOpen}
            onClick={() => setSortOpen((v) => !v)}
          >
            <span>{currentSortLabel}</span>
            <ChevronDownIcon open={sortOpen} />
          </button>

          {sortOpen && (
            <div
              className="bt-sort-menu"
              role="listbox"
              aria-label="Sort practices"
            >
              {SORT_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  role="option"
                  aria-selected={sort === opt.key}
                  className={`bt-sort-option ${sort === opt.key ? "is-selected" : ""}`}
                  onClick={() => {
                    setSort(opt.key);
                    setSortOpen(false);
                  }}
                >
                  <span>{opt.label}</span>
                  {sort === opt.key && <CheckIcon />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Results grid or helpful empty state */}
      {visible.length === 0 ? (
        <div key={`${transitionKey}-empty`} className="bt-empty-state bt-results-fade">
          {search.trim() ? (
            <>
              <p className="bt-empty-title">
                No practices match &ldquo;{search.trim()}&rdquo;
              </p>
              <p className="bt-empty-desc">
                Try a different keyword or clear your active filters to see more practices.
              </p>
              <div className="bt-empty-actions">
                <button
                  type="button"
                  className="bt-text-action"
                  onClick={() => {
                    setSearch("");
                    setSearchOpen(false);
                  }}
                >
                  Clear search
                </button>
                {(discipline !== "all" || momentum !== "all") && (
                  <button
                    type="button"
                    className="bt-text-action"
                    onClick={() => {
                      setDiscipline("all");
                      setMomentum("all");
                      setSearch("");
                      setSearchOpen(false);
                    }}
                  >
                    Reset all filters
                  </button>
                )}
              </div>
            </>
          ) : momentum === "gaining_traction" ? (
            <>
              <p className="bt-empty-title">
                No{discipline !== "all" ? ` ${discipline}` : ""} practices currently gaining traction
              </p>
              <p className="bt-empty-desc">
                Gaining traction requires verified practitioner usage growing across independent
                publishers over comparable monitored months. We never relax this threshold or
                mix in other classifications.
              </p>
              <div className="bt-empty-actions">
                <button
                  type="button"
                  className="bt-text-action"
                  onClick={() => setMomentum("sustained_interest")}
                >
                  View sustained interest
                </button>
                <button
                  type="button"
                  className="bt-text-action"
                  onClick={() => setMomentum("all")}
                >
                  Show all practices
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="bt-empty-title">No practices match these filters</p>
              <p className="bt-empty-desc">
                Try selecting a different momentum classification or switching back to all
                disciplines.
              </p>
              <div className="bt-empty-actions">
                <button
                  type="button"
                  className="bt-text-action"
                  onClick={() => {
                    setDiscipline("all");
                    setMomentum("all");
                  }}
                >
                  Show all practices
                </button>
              </div>
            </>
          )}
        </div>
      ) : (
        <>
          <div key={transitionKey} className="bt-card-grid bt-results-fade">
            {visible.map((p) => (
              <PracticeCard key={p.id} practice={p} meta={metaById[p.id]} />
            ))}
          </div>

          {!showAll && !search.trim() && filtered.length > 9 && (
            <div style={{ marginTop: "22px", textAlign: "center" }}>
              <button
                type="button"
                className="bt-show-more"
                onClick={() => setShowAll(true)}
              >
                Show all {filtered.length} practices
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
