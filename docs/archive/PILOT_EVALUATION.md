# Phase 0 Data Feasibility Pilot Evaluation

**Date:** 19 December 2026  
**Corpus:** 221 real-world documents ingested across 12 live P0 sources (0 ingestion failures, 100% dated with original publication timestamps).

## 1. Ingestion & Historical Coverage

| Source family | Documents | Dated | Earliest published | Latest published |
|---|---:|---:|---|---|
| Hacker News (Algolia) | 66 | 66 | 2025-03-01 | 2026-12-14 |
| Specialist RSS/Atom (8 publications) | 64 | 64 | 2026-11-11 | 2026-12-19 |
| GitHub repos & `SKILL.md` workflows | 35 | 35 | 2018-04-12 | 2026-12-13 |
| n8n public workflow templates | 34 | 34 | 2025-05-22 | 2026-12-15 |
| DEV Community articles | 22 | 22 | 2025-12-25 | 2026-11-18 |
| **Total** | **221** | **221** | | |

## 2. Extraction, Resolution & Cost Efficiency

- **Observations extracted:** 225+ grounded observations (45 overly broad candidates rejected by the deterministic granularity gate).
- **Canonical practices discovered:** 135 distinct practices (4 multi-source practices from the initial 221-doc sample; 78 borderline duplicates safely routed to `review_queue` rather than over-merged).
- **Trend snapshots written:** 145 versioned monthly snapshots (`v1.0-normalised`), withholding growth percentages on small baselines in favour of explicit `early_signal` / `insufficient_data` classifications.
- **Total AI processing cost:** **~$0.16 USD** across relevance triage, observation extraction, embeddings, practice resolution, and initial profile synthesis (`gpt-4o-mini` + `text-embedding-3-small`).

## 3. Manual Granularity & Credibility Audit

### Strong, genuinely granular discoveries
- *Running AI coding agents in parallel using Git worktrees* (6 observations, 2 independent sources, Level 4 `repeated_use`, `emerging`)
- *Reviewing pull requests with AI agents* (4 observations, 3 independent sources, Level 3 `implementation`, `emerging`)
- *Using Git worktrees for branch isolation* (3 observations, 2 independent sources, Level 3 `implementation`, `early_signal`)
- *Integrating task systems with AI agents* (2 observations, 2 independent sources, Level 5 `organisational_adoption`, `early_signal`)
- *Designing AI Oversight as a Decision-Making Process* (Design, 2 observations, `early_signal`)
- *Extracting design tokens from Figma Make files* / *Extracting design systems from websites* (Design & Engineering, `implementation`)
- *Linting SKILL.md agent skills* (Engineering, `implementation`)
- *Deterministic simulation testing for distributed systems* (Non-AI Engineering practice, `implementation`)

### Identified gaps to address before public launch (Spec §33)
1. **Discipline balance:** Initial P0 sources skewed heavily towards engineering (126 engineering vs 20 product and 8 design). Scaling to the 200-practice / 50-multi-source launch threshold requires deeper ingestion of product and design archives (e.g. full RSS/archive backfill for Lenny's Newsletter, Product Talk, Mind the Product, UX Collective, Figma Community, Miroverse, and podcast transcripts).
2. **Evergreen fundamentals filter:** A small number of extracted items represent baseline developer fundamentals (e.g. `git commit --amend`, `git merge`). Adding an explicit novelty/emergence check during extraction or review triage will keep the catalogue focused on *evolving* ways of working.
3. **Review queue triage:** 78 borderline duplicate candidates were intentionally routed to `review_queue` to prevent over-merging; reviewing and resolving these will naturally increase multi-source density without sacrificing granularity.
