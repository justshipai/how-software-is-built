# Architectural Decisions & Savvy Review

## 1. Selective Reuse from Savvy

The existing `justshipai/savvy` repository is preserved completely unchanged. The following proven patterns have been selectively carried over into this independent codebase (`how-software-is-built`):

- **Next.js 16 + TypeScript + PostgreSQL (`pg`) stack:** Connection pooling (`src/db/pool.ts`) and transactional SQL migration runner (`src/db/migrate.ts`).
- **Content hashing, HTML stripping and compression utilities:** SHA-256 content fingerprinting and text normalisation adapted for multi-source documents (`src/pipeline/text-utils.ts`).
- **Atomic PostgreSQL AI cost guardrails:** Advisory-locked `cost_ledger` reservations (`src/pipeline/budget.ts`) to keep ongoing extraction and embedding costs proportionate to an early-stage product.
- **Strict evidence & date integrity safeguards:** Rejection of future publication dates, strict preservation of original publication dates (`published_at` is never silently substituted with `ingested_at`), and explicit early-signal / insufficient-data states instead of fabricated trend lines.
- **Oxford Slate Editorial Intelligence design system:** Adapted from Savvy's `DESIGN.md` (`#0F1E2E` Oxford Slate Navy masthead, `#F4F6F8` alabaster ground, `#FFFFFF` hairline-ruled sheets, `Source Serif 4` / `Schibsted Grotesk` / `JetBrains Mono` typography, restrained cobalt/teal data ink).
- **Vitest acceptance and evaluation testing pattern:** Automated invariants for date integrity, granularity gates, anti-over-merging, and normalisation math.

### Explicitly Not Carried Over

- Job-market-specific schema (`employers`, `job_postings`, `skill_mentions`), employer treemaps, ATS-first discovery, predefined static skills taxonomy, and weekly edition snapshots.

## 2. Core Data Lineage

```
sources -> documents -> observations -> practices -> trend_snapshots
```

1. **Sources (`sources`):** Configurable registry with source family, access method, cadence, discipline coverage, reliability tier, and health timestamps. New sources plug into the ingestion runner without changing extraction or resolution logic.
2. **Documents (`documents`):** Idempotent raw artefacts keyed by `(source_id, external_id)` with SHA-256 `content_fingerprint` deduplication, original `published_at`, and separate `relevance_status` and `extraction_status` state machines.
3. **Observations (`observations`):** Zero or more discrete software-building activities extracted from a single document, each bound to a verbatim `supporting_excerpt`, original `source_url`, `published_at`, `evidence_type`, and 5-level `adoption_stage` (`attention` → `organisational_adoption`).
4. **Practices (`practices`):** Canonical, granular practices discovered bottom-up from observations via pgvector cosine candidate retrieval + LLM merge/split judgement. Over-merging is penalised; ambiguous cases route to `review_queue`.
5. **Trend Snapshots (`trend_snapshots`):** Versioned, reproducible monthly/weekly buckets storing both `raw_observation_count` and `normalised_observation_rate` (normalised against eligible corpus volume per source family so adding new feeds never manufactures fake growth).

## 3. Unresolved Technical & Product Questions

1. **LLM & Embedding Provider Selection:** The pipeline is provider-agnostic (supporting OpenAI, Gemini, and Anthropic via standard HTTP fetch without SDK lock-in). Running the live data feasibility pilot requires configuring an API key (`LLM_API_KEY` / `EMBEDDING_API_KEY`).
2. **Source API Licensing for P1/P2 Feeds:** P0 sources verified live in this environment are GitHub Search API (repositories & `SKILL.md` / agent configs), Hacker News (Algolia API with full historical backfill), DEV Community API, n8n public workflow templates API, and specialist RSS/Atom feeds (Simon Willison, Martin Fowler, Figma Blog, UX Collective, InfoQ, GitHub Blog, etc.). Reddit, X, and LinkedIn require paid/licensed API access and are deferred until after the P0 pilot validates practice discovery quality.
3. **Embedding Dimensionality:** Default schema uses `vector(1536)` (compatible with OpenAI `text-embedding-3-small` and Gemini `gemini-embedding-001` with `outputDimensionality: 1536`).
4. **Historical Backfill Depth:** Hacker News Algolia and GitHub Search support 12–24 months of dated historical queries; RSS feeds typically expose 20–50 recent items unless archived feeds are available. The frontend explicitly surfaces coverage windows and displays an early-signal state whenever historical data is insufficient.
