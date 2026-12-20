# Builder Trends: Evidence Integrity, Editorial Quality & Production Readiness Report

**Date:** 20 December 2026  
**Pre-integrity database backup:** `data/backups/hsib-pre-integrity-2026-12-20.sql.gz` (22 MB, gitignored)  
**Methodology version:** `v3.0-verified-monitored-momentum`  
**Verifier version:** `gpt-4o-mini:v1.0-forensic-verifier` + `deterministic-negation-guard`  
**Cost for this phase:** **`$0.5702`** (`$0.3372` forensic verification + `$0.2330` editorial nature review; well under `$10.00` ceiling).

---

## 1. Confirmed Systemic Root Causes

1. **`targeted_backfill` leaked into `monitored` (`3,011` observations!):** `insertObservation()` in `src/pipeline/extract.ts` omitted `collection_mode` during `INSERT INTO observations`, so PostgreSQL defaulted 91% of observations extracted from `targeted_backfill` documents to `'monitored'`. **Fixed** in `extract.ts` and repaired retroactively in `migrations/006_evidence_integrity.sql`.
2. **Duplicate `(practice_id, canonical_url)` observations (`208+` duplicate groups):** Extraction and targeted backfill created duplicate observations pointing to the exact same URL within the same practice (e.g. `abc.net.au` ×3, `eleken.co` ×2, `logrocket.com` ×2). **Fixed** non-destructively via `duplicate_group_id`.
3. **False-positive `gaining_traction` momentum (`null` rate bypass + single-publisher burst + incomplete month):** `evaluateCredibleMomentum` had `(rateChangePct === null || rateChangePct >= 20)`, allowing a `[1, 6, 1]` NN/g burst with `rateChangePct = null` to trigger `Gaining traction` even as December dropped back to `1`. **Fixed** in `src/pipeline/trends.ts`:
   - `rateChangePct === null` can **never** trigger `gaining_traction`.
   - Incomplete current calendar month excluded from slope comparisons.
   - Requires `>= 3` independent publishers and `>= 2` verified usage/experiments (not educational explanations alone).
   - Rejects single-month spike collapses (`peak >= 4 && last <= 1`).
   - Emits a factual, deterministic `momentumExplanation` for every practice.
4. **No independent evidence verifier:** Extraction optimised for recall with no adversarial challenge step, allowing negated evidence (*"never tested"*), wrong methods (moderated vs unmoderated), and educational articles (*Usability 101*) to be classified as `implementation` / `regularly_used`. **Fixed** via `src/pipeline/verify-evidence.ts` + immutable `evidence_verifications` audit table.

---

## 2. Diagnostic Case Study: `run-unmoderated-usability-tests`

| Dimension | Before Integrity Overhaul | After Integrity Overhaul |
|---|---|---|
| **Documented examples** | `25` *(inflated by duplicates, wrong methods, negation, educational stubs)* | **`3` verified unique documents** |
| **Independent publishers** | `9` *(inflated by backfill leak & NN/g burst)* | **`1`** |
| **Adoption maturity** | `Regularly used` | **`Implemented`** |
| **Momentum** | **`Gaining traction`** *(false positive `[1, 6, 1]` burst)* | **`Insufficient data`** *(0 monitored examples, 0 independent publishers in complete months)* |
| **Nature / Editorial status** | Unclassified, in primary feed | **`Established` (`archived_established` — URL preserved, removed from primary feed)** |

---

## 3. Global Verification, Editorial & Momentum Results

- **Forensic verification (`1,611` unique linked observations audited):**
  - `accepted`: **`49`**
  - `reclassified`: **`600`** *(overstated adoption stages downgraded conservatively)*
  - `rejected`: **`880`** *(wrong method, negated polarity, educational fluff, or off-topic)*
  - `needs_review`: **`1`**
  - `81` hit non-standard enum strings (logged safely without breaking the run).
- **Editorial nature & UK sentence-case review (`158` practices):**
  - `primary` / **`emerging`**: **`86`**
  - `primary` / **`evolving`**: **`48`**
  - `archived_established` / **`established`**: **`24`** *(non-destructively removed from homepage discovery; permanent URLs preserved)*
  - **`123`** practice names normalised to UK English sentence case.
- **Defensible momentum (`v3.0-verified-monitored-momentum`):**
  - `gaining_traction`: **`0`** *(all previous false positives removed until real sustained multi-publisher acceleration accumulates)*
  - `sustained_interest`: **`15`**
  - `early_signal`: **`60`**
  - `insufficient_data`: **`75`**
- **Verified adoption maturity:**
  - `regularly_used`: **`14`**
  - `implemented`: **`129`**
  - `experimented_with`: **`3`**
  - `demonstrated`: **`4`**
- **Legacy duplicate queue:** All `238` legacy `suspected_duplicate` items audited and resolved (distinct activities sharing tools/terms kept separate; exact URL duplicates merged non-destructively).

---

## 4. Benchmark Recall After Verification

- **Grok benchmark (43 items):** **`40 / 43` (`93.0%`)** practice-level covered, `3` in observations only, **`0` absent**. *(Only -1 from `41/43` due to stricter forensic rejection of weak links — huge precision gain with minimal recall loss!)*
- **Frozen held-out benchmark (20 items, never exposed to discovery):** `0 / 20` practice-level, **`9 / 20` (`45.0%`)** in extracted observations (*Property-based testing* [7], *Visual regression diffing* [4], *Database branch previews* [2], *SBOM & provenance signing* [2], *Local-first sync* [2], *Telemetry-driven dead-code pruning* [1], *API contract testing* [1], *Accessibility tree inspection* [1], *Executable ADRs* [1]).
- **Novel practices outside both benchmarks:** **`68`** published canonical practices.

---

## 5. Production Operational Status & Release Gates

- **Atomic snapshot guard:** `src/cli/export-snapshot.ts` now writes to `corpus-snapshot.json.tmp`, validates minimum non-empty thresholds (`>= 10` practices, `>= 50` observations), and atomically renames so failed runs cannot overwrite the last valid public snapshot.
- **Regression test suite:** `31 / 31` automated tests passing across 5 test files (including new `tests/evidence-integrity.test.ts` covering negation, adoption caps, null-rate bypass, single-publisher bursts, spike collapses, incomplete months, and educational-only momentum).
- **Recommended production scheduling:** Daily `pnpm pipeline:run --skip-discovery` (via Cloud Scheduler/cron or GitHub Actions in a future infra step) and weekly open-ended discovery + `pnpm diagnostics`. Currently executed via the unified `pnpm pipeline:run` orchestrator on the local Postgres host with stateless snapshot deploys to Cloud Run.
