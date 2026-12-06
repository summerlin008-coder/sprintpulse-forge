# Cross-Model Adversarial Review (`GPT-6.2 Astra × Gemini`)

**Target Threshold:** `>= 93 / 100` independently from both **GPT-6.2 Astra** (`gpt-6.2-astra`) and **Gemini** (browser + Mobbin/Linear/Sentry/Jira visual audit across `1280×720` and `390×844`).

---

## Final Score Summary

| Round | Scope | GPT-6.2 Astra Score | OpenAI Response ID | Gemini Visual / UX Score | Status |
| :--- | :--- | :---: | :--- | :---: | :--- |
| **Round 1 (`V3`)** | Initial v3 analytics + Forge resolver + Vite preview | **72 / 100** | `resp_0724f1b7e4eb1e51006b1520dd0b5887d29c56e7742e35602a` | **76 / 100** | Fail (5 material defects) |
| **Round 2 (`V4`)** | Paginated Jira JQL, single snapshot, 403 rail lockout, mobile quick sim | **84 / 100** | `resp_012f0628dc61e540006b152247573c87d0bdd92cf9638f7208` | **89 / 100** | Fail (5 precision/write-guard defects) |
| **Round 3 (`V4.2`)** | Fail-closed write guards, Done-0 scoring, defer-vs-resolve, `rootInInitialSlice` | **91 / 100** | `resp_0062b6ce5b91bf33006b1524b9006887d0b30b144678941226` | **94 / 100** | Partial (2 points short on Astra) |
| **Round 4 (`V5 / v3.0.0`)** | Symmetric 0-call write tests, pending refresh invalidation, Done blocker check, 2-decimal penalty precision + post-audit epoch & N/A polish | **93 / 100** | `resp_0deb208ae0801016006b152587511087d29c56e7742e35602a` | **95 / 100** | **PASS (`>= 93/100` on BOTH)** |

---

## Round-by-Round Defect Ledger & Verified Fixes

### Round 1 (`V3` → `V4`) — GPT-6.2 Astra: `72/100` | Gemini: `76/100`
1. **Partial Jira JQL Fetch & Unverified Cascade Roots (`src/jira.ts`, `src/rovo.ts`)**:
   - *Finding*: Initial JQL only read 50 issues (`nextPageToken` discarded), conflated multi-sprint queries, and `getBlockedCascade` reported `0 downstream` even when the root key didn't exist.
   - *Fix*: Added bounded `nextPageToken` loop (up to 5 pages / 250 issues) with `isPartial`, `jira_multi_sprint` detection, preserved `fallbackReason`, and direct `fetchSingleIssue` lookup returning `ISSUE_NOT_FOUND` on 404.
2. **Incompatible Snapshots Across Panels (`src/analytics.ts`, `preview/src/App.tsx`, `src/frontend/index.tsx`)**:
   - *Finding*: Preview graph/panel/matrix read stale baseline data while score read simulated data; outward-only multi-blocker edges unblocked prematurely; substring `includes('block')` caught `"unblocked"`.
   - *Fix*: Normalized directed blocker edges (`A.blocks` + `B.isBlockedBy`) once, updated `isIssueBlocked` to word-boundary `/\bblocked\b/i`, computed `allIssueRisks` for every active issue beyond top-8, and passed unified `simulatedIssues` + `simulatedCascades` to all views and briefs.
3. **Silent Context & Error-Rail Leakage (`src/index.ts`, `src/rovo.ts`, `preview/src/App.tsx`)**:
   - *Finding*: `SEC` 403 error still rendered `100/100` Healthy in the preview right rail; Rovo returned `100/Healthy` on `jira_empty`; missing project context fell back to querying `"DEMO"`.
   - *Fix*: Locked out right rail simulator/brief on `isErrorState` (`Simulate Retry`), returned `NO_ACTIVE_ISSUES` with `healthScore: null` on empty Jira projects, and rejected missing live project context with `MISSING_PROJECT_CONTEXT`.
4. **Synthesized Write-Back Destination (`src/frontend/index.tsx`, `src/index.ts`)**:
   - *Finding*: Comment write-back synthesized `${projectKey}-101` when no high-risk issue existed and lacked server-side project prefix checks.
   - *Fix*: Replaced synthetic fallback with explicit issue `Select`, added server-side prefix validation and `MAX_BRIEF_LENGTH = 4000`, and disabled pending submissions.
5. **Mobile Provenance Hiding & Console 404 (`preview/src/styles.css`, `preview/index.html`)**:
   - *Finding*: `.sp-provenance` was hidden at `< 480px`; simulator sat below long tables on `390×844`; missing favicon threw a 404 console error; `-28 pts (w=0.28)` wrapped awkwardly at `1280×720`.
   - *Fix*: Kept provenance badge visible on all widths, added above-the-fold mobile Quick Simulator strip, added inline SVG favicon (`0` console errors), and aligned single-line dimension card penalties.

### Round 2 (`V4` → `V4.2`) — GPT-6.2 Astra: `84/100` | Gemini: `89/100`
1. **Fail-Closed Write Guards & Default Target (`src/index.ts`, `src/frontend/index.tsx`)**:
   - *Fix*: Rejected missing `contextProjectKey` before `requestJira` in both `flagHighRiskIssue` and `postStandupComment`; initialized `selectedCommentTarget` to `null`.
