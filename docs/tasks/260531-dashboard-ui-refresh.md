# Dashboard UI Refresh

## Summary

Apply the light glass visual language validated in the Menu Bar Popup to the full Dashboard Surface while preserving the dashboard's analysis-oriented multi-panel workflow, chart behavior, and settings structure.

## Assumptions

- Continue on the current branch, `feat/menu-popup-ui-refresh`.
- The Menu Bar Popup refresh is already accepted and remains out of scope except for shared visual language and regression checks.
- The Dashboard Surface remains a multi-panel analysis workspace; this task does not introduce a landing page, hero page, or provider-centric UI.
- Light glass becomes the default dashboard UI; no theme toggle is introduced.
- Existing chart/data behavior is preserved unless a task explicitly calls for a visual hook.
- Current accepted design context in `CONTEXT.md` and ADR 0002 informs this plan, but this planning step only updates task trackers.

## Tasks

- [x] T01 Shared visual system and shell
  - status: done
  - owner: main
  - role: implementer
  - depends_on: none
  - goal: Migrate dashboard root tokens, app shell, sidebar, buttons, inputs, status elements, toolbar base, and modal base to the accepted light glass visual language without changing data flow.
  - scope: `src/styles.css`; `src/App.tsx` only for semantic class adjustments if needed; `src/components/SettingsPanel.tsx` only for class hooks if needed.
  - evidence: `git diff --check -- src/App.tsx src/styles.css`, `npm run test:popup-redesign`, `npm test`, `npm run build`, and `npm run lint` passed; `git diff -- src/styles.css | rg -n "menu-popup|popup-"` returned no matches.
  - notes: Added the small blue `C` brand mark and `dashboard-toolbar` class hook. The worker's CSS pass also laid early visual groundwork for later content surfaces, which T02-T04 will refine rather than duplicate.

- [x] T02 Dashboard content surfaces and metric cards
  - status: done
  - owner: main
  - role: implementer
  - depends_on: T01
  - goal: Restyle metric cards, overview panels, toolbar controls, and status notices as lightweight analysis panels while preserving current information architecture.
  - scope: `src/styles.css`; `src/App.tsx`; chart container class usage only if needed.
  - evidence: `git diff --check -- src/App.tsx src/styles.css`, `npm test`, `npm run build`, and `npm run lint` passed; subagent previewed overview at `http://127.0.0.1:5177/` and confirmed metrics, filters, charts, and sidebar workflow remained intact.
  - notes: Implemented as CSS-only refinement for metric cards, overview chart shells, toolbar controls, and status panels. No landing/hero treatment or data/rendering logic change was introduced.

- [x] T03 Chart visual migration
  - status: done
  - owner: main
  - role: implementer
  - depends_on: T01
  - goal: Restyle existing dashboard charts for light dashboard readability while preserving chart logic, interactions, and data contracts.
  - scope: `src/components/TrendChart.tsx`; `src/components/QuotaTrendChart.tsx`; `src/components/ModelShareChart.tsx`; `src/styles.css`.
  - evidence: `git diff --check -- src/components/TrendChart.tsx src/components/QuotaTrendChart.tsx src/components/ModelShareChart.tsx src/styles.css`, `npm test`, `npm run build`, and `npm run lint` passed; subagent previewed chart surfaces on `http://127.0.0.1:1420/?surface=dashboard`.
  - notes: Restyled axes, grid, cursor, tooltip, line/area/pie stroke, and chart tokens only. Chart props, data keys, callbacks, formatters, cutoff logic, and data contracts remain unchanged. No Recharts legend existed to restyle.

- [x] T04 Conversations and detail workspace
  - status: done
  - owner: main
  - role: implementer
  - depends_on: T01, T02
  - goal: Restyle conversations list, active row, detail pane, drill-down, and timeline surfaces as a light glass workspace while preserving the left-list/right-detail flow.
  - scope: `src/App.tsx`; `src/styles.css`; `src/components/ModelShareChart.tsx` only if detail chart styling needs hooks.
  - evidence: `git diff --check -- src/App.tsx src/styles.css src/components/ModelShareChart.tsx`, `npm test`, `npm run build`, and `npm run lint` passed; subagent previewed a desktop fixture with the live stylesheet and confirmed left-list/right-detail layout, selected state, and long-content overflow behavior.
  - notes: Added `aria-pressed` for selected conversation rows and restyled conversations list/detail/chart/timeline surfaces. Conversation filtering, selection, data calculations, and drill-down semantics remain unchanged.

