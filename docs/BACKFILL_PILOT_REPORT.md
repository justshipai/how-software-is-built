# Builder Trends: Corpus Expansion & 10-Practice Historical Backfill Pilot Report

**Date:** 19 December 2026  
**Methodology Version:** `v2.1-monitored-cohort-chronological`  
**Pilot Batch:** `pilot-10-2026-12-19`

## 1. Architectural Changes Made

1. **Chronological Time Axis Fix (`src/lib/time-series.ts`, `src/pipeline/trends.ts`, `src/components/Sparkline.tsx`, `src/components/MomentumChart.tsx`)**
   - Previously, `trend_snapshots` only stored months with `raw_observation_count > 0`, causing multi-month gaps (for example, October 2025 to July 2026) to be plotted at equal horizontal spacing on a categorical axis.
   - `recalculateAllTrends()` now writes continuous calendar months from the earliest active month in the trailing 18-month window through the current month (with `0` for quiet months), and both `Sparkline` and `MomentumChart` render strictly sorted, continuous chronological monthly axes with compact UK month labels (`Oct 25`, `Dec 26`).
   - Credibility gating (`>= 4` deduplicated observations, `>= 2` sources, `>= 3` **active** non-zero monthly buckets) is enforced strictly so zero-filled months never bypass minimum evidence requirements.

2. **Historical Integrity & Provenance Separation (`migrations/004_corpus_expansion.sql`)**
   - Added `collection_mode` (`monitored` | `targeted_backfill` | `community`) to `documents` and `observations`, plus `backfill_practice_id` on `documents`.
   - `recalculateAllTrends()` now filters strictly on `collection_mode = 'monitored'` so targeted historical backfill enriches practice pages, examples, and earliest-seen dates without inflating momentum scores or manufacturing organic growth.
   - Added `backfill_runs` telemetry table, `discovered_sources` registry, and source-level yield columns (`documents_retrieved`, `relevant_documents`, `validated_observations`, `evidence_yield_rate`, `earliest_published_at`, `latest_published_at`).

3. **Low-Cost Relevance Screening, Zero-Cost HTML Extraction & Continuous Source Discovery**
   - `src/pipeline/screener.ts`: Deterministic pre-filter (`$0`) followed by a compact `gpt-4o-mini` relevance gate (~`$0.0001`/document) that rejected **54%** of candidate documents before full extraction.
   - `src/pipeline/html-extract.ts`: Lightweight article/metadata/feed-link/outbound-link extractor for original source pages at `$0` marginal scraping cost.
   - `src/pipeline/backfill.ts`: Pluggable multi-provider historical backfill engine (`Jan 2023+`) with URL + content-hash caching, deterministic evidence validation (`validateAndCleanEvidence`), and implementation-level deduplication.
   - `src/pipeline/source-discovery.ts`: Automated discovery of candidate domains from outbound links and backfilled articles, probing for RSS/Atom feeds and scoring relevance, originality, evidence quality, and historical coverage.

---

## 2. Search & Extraction Service Comparison

Pricing verified against December 2026 published rates:

