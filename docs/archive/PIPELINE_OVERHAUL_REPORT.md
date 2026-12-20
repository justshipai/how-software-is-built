# Builder Trends: Discovery Pipeline Overhaul Report

**Date:** 20 December 2026  
**Database backup:** `data/backups/hsib-pre-overhaul-2026-12-20.sql.gz` (14 MB, gitignored)  
**Overhaul LLM spend:** **`$4.26`** (within the `$10.00` ceiling; lifetime total `$5.31` = `$0.0006/obs`, `$0.0336/practice`).

---

## 1. Before-and-After Pipeline Metrics

| Metric | Before Overhaul | After Overhaul | Change |
|---|---:|---:|---|
| **Total documents** | 2,377 | **2,532** | +155 from open-ended discovery |
| **Pending extraction backlog** | **1,906 (80.2%)** | **0 monitored / 0 backfill** (`1` schema error) | **100% drained** |
| **Zero-yield monitored sources** | **35 / 63 (55.6%)** | **3 / 63 (4.8%)** | **-91%** |
| **Full-content completeness** | 615 stubs (`summary_only`/`metadata_only`) | **2,195 `full_article` + 61 `discussion_with_article` + 27 `repo_readme` (90.2%)** | +464 RSS stubs, +61 HN discussions enriched at `$0` |
| **Total validated observations** | 799 | **8,334** | **10.4x increase** |
| **Published canonical practices** | 70 | **158** | **2.3x increase** |
| **Product / Design / Engineering practices** | 25 / 17 / 57 | **50 / 45 / 132** | **2x Product, 2.6x Design** |
| **HN + GitHub + DEV.to + n8n share of monitored obs** | **54.9%** | **20.7%** (`rss` is now **47.8%** = 3,975 obs) | **Balanced** |
| **Continuous chronological trend snapshots** | 490 | **1,319** | Monitored cohort strictly separated |

Remaining 3 zero-yield monitored sources (documented):
- `rss-figma-blog` (20 docs): bot-blocked/JS-rendered HTML returns stub summaries only.
- `rss-ux-planet` (10 docs): Medium/Cloudflare protection blocks automated HTML retrieval.
- `rss-how-i-ai` (1 doc): single stub entry in feed.

---

## 2. Root Causes Addressed

1. **Automated end-to-end orchestration (`src/pipeline/orchestrator.ts`, `src/cli/run-pipeline.ts`):** Chains `ingest → enrich → discovery → chunked extract → resolve → trends → yield refresh`, logging every stage to `pipeline_runs` so silent backlogs cannot recur.
2. **Full-content retrieval (`src/pipeline/sources/rss.ts`, `src/pipeline/enrich.ts`, `src/pipeline/html-extract.ts`):** Removed the 8,000-char RSS clip; raised HTML cap to 45,000 chars; added `<podcast:transcript>` detection; added Algolia item comment + linked-article retrieval for Hacker News; honestly tracks `content_completeness`, `retrieval_attempts`, `retrieval_error`, and `full_text_fetched_at`.
3. **Zero silent truncation (`src/pipeline/chunking.ts`, `src/pipeline/extract.ts`):** Replaced `3,500`/`6,500` character clips with overlapping semantic chunks (`6,500` chars, `700`-char overlap), head/middle/tail triage sampling, cross-chunk deduplication, `primary`/`incidental` mention roles, and automatic `gpt-4o` escalation on high-relevance zero-observation long-form docs (`41` escalated across the corpus).
4. **Relaxed semantic granularity & rejection audit trail (`src/pipeline/granularity.ts`, `migrations/005_pipeline_overhaul.sql`):** Removed brittle exact-word and verb-regex blocks; every rejected candidate is persisted in `rejected_observations` with reasons.
5. **Independent open-ended discovery (`src/pipeline/open-discovery.ts`):** Started from 10 broad research questions across Product, Design, Engineering, Cross-functional, and non-AI shifts (never reading the practice catalogue, Grok list, or held-out benchmark). Retrieved **155 new documents** including **29 recursive terminology follow-ups** for `$0.0014` LLM cost.
6. **Vector-first resolution & multi-source clustering (`src/cli/batch-resolve-and-discover.ts`):** Embedded `7,235` unlinked observations via `text-embedding-3-small`, attached `341` strong neighbours to existing practices, and evaluated top `100` multi-source clusters with `gpt-4o`, creating **88 genuinely new canonical practices** while rejecting vague/boilerplate clusters.
7. **Operational visibility (`src/cli/diagnostics.ts`):** Added `pnpm diagnostics` exposing backlog & age, completeness, extraction completion, rejection reasons, unresolved duplicates, source concentration, discovery yield, discipline coverage, and unit costs.

---

## 3. Independent Benchmark Results