- [x] T05 Settings modal and localized copy cleanup
  - status: done
  - owner: main
  - role: implementer
  - depends_on: T01
  - goal: Restyle the Settings modal in the light glass language and clean visible Chinese dashboard/settings copy so mixed terms are not user-facing.
  - scope: `src/components/SettingsPanel.tsx`; `src/app/i18n.ts`; `src/styles.css`.
  - evidence: `git diff --check -- src/components/SettingsPanel.tsx src/app/i18n.ts src/styles.css`, `npm test`, `npm run build`, and `npm run lint` passed; Chinese translation-block check for `Live quota|Live Quota|API 价值|reset|live quota|live rate limits` returned only correct Chinese `重置` strings.
  - notes: Restyled Settings modal in CSS and cleaned Chinese visible copy to use `额度`, `等价价值`, and `重置`. `SettingsPanel.tsx` was unchanged, so section order, persistence, field semantics, and behavior remain unchanged. English locale/internal identifiers intentionally remain English.

- [x] T06 Verification and regression guard
  - status: done
  - owner: main
  - role: tester
  - depends_on: T02, T03, T04, T05
  - goal: Add or extend lightweight guards for the dashboard UI migration and verify overview, conversations, chart, and settings states in Browser.
  - scope: `scripts/`; `package.json`; `src` only for test hooks if necessary; verification commands.
  - evidence: Added `scripts/test-dashboard-redesign.mjs`; `npm run test:dashboard-redesign`, `npm test`, `npm run build`, `npm run lint`, and `git diff --check -- package.json scripts/test-dashboard-redesign.mjs src/App.tsx src/app/i18n.ts src/components/TrendChart.tsx src/components/QuotaTrendChart.tsx src/components/ModelShareChart.tsx src/styles.css` passed.
  - notes: The guard is wired into `npm test` and covers dashboard toolbar/brand mark, light dashboard tokens, chart tokens/components, overview cards/panels, conversation selected/overflow styling, Settings modal/copy cleanup, and popup scoped-token regression.

## Activity Log

- 2026-0531-13: Verified T06 dashboard redesign guard and final test/build/lint evidence, then marked the full tracker done.
- 2026-0531-12: Started T06 and assigned dashboard UI regression guard plus final verification to a tester subagent.
- 2026-0531-11: Verified T05 Settings modal and Chinese copy cleanup and marked the task done after diff, copy grep, test, build, and lint evidence.
- 2026-0531-10: Started T05 and assigned Settings modal light styling plus visible Chinese copy cleanup to a worker subagent.
- 2026-0531-09: Verified T04 conversations workspace changes and marked the task done after diff, overflow guard, test, build, lint, and preview evidence.
- 2026-0531-08: Started T04 and assigned conversations list/detail/timeline light workspace styling to a worker subagent.
- 2026-0531-07: Verified T03 chart token and component styling changes and marked the task done after diff, test, build, lint, and preview evidence.
- 2026-0531-06: Started T03 and assigned light-dashboard chart visual migration to a worker subagent.
- 2026-0531-05: Verified T02 CSS-only content surface changes and marked the task done after diff, test, build, lint, and preview evidence.
- 2026-0531-04: Started T02 and assigned dashboard content surfaces, metric cards, toolbar controls, and status notices to a worker subagent.
- 2026-0531-03: Verified T01 shell/sidebar/toolbar/modal base changes and marked the task done after tests, build, lint, and popup scoped-style diff checks passed.
- 2026-0531-02: Started T01 and assigned the shared visual system and shell migration to a worker subagent.
- 2026-0531-01: Planned the Dashboard UI Refresh as a six-step migration from shared shell styling through content surfaces, charts, conversations, settings copy, and regression verification.
