# Builder Trends: Pipeline Diagnostic Audit & Overhaul Plan

**Date:** 20 December 2026  
**Scope:** Live PostgreSQL corpus (`2,377` documents, `799` observations, `70` published practices, `63` active monitored sources) and pipeline source code (`src/pipeline/*`).

---

## 1. Executive Summary: Where Information Is Being Lost

The audit confirms that Builder Trends is failing to discover major practices **not** primarily because the sources lack signal, but because of **five compounding pipeline bottlenecks** — led overwhelmingly by an **unprocessed extraction backlog (80.2% of documents never extracted)** and **summary-only feed ingestion (19 sources < 500 chars/doc)**.

| Rank | Confirmed Root Cause | Measured Impact | Evidence (Code / DB) |
|---|---|---|---|
| **1 (Critical)** | **Unprocessed extraction backlog** | **1,906 / 2,377 docs (80.2%)** are `extraction_status = 'pending'`. **32 of 35 zero-yield monitored sources** have **100% of their docs never extracted even once** (including *Latent Space*, *John Cutler*, *Thorsten Ball*, *Cloudflare*, *One Useful Thing*, *Tal Raviv*, *Sarah Drasner*, *Chip Huyen*, *Adrian Roselli*, *Armin Ronacher*, *A List Apart*, and all 4 podcasts). | DB: `pending=1,906` (`1,099` monitored + `807` backfill), `extracted=318`, `skipped=151`, `error=2`. |
| **2 (Critical)** | **Summary-only RSS/Atom feeds never fetch full articles** | **19 active monitored sources** average **< 500 chars/doc** (literally titles or 1–2 sentence teasers). **All 3 of the 35 zero-yield sources that WERE extracted** failed strictly because of stub content: `rss-figma-blog` (avg `229` chars → 13 irrelevant, 7 zero obs), `rss-intercom-blog` (avg `204` chars → 18 irrelevant, 2 zero obs), `rss-svpg` (avg `457` chars → 15/15 irrelevant). *Anthropic Engineering* (`208`), *OpenAI* (`197`), *Shopify* (`196`), *Eugene Yan* (`139`), *Stripe* (`326`), *Spotify* (`270`), *Sourcegraph* (`223`), *Josh Comeau* (`361`), *Mitchell Hashimoto* (`52`), and *Ahmad Shadeed* (`48`) all suffer the same bug. | [rss.ts](file:///home/antigravity/how-software-is-built/src/pipeline/sources/rss.ts) never follows article `<link>` URLs to extract full HTML. |
| **3 (High)** | **Podcasts capture show notes, not transcripts** | All 4 podcasts (*Lenny's Podcast*, *Design Better*, *Practical AI*, *The Changelog*; 140 pending docs) store only `<itunes:summary>` / `<description>` promotional notes (`1,339–4,105` chars). | [rss.ts](file:///home/antigravity/how-software-is-built/src/pipeline/sources/rss.ts) ignores `<podcast:transcript>` tags and transcript page links. |
| **4 (High)** | **Hacker News ingestion drops linked articles & comments** | HN stories store only title, URL, points/comment count, and optional `story_text`. External linked articles and practitioner comment threads are never fetched during monitored ingestion. | [hacker-news.ts](file:///home/antigravity/how-software-is-built/src/pipeline/sources/hacker-news.ts). |
| **5 (High)** | **Triple silent truncation on long-form content** | RSS bodies are clipped at **8,000 chars** on ingest; relevance triage sees only **3,500 chars**; extraction sees only **6,500 chars** — discarding the second half of deep engineering essays, newsletters, and interviews. | `rss.ts:63`, `extract.ts:113`, `extract.ts:171`. |
| **6 (Medium)** | **Brittle granularity rules & unlogged rejections** | Exact-match blocklist rejects phrases like `"vibe coding"`, `"prompt engineering"`, `"design systems"`, `"llm evaluation"`; `wordCount < 3` drops concise practices; fixed regex verb list rejects valid verbs (*scaffold*, *orchestrate*, *decompose*, *triage*, *steer*, *checkpoint*, *pair*, *ship*). Rejected candidates hit `continue;` with **zero DB audit trail**. | `granularity.ts:7–83`, `extract.ts:197–200`. |
| **7 (Medium)** | **No independent open-ended discovery loop** | All queries in `seed.ts` and `backfill.ts` target **already-known practices**. There is no recurring exploratory research loop querying broad questions across disciplines to uncover absent practices or new terminology. | `seed.ts`, `backfill.ts`. |
| **8 (Medium)** | **Unresolved review queue** | `238` `suspected_duplicate` and `4` `low_confidence` items sit pending in `review_queue`. | DB: `review_queue`. |

---

## 2. Source-Family Concentration (Verified)

| Source family | Active sources | Docs | Valid obs | % of all obs | % of monitored obs |
|---|---:|---:|---:|---:|---:|
| `targeted_web` (backfill) | 1 (disabled) | 807 | 313 | 39.8% | — |
| `rss` (blogs, newsletters, podcasts) | 60+ active | 1,069 | 214 | 27.2% | 45.1% |
| `hacker_news` | 1 | 118 | 102 | 13.0% | 21.5% |
| `github` | 1 | 134 | 81 | 10.3% | 17.1% |
| `n8n` | 1 | 97 | 44 | 5.6% | 9.3% |
| `devto` | 1 | 152 | 33 | 4.2% | 7.0% |

**Confirmed:** Excluding targeted backfill, **HN + GitHub + n8n + DEV.to = `260 / 474` = `54.9%`** of monitored-cohort observations.

---

## 3. All 35 Zero-Yield Monitored Sources Explained

### Group A — Extracted, failed due to summary-only stubs (3 sources)
| Source | Docs | Avg chars | Irrelevant | Zero obs | Root cause |
|---|---:|---:|---:|---:|---|
| `rss-figma-blog` | 20 | 229 | 13 | 7 | Feed teaser only; full article never fetched |
| `rss-intercom-blog` | 20 | 204 | 18 | 2 | Feed teaser only; full article never fetched |
| `rss-svpg` | 15 | 457 | 15 | 0 | Feed teaser only; full article never fetched |

### Group B — Never extracted (`100% pending`), summary-only stubs `< 500` chars (15 sources)
`rss-openai-blog` (35, avg 197), `rss-josh-comeau` (35, avg 361), `rss-eugene-yan` (35, avg 139), `rss-shopify-engineering` (35, avg 196), `rss-sourcegraph-blog` (30, avg 223), `rss-mitchell-hashimoto` (11, avg 52), `rss-css-tricks` (10, avg 365), `rss-stripe-blog` (10, avg 326), `rss-anthropic-engineering` (10, avg 208), `rss-web-dev` (10, avg 141), `rss-codrops` (10, avg 201), `rss-ux-planet` (10, avg 176), `rss-ahmad-shadeed` (8, avg 48), `rss-spotify-engineering` (5, avg 270), `rss-how-i-ai` (1, avg 61).

### Group C — Never extracted (`100% pending`), podcast show notes only (4 sources)
`podcast-lennys-podcast` (35, avg 4,105), `podcast-design-better` (35, avg 3,423), `podcast-changelog` (35, avg 1,752), `podcast-practical-ai` (35, avg 1,339).

### Group D — Never extracted (`100% pending`), already have full/substantial text (13 sources)
`rss-sarah-drasner` (30, avg 6,130), `rss-john-cutler` (20, avg 7,147), `rss-thorsten-ball` (20, avg 7,897), `rss-cloudflare-blog` (20, avg 7,743), `rss-tal-raviv` (20, avg 5,630), `rss-latent-space` (20, avg 6,274), `rss-one-useful-thing` (20, avg 7,952), `rss-chip-huyen` (10, avg 7,158), `rss-adrian-roselli` (10, avg 6,007), `rss-armin-ronacher` (10, avg 6,599), `rss-a-list-apart` (10, avg 7,705), `rss-ux-booth` (10, avg 884), `rss-untangling-product` (4, avg 5,623).

*(Plus large unextracted backlogs inside active sources: `devto` 111 pending, `github` 80 pending, `n8n` 60 pending, `hacker_news` 48 pending, `posthog` 35 pending, `sentry` 30 pending, `product-compass` 20 pending, `product-coalition` 20 pending, `ai-ux-design` 20 pending, `hamel-husain` 14 pending, `will-larson` 12 pending, `design-systems-surf` 10 pending, `netflix` 10 pending, `airbnb` 10 pending, `dropbox` 10 pending, `replit` 10 pending.)*

---

## 4. Baseline Evaluation Against Supplied Grok Benchmark (43 Items)

**Baseline summary across 43 items:**
- **Covered (15 / 43 = 34.9%)**
- **Partially covered (10 / 43 = 23.3%)**
- **Absent (18 / 43 = 41.9%)**

| Discipline | Grok item | Status | Existing practice / Primary failure stage |
|---|---|---|---|
| **Engineering** | Vibe coding | Absent | **Granularity validation** (explicitly in `OVERLY_BROAD_THEMES`); needs decomposition into concrete techniques |
| Engineering | Agentic multi-file editing | Absent | **Backlog + Truncation** |
| Engineering | Spec-driven development (SDD) | Absent | **Backlog** (*Pragmatic Engineer*, *Martin Fowler*, *Latent Space*, *GitHub* pending) |
| Engineering | Plan-first workflows | Absent | **Backlog + Granularity** |
| Engineering | Background / cloud agents opening PRs | Partial | `Connect task trackers to coding agents` (9), `Build software factories` (10) |
| Engineering | Rules and steering files (`AGENTS.md`, `.cursorrules`) | Covered | `Maintain shared context stores for coding agents` (13) |
| Engineering | MCP-connected agents | Partial | Scattered across `Connect task trackers`, `Embed product UI` |
| Engineering | Multi-agent / parallel orchestration | Covered | `Run coding agents in parallel` (30) |
| Engineering | Test-driven agent loops | Partial | `Generate tests with AI` (14) — lacks explicit red/green agent loop |
| Engineering | AI-assisted code review | Covered | `Review pull requests with AI` (17), `Automate pull request summaries` (4) |
| Engineering | Large-scale refactoring & migrations | Partial | `Incremental Refactoring Using Strangler Pattern` (7), `Automate code cleanup` (7) |
| Engineering | Diagnostic artifacts & temporary UIs | Absent | **Backlog + HN linked articles missing** |
| Engineering | Hooks & automated guardrails | Partial | `Add AI agents to CI pipelines` (9), `Lint and validate agent skill files` (12) |
| Engineering | Context management for long sessions | Absent | **Backlog + Anthropic Engineering stub (`208` chars) + Latent Space pending** |
| Engineering | Pair programming in terminal/CLI | Absent | **Backlog + Extraction scope** |
| **Product** | PRD / user story / AC drafting | Covered | `Generate PRDs from brief requirements` (6) |
| Product | Spec-to-working-prototype in hours | Partial | `Prototype with production components` (14), `Prototype live in meetings` (7) |
| Product | Research synthesis | Covered | `Synthesise customer research findings` (14) |
| Product | Building internal tools themselves | Absent | **Backlog** (*Tal Raviv*, *One Useful Thing*, *Lenny's Podcast* pending) |
| Product | Continuous prototype review | Absent | **Backlog + Open-ended discovery missing** |
| Product | AI as thought partner / stress-testing | Absent | **Backlog + Open-ended discovery missing** |
| Product | Golden evaluation sets | Covered | `Generate eval datasets from traces and context` (14), `Use eval rubrics in PRDs` (5) |
| Product | Living / dynamic specs | Absent | **Open-ended discovery missing** |
| Product | Backlog triage & prioritisation | Covered | `Triage customer feedback` (9), `Map and prioritise product opportunities` (3) |
| Product | Competitor & market monitoring | Covered | `Automate competitive research` (7) |
| Product | Synthetic interviews or rehearsals | Partial | `Run AI-led customer interviews` (4) — lacks synthetic stakeholder rehearsal |
| **Design** | Prompt-to-UI generation | Absent | **Figma stub (`229` chars) + Granularity + Open-ended discovery** |
| Design | Multiple variation exploration | Absent | **Open-ended discovery missing** |
| Design | Design-to-code pipelines | Covered | `Generate production code from Figma designs` (15) |
| Design | Clickable / interactive prototypes from prompts | Partial | `Prototype with production components` (14) |
| Design | Component scaffolds aligned to design systems | Covered | `Audit and maintain design systems with AI` (8), `Extract design tokens` (18) |
| Design | Designers editing production code | Covered | `Non-engineers contributing to production code` (3) |
| Design | "No-Figma" / reduced-handoff flows | Absent | **Figma stub + Open-ended discovery missing** |
| **Cross-func** | AI-native SDLC | Broad shift | Belongs as a **collection / research theme**, not a single atomic practice |
| Cross-func | Smaller T-shaped teams | Absent | **Open-ended discovery + Podcast transcripts missing** |
| Cross-func | Continuous experimentation loops | Partial | `Run demand and assumption tests for product ideas` (7) |
| Cross-func | Verification-first scaling | Absent | **Anthropic/Cloudflare/Stripe unextracted or stubbed** |
| Cross-func | End-to-end agent flows | Absent | **Open-ended discovery missing** |
| Cross-func | Shared context workspaces | Covered | `Maintain shared context stores for coding agents` (13) |
| Cross-func | Agent / software factories | Covered | `Build software factories` (10) |
| Cross-func | PM/designer production-adjacent code | Covered | `Non-engineers contributing to production code` (3) |
| Cross-func | Automated release notes & updates | Partial | `Create product videos from changelogs` (9) — misses written release notes |
| Cross-func | Security & performance agent passes | Covered | `Automate security scanning` (6) |
| Cross-func | Voice or multimodal input | Absent | **Open-ended discovery missing** |
| Cross-func | Self-improving agent systems | Absent | **Open-ended discovery missing** |

---

## 5. Historical Cost Ledger (Verified)

Total LLM spend across the entire project to date: **`$1.05`** (`gpt-4o` resolution: `$0.36`, `gpt-4o-mini` extraction: `$0.29`, `gpt-4o-mini` relevance: `$0.23`, `gpt-4o-mini` resolution: `$0.09`, `gpt-4o-mini` synthesis: `$0.07`, `text-embedding-3-small`: `$0.0009`).

---

## 6. Prioritised Implementation Plan (No Frontend Cosmetics)

1. **Schema & Audit Trail (`migrations/005_pipeline_overhaul.sql`)**
   - Add `content_completeness` (`full_article` | `full_transcript` | `discussion_with_article` | `repo_readme` | `summary_only` | `metadata_only` | `blocked`), `retrieval_attempts`, `retrieval_error`, `full_text_fetched_at` on `documents`.
   - Create `rejected_observations` table to persist every candidate rejected by granularity/editorial validation with its exact rejection reason and decomposition suggestion.
   - Create `discovery_leads` table for independent, open-ended discovery research questions and candidate practices (strictly separated from monitored-cohort momentum).
   - Create `coverage_map` taxonomy tagging for Product / Design / Engineering / Cross-functional activities.
2. **Full-Content Retrieval Upgrade**
   - Upgrade [rss.ts](file:///home/antigravity/how-software-is-built/src/pipeline/sources/rss.ts): remove the 8,000-char clip; auto-fetch full article HTML via [html-extract.ts](file:///home/antigravity/how-software-is-built/src/pipeline/html-extract.ts) whenever feed body `< 1,500` chars; extract `<podcast:transcript>` / transcript URLs for podcasts; tag `content_completeness` accurately (never claim `full_article` on a stub).
   - Upgrade [hacker-news.ts](file:///home/antigravity/how-software-is-built/src/pipeline/sources/hacker-news.ts): fetch linked article HTML + top practitioner comments from Algolia items API (`items/:id`).
   - Add retry/completeness backfill CLI (`src/cli/enrich-documents.ts`) to upgrade existing short RSS, HN, and podcast records in PostgreSQL without losing provenance.
3. **Chunked Long-Document Extraction & Semantic Granularity**
   - Replace `3,500` / `6,500` truncation in [extract.ts](file:///home/antigravity/how-software-is-built/src/pipeline/extract.ts) with overlapping semantic chunking (~6,000 chars, 600-char overlap), cross-chunk deduplication, primary-vs-incidental tagging, and escalation to `gpt-4o` for high-value ambiguous long-form pieces.
   - Replace brittle regex verb/word-count blocking in [granularity.ts](file:///home/antigravity/how-software-is-built/src/pipeline/granularity.ts) with structured semantic validation + broad-candidate **decomposition** into concrete practices, logging every rejected candidate into `rejected_observations`.
4. **Independent Open-Ended Discovery Loop (`src/pipeline/open-discovery.ts`)**
   - Driven by broad research questions across Product, Design, Engineering, Cross-functional, and non-AI shifts (using Exa neural search + HN/web), completely independent of the existing 70-practice catalogue.
   - Also reads our internal **coverage map** blind spots to dynamically generate new research questions.
   - Outputs verified leads into `discovery_leads` → full retrieval → extraction → validation → resolution (never auto-publishes unverified claims).
5. **Reprocessing, Held-Out Evaluation & Diagnostics**
   - Drain the `1,099` monitored `pending` backlog (starting with Group D full-text sources, then enriched Group A/B/C), re-evaluate previously skipped stub docs (`figma`, `intercom`, `svpg`, `nngroup`), and run open-ended discovery.
   - Evaluate before/after against **both** the Grok benchmark **and** a freshly researched held-out set of practices *not* in the Grok list.
   - Emit a full per-source diagnostic & coverage-map report (`docs/PIPELINE_OVERHAUL_REPORT.md`).

---

## 7. Estimated Cost Before Committing

| Phase | Volume | Model / API | Estimated Cost |
|---|---|---|---:|
| Full-content retrieval (RSS/HN/Podcast enrichment) | ~450 stub/link docs | Direct HTML + Algolia API | **`$0.00`** |
| Drain monitored backlog (chunked triage + extraction) | ~1,099 pending + ~60 re-eval docs | `gpt-4o-mini` (escalating ~5% to `gpt-4o`) | **~$0.95 – $1.40** |
| Open-ended discovery (10 broad questions + gap probes) | ~40 Exa searches + ~120 docs | Exa Auto + `gpt-4o-mini` | **~$0.40 – $0.75** |
| Resolution + embeddings + selective re-synthesis | ~400–600 new obs | `text-embedding-3-small` + `gpt-4o-mini` | **~$0.30 – $0.55** |
| **Total estimated cost** | | | **~$1.65 – $2.70** |
