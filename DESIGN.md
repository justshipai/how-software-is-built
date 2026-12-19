# Design System — How software is built

Adapted from Savvy's **Oxford Slate Editorial Intelligence** design system for a cross-disciplinary practice discovery platform.

## Visual World

- **Masthead:** Deep Oxford Slate Navy (`#0F1E2E`) sticky header with crisp white serif wordmark and restrained navigation (`Explore`, `Trending`, `Collections`, `Methodology`, `Submit`).
- **Canvas & Sheets:** Cool alabaster ground (`#F4F6F8`) with hairline-ruled pure white intelligence sheets (`#FFFFFF`, `1px solid #DCE2E8`). No generic SaaS gradients, excessive rounded cards, drop-shadow soup, or decorative AI imagery.
- **Typography:**
  - `Source Serif 4` (`--font-serif`) for editorial headlines, section titles, practice titles, and verbatim practitioner excerpts.
  - `Schibsted Grotesk` (`--font-sans`) for UI controls, navigation, descriptions, and structured metadata.
  - `JetBrains Mono` (`--font-mono`, `tabular-nums`) strictly for numeric counts, growth figures, confidence scores, adoption levels, and observation dates.
- **Colour Tokens:**
  - `--hs-navy`: `#0F1E2E` (masthead, primary headings)
  - `--hs-ground`: `#F4F6F8` (page canvas)
  - `--hs-surface`: `#FFFFFF` (data sheets)
  - `--hs-surface-tint`: `#F8FAFC` (toolbars, filter strips, evidence plates)
  - `--hs-ink`: `#0F172A` / `--hs-ink-2`: `#334155` / `--hs-muted`: `#526071`
  - `--hs-rule`: `#DCE2E8` / `--hs-rule-strong`: `#C2CCD6`
  - `--hs-cobalt`: `#1B4FD8` (primary data ink, momentum series, focus rings, Engineering accent)
  - `--hs-teal`: `#0B7A69` (positive momentum, Design accent, verified implementation)
  - `--hs-amber`: `#B45309` / `--hs-amber-soft`: `#FEF3C7` (Early signal badges, Product accent, highlighted excerpts)

## Interaction & Accessibility

- WCAG 2.2 AA contrast across all controls and badges.
- Keyboard-accessible search (`/` shortcut), URL-synchronised filters, instant card/table view switching, reduced-motion support, and no hover-only critical information.
- Explicit visual distinction between **momentum**, **confidence**, and **insufficient historical data** (early-signal state instead of fabricated charts).
