# How software is built

An Exploding Topics-style intelligence platform discovering, tracking, and explaining granular, emerging practices in how software is built across **product management**, **design**, and **engineering**.

## Core Architecture

```
sources -> documents -> observations -> practices -> trend_snapshots
```

- **Database:** PostgreSQL 16 with `pgvector` (HNSW cosine index) and full-text search (`tsvector` + GIN).
- **Source Ingestion (`src/pipeline/sources/`):** Pluggable, idempotent adapters for Hacker News (Algolia API), GitHub repositories & `SKILL.md` workflows, DEV Community, n8n public workflow templates, and specialist RSS/Atom publications.
- **Observation Extraction (`src/pipeline/extract.ts`):** Provider-agnostic structured LLM extraction (OpenAI / Gemini / Anthropic) with prompt-injection sandboxing, deterministic granularity gates (`src/pipeline/granularity.ts`), verbatim excerpt grounding, 5-level adoption classification, and atomic PostgreSQL cost guardrails (`src/pipeline/budget.ts`).
- **Practice Discovery & Resolution (`src/pipeline/resolve.ts`):** `pgvector` cosine candidate retrieval + anti-over-merging LLM resolution (`attach`, `create_new`, `related_new`, `needs_review`), plus safe practice merging with permanent slug redirects.
- **Trend & Momentum Engine (`src/pipeline/trends.ts`):** Corpus-normalised monthly `trend_snapshots` with minimum-volume thresholds (small baselines surface as **Early signals** rather than fabricated percentage growth).
- **Frontend (`src/app/`):** Next.js 16 App Router styled with the Oxford Slate Editorial Intelligence design system (`DESIGN.md`).

## Quick Start

```bash
# 1. Start PostgreSQL 16 + pgvector
docker compose up -d

# 2. Install dependencies, migrate, and seed taxonomy/sources/collections
pnpm install
pnpm db:migrate
pnpm db:seed

# 3. Run unit & pipeline integrity tests
pnpm test

# 4. Ingest live public sources
pnpm ingest

# 5. Run LLM extraction, practice resolution, trend snapshots, and profile synthesis
pnpm extract
pnpm resolve
pnpm trends
pnpm synthesise

# 6. Inspect pilot quality & granularity metrics
pnpm evaluate

# 7. Launch the discovery frontend
pnpm dev
```

## Non-Negotiable Principles

- **Granularity above everything:** Track specific, repeatable activities—not broad industry themes or bare tool names.
- **Evidence over opinion:** Every practice is grounded in attributable public sources and verbatim excerpts.
- **No fabricated intelligence:** Original publication dates are strictly preserved; insufficient historical baselines render explicit early-signal states instead of invented charts.