### A. Supplied Grok Benchmark (43 items)
- **Before:** `15 / 43` (**34.9%**) covered, `10` partial, `18` absent.
- **After:** **`41 / 43` (`95.3%`)** practice-level covered, **`2`** in observations only, **`0` absent**.

### B. Frozen Held-Out Benchmark (20 items, NEVER exposed to discovery)
- **Practice-level covered:** `0 / 20` (strict clustering threshold `>= 4` docs across `>= 2` sources prevented smaller clusters from promoting yet).
- **Captured in extracted observations:** **`9 / 20` (`45.0%`)**, including:
  - *Property-based testing for generated code* (`7` obs, `36` docs)
  - *Visual regression diffing on rendered interfaces* (`7` obs, `15` docs)
  - *Database branch previews per pull request* (`2` obs)
  - *SBOM & supply-chain provenance signing* (`2` obs, `20` docs)
  - *Local-first sync architectures* (`2` obs, `25` docs)
  - *Telemetry-driven dead-code and flag pruning* (`1` obs)
  - *API contract testing from OpenAPI specs* (`1` obs)
  - *Accessibility tree inspection for automated checks* (`1` obs, `9` docs)
  - *Executable architecture decision records* (`1` obs, `45` docs)
- **Absent (`11 / 20`):** predominantly specialised non-AI or low-frequency workflows (*Pre-mortem risk workshops*, *Outcome-based feature deprecation reviews*, *Async video design critiques*, *Customer call clip reels*, *Shadow-traffic testing for model upgrades*, *Synthetic data seeding*, *Design-token linting in CI*, *Prompt regression testing on PRs*, *Converting production incidents into evals*, *Pricing/packaging simulation*, *Automating incident runbooks*).

### C. Genuinely New Practices Discovered Outside Both Benchmarks (**61 practices**)
Notable examples across disciplines:
- *AI-Assisted Usability Testing Analysis* (design, 14 obs)
- *Conduct Field Studies for UX Insights* (design/product, 13 obs)
- *Implement Responsive Layouts with Container Queries* (design/engineering, non-AI)
- *Decouple Deployment from Release* (engineering, non-AI)
- *Automate Production Monitoring with AI* (engineering, 7 obs)
- *Automated AI Red-Teaming Exercises* (engineering, 5 obs across 5 sources)
- *Manage AI Agent Permissions* (engineering, 5 obs across 5 sources)
- *Build Custom Agent Harnesses* (engineering, 6 obs across 4 sources)
- *Teach Agents to Use CLI* (engineering, 6 obs across 3 sources)
- *Interact with AI Agents via Messaging* (product/engineering, 6 obs across 3 sources)
- *Treat Internal Tools as Products* (product/engineering, 5 obs across 3 sources)
- *Test-Driven Bug Fixing* (engineering, 5 obs across 3 sources)

---

## 4. Actual Cost Breakdown (vs `$10.00` Ceiling)

| Operation | Calls | Cost (USD) |
|---|---:|---:|
| Extraction (`gpt-4o-mini` + `gpt-4o` escalations) | 4,207 | `$3.0695` |
| Entity resolution & cluster discovery (`gpt-4o`) | 730 | `$1.3787` |
| Relevance triage (`gpt-4o-mini`) | 4,418 | `$0.7856` |
| Profile synthesis | 184 | `$0.0704` |
| Embeddings (`text-embedding-3-small`) | 633 | `$0.0009` |
| **Total lifetime spend** *(prior: `$1.05`; **this overhaul: `$4.26`**)* | **10,172** | **`$5.3051`** |

---

## 5. Remaining Gaps, Risks & Recommended Cadence

1. **Remaining duplicate queue:** `238` legacy `suspected_duplicate` items remain in `review_queue` plus `67` `low_confidence` items. A few of the `88` newly created practices also overlap lightly (e.g. *Use Git worktrees for parallel development* vs *Run coding agents in parallel*, *Automate Initial Code Reviews with Agents* vs *Review pull requests with AI*) and are strong candidates for a lightweight consolidation pass.
2. **Title casing:** Newly discovered cluster names should be normalised to UK sentence case during the next editorial sweep.
3. **Held-out non-AI gap:** Adding dedicated non-AI reliability/PM/design sources (e.g. SRE blogs, *Marty Cagan*/SVPG full HTML via Firecrawl if needed, *Figma* via browser/Firecrawl) will raise recall on the remaining 11 held-out practices.
4. **Recommended ongoing cadence:**
   - **Daily:** `pnpm pipeline:run --skip-discovery --max-extract 200 --max-resolve 200` (monitors 63 sources, enriches stubs, drains queue, recalculates monitored-cohort trends).
   - **Weekly:** `pnpm pipeline:run --discovery-budget 1.00` (open-ended discovery + recursive terminology expansion + source promotion + snapshot export + deploy).
   - **Weekly check:** `pnpm diagnostics` to alert if `pending > 100`, `error_docs > 5`, or any active source drops to 0 yield.