2. **Stale Native Brief & Missing Undo Row (`src/analytics.ts`, `src/frontend/index.tsx`, `src/index.ts`)**:
   - *Fix*: Short-circuited `scoreSingleIssue` at `0` / `Resolved / Done` when `statusCategory === 'Done'`; invalidated `standupBrief` on simulation toggles; kept simulated-Done rows visible with `Undo Simulation`; labeled Rovo diagnostics with `snapshotScope`.
3. **Deferring vs Completing Blockers (`src/analytics.ts`)**:
   - *Fix*: Deferring unfinished work removes it from sprint scope without clearing downstream `isBlockedBy` links; only `resolvedSet` (Done) unblocks dependents; added incoming link check to `isIssueBlocked`.
4. **Live Field Coverage & Multi-Sprint IDs (`src/jira.ts`, `src/rovoFormat.ts`)**:
   - *Fix*: Requested both `customfield_10016` and `customfield_10026`, surfaced `storyPointsAvailable`, deduplicated sprints by ID, and added `cascadeCoverage` + `coverageNote`.
5. **Export Penalty Units & Demo Provenance (`src/rovoFormat.ts`, `src/analytics.ts`, `preview/src/App.tsx`)**:
   - *Fix*: Separated `dimensionScores` (`0–100`) from `weightedPenalties` (health points deducted), preserved `isDemoData` inside `simulateIntervention`, and carried provenance tags inside `generateStandupBrief`.

### Round 3 (`V4.2` → `V5`) — GPT-6.2 Astra: `91/100` | Gemini: `94/100`
1. **Symmetric Write-Rejection Tests (`src/rovo.test.ts`)**: Verified all 4 fail-closed combinations (`flagHighRiskIssue` & `postStandupComment` × missing context & cross-project target) execute `0` Jira API calls.
2. **Pending-Refresh Invalidation & Complete Diagnostic Labelling (`src/frontend/index.tsx`, `src/index.ts`)**: Cleared stale brief/destination immediately on refresh start (`isRefreshing` guard), added `snapshotScope: 'demo_baseline'` to demo cascades and `'error_boundary'` on missing context, and displayed `"story points unavailable"` when `storyPointsAvailable === false`.
3. **Live Done-Blocker Exclusion (`src/analytics.ts`)**: Passed `doneKeys` into `isIssueBlocked` so completed upstream blockers in loaded datasets do not trigger false blocked penalties.
4. **Honest Slice Naming (`src/rovoFormat.ts`, `src/rovo.ts`)**: Renamed `rootOriginalSprintMember` to `rootInInitialSlice`.
5. **Exact 2-Decimal Weighted Penalties (`src/analytics.ts`)**: Computed `weightedPenalty` to exact 2 decimals (`Number((score * weight).toFixed(2))`), matching `0.28 / 0.32 / 0.20 / 0.20` arithmetic without rounding drift.

### Round 4 (`V5 / v3.0.0`) — GPT-6.2 Astra: `93/100` | Gemini: `95/100`
- **GPT-6.2 Astra Score (`93/100`)**:
  - Tech: `18/20` | Design: `19/20` | Impact: `18/20` | Innovation: `19/20` | Presentation & Truthfulness: `19/20`.
- **Gemini Visual & UX Score (`95/100`)**:
  - Verified live across `1280×720` and `390×844` in headless Chromium against Mobbin, Linear, Sentry, and Atlassian Jira benchmarks (`0` console/page errors, `0` horizontal overflow, `50px` single-row desktop header, visible mobile provenance badge, legible SVG cascade DAG, live `17 -> 94` Auto-Optimize workflow, and error-rail lockout on HTTP 403).
- **Post-Audit Hardening (applied after Astra Round 4 and re-verified with 41/41 tests)**:
  - Added `loadEpochRef` request-epoch check in `src/frontend/index.tsx` so an older in-flight Rovo diagnostic cannot overwrite a newer load.
  - Displayed `'N/A'` in the Forge WIP table when `storyPointsAvailable === false`.
  - Filtered `Done` root issues from active cascade summaries.
  - Added `SP-851..853` fractional penalty unit test (`43 × 0.28 = 12.04` exact).

---

## Honest Scope & Verification Boundaries

- **Verified Locally**:
  - `npm test`: `41/41` Vitest unit & mocked-Forge integration tests pass (`src/analytics.test.ts` + `src/rovo.test.ts`).
  - `npx tsc --noEmit`: `0` TypeScript errors across both Forge runtime (`src/`) and local interactive preview (`preview/`).
  - `npm run verify:truth`: Passed across all source files and `manifest.yml`.
  - `npm run build`: Vite production bundle succeeded (`preview/dist/`).
  - Headless Chromium UI audit (`1280×720` and `390×844`): `0` console/page errors, `0` horizontal overflow.
- **External Atlassian Cloud Boundary**:
  - `forge lint`, `forge deploy`, `forge install`, live Jira Cloud tenant JQL execution, and live Rovo natural-language agent invocation require an authenticated Atlassian Forge CLI session and active Jira Cloud developer site, so they remain unexecuted external steps in this local workspace.