| Service | Pricing (Dec 2026) | Free Tier | Strengths for Builder Trends | Limitations | Recommendation |
|---|---|---|---|---|---|
| **Exa Search API** | `$4 / 1,000` Lite, `$7 / 1,000` Auto (+`$1 / 1,000` full text) | `$10` credits/mo | Neural/semantic search, native `startPublishedDate` / `endPublishedDate` (ideal for Jan 2023+ backfill), surfaces independent PM & design blogs/Substacks invisible to HN | Paid beyond free credits | **Primary recommendation for full 70-practice backfill** (especially Product & Design) |
| **Brave Search API** | `$5 / 1,000` requests (50 QPS) | `$5` credit/mo (card required) | Independent web index, freshness filters, low cost | Returns snippets only (requires HTML fetch); weaker semantic matching than Exa | Good low-cost secondary web index |
| **Tavily** | `$8 / 1,000` basic credits (`$0.008`/credit) | 1,000 credits/mo (no card) | LLM-ready snippets, zero-card free tier | Higher per-query cost than Exa Lite & Brave; weaker date-range filtering | Useful only for free-tier prototyping |
| **Firecrawl** | 1 credit/scrape, 2 credits/10 search results; `$16–$599/mo` | 1,000 credits/mo | JS-rendered pages, anti-bot resilience, clean Markdown | Overkill for RSS/Atom/Substack/WordPress/Ghost/HN where direct HTML extraction costs `$0` | **Use selectively only** for JS-only sites (e.g. Linear, Notion, Cursor) |
| **Free Public APIs + RSS/Podcasts** | `$0` | Unlimited / rate-limited | HN Algolia (exact 2023+ timestamps), GitHub Search, DEV.to, RSS/Atom, Podcast RSS (Lenny's, Design Better, Practical AI, Changelog) | HN skews engineering; Reddit RSS returns HTTP 429 without OAuth | **Core ongoing monitored cohort (`$0` marginal cost)** |

---

## 3. Source Expansion & Access Limitations

- **Probed:** 49 new candidate sources across Product, Design, Engineering, AI-native companies, Podcasts, and Reddit.
- **Activated & Ingested:** **38 new active sources** (0 ingestion errors, **745 new 2023–2026 documents** ingested), bringing the total active monitored registry from 25 to **63 active sources** (`1,570` monitored documents + `30` targeted backfill documents = `1,600` total documents).
- **Notable multi-year archives added:** Lenny's Podcast (375 episodes since 2022), Design Better Podcast (257 episodes since 2017), PostHog Blog (258 posts since 2019), Shopify Engineering (447 posts since 2010), OpenAI News/Engineering (1,481 posts since 2015), Eugene Yan (216 posts since 2015), Ahmad Shadeed (170 posts since 2015), Josh W. Comeau (91 posts since 2016), Practical AI (387 episodes), The Changelog (1,025 episodes), plus John Cutler, Pawel Huryn, Ethan Mollick, Peter Yang, Tal Raviv, Hamel Husain, Chip Huyen, Latent Space, Cloudflare, Netflix, Airbnb, Sentry, Dropbox, Sourcegraph, Mitchell Hashimoto, Thorsten Ball, and Armin Ronacher.
- **Blocked / Unavailable (11 sources, kept disabled):**
  - Reddit RSS (`r/ProductManagement`, `r/UXDesign`, `r/ExperiencedDevs`): `HTTP 429` / `404` without authorised Reddit OAuth credentials.
  - Linear, Notion, Cursor, Reforge, First Round Review, Amplitude, Dive Club, Emil Kowalski: no standard RSS/Atom feed at probed endpoints (require XML sitemap or selective JS/HTML archive ingestion).

---

## 4. 10-Practice Historical Backfill Pilot Results

| Practice | Disciplines | Discovered | New External | Cached | Relevant | Validated Obs | Earliest Date | LLM Cost |
|---|---|---:|---:|---:|---:|---:|---|---:|
| Synthesise customer research findings | Product, Design | 7 | 0 | 7 | 4 | 4 | 2025-10-04 | `$0.0019` |
| Use eval rubrics in PRDs | Product, Engineering | 6 | 0 | 6 | 0 | 0 | — | `$0.0006` |
| Automate competitive research | Product, Design | 8 | 2 | 6 | 4 | 4 | 2026-05-18 | `$0.0017` |
| Prototype with production components | Product, Design, Eng | 10 | 4 | 6 | 5 | 5 | 2023-03-06 | `$0.0025` |
| Extract design tokens | Design, Engineering | 11 | 3 | 8 | 7 | 4 | 2025-04-07 | `$0.0029` |
| Audit designs and apps for accessibility | Design, Engineering | 6 | 0 | 6 | 2 | 2 | 2026-01-23 | `$0.0014` |
| Run coding agents in parallel | Engineering | 15 | 5 | 10 | 10 | 9 | 2025-07-11 | `$0.0039` |
| Review pull requests with AI | Engineering | 21 | 8 | 7 | 8 | 5 | 2024-09-04 | `$0.0033` |
| Generate eval datasets from traces | Engineering, Product | 13 | 6 | 7 | 4 | 4 | 2024-03-20 | `$0.0025` |
| Use deterministic simulation testing | Engineering (non-AI) | 7 | 1 | 6 | 4 | 3 | 2024-08-15 | `$0.0015` |
| **Total (10 practices)** | **All 3 disciplines** | **104** | **29** | **69** | **48** | **40** | **2023-03-06** | **`$0.0222`** |

### Key Pilot Findings & Honest Quality Audit

- **Unit economics:** `$0.0222` total LLM cost across 10 practices = **`$0.00056` per validated observation** (`46%` screening pass rate; `83%` of screened-relevant docs yielded validated observations).
- **Continuous source discovery:** Scanned **615 external domains** from existing and backfilled documents, probed the top 25 candidates, automatically **approved 6** RSS/Atom feeds (`ycombinator.com`, `reactjs.org`, `electronjs.org`, `nimbalyst.com`, `docs.nimbalyst.com`, `python.org`) and queued 10 pending (`parlance-labs.com`, `maven.com`, etc.). Note: asset/chat hosts like `camo.githubusercontent.com` and `discord.gg` should be added to the domain denylist before auto-promotion.
- **Two important quality gaps surfaced by the pilot:**
  1. **Product/Design recall gap with HN-only external search:** `Use eval rubrics in PRDs` yielded 0 hits on HN Algolia because PM/Design practitioners publish primarily on Substack, personal blogs, LinkedIn, and podcast transcripts rather than Hacker News. Adding **Exa (`EXA_API_KEY`)** directly solves this.
  2. **Local archive `OR`-query drift:** Two n8n templates matched `Extract design tokens` loosely via broad full-text `OR` search. Tightening local search to phrase/AND matching and enforcing a stricter `matchesPractice` verification pass before attaching observations will eliminate false positives before scaling.

---

## 5. Estimated Scaling Costs (Before Committing to Full Backfill)

Directional targets: **150–250 monitored sources**, **25,000 historical documents**, **2,000 validated observations**.

| Component | Projected Volume | Unit Cost | Estimated Cost |
|---|---:|---|---:|
| **Exa Auto Search + Full Text** (70 practices × 6 queries + 300 discovery queries) | ~750 searches + ~6,000 pages | `$7/1k` searches + `$1/1k` pages | **~$11.25** (covered largely by `$10` free credit) |
| **Low-cost relevance screening** (`gpt-4o-mini`) | 25,000 documents | `~$0.00012 / doc` | **~$3.00** |
| **Targeted extraction & validation** (`gpt-4o-mini`) | ~4,500 relevant docs → ~2,000 validated obs | `~$0.0005 / doc` | **~$2.25** |
| **Embeddings (`text-embedding-3-small`)** | 2,000 observations + 100 practices | `$0.02 / 1M` tokens | **~$0.10** |
| **Profile re-synthesis** (`gpt-4o`, only practices with >= 3 new obs) | ~70 practices | `~$0.015 / practice` | **~$1.05** |
| **Selective Firecrawl** (optional, JS-only sources like Linear/Notion/Cursor) | ~500 pages | Free tier (1,000 credits/mo) | **`$0.00`** |
| **Total estimated cost to scale to ~2,000 validated observations** | | | **~$17.65 total** (or **~$7.65** net of Exa free credit) |
