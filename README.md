# SprintPulse — Deterministic Jira Sprint Risk Radar & What-If Simulator

Built for **Atlassian Codegeist 2026** (**100% Runs on Atlassian Forge `nodejs22.x`** · *Apps for Software Teams* + *Best Agents* via **Rovo**).

**Demo Video (`01:31`):** [youtu.be/R2m4VBkIuzo](https://youtu.be/R2m4VBkIuzo)

SprintPulse turns raw Jira sprint telemetry into an explainable **Sprint Health Score (`0–100`)**, cycle-safe **Blocked-Issue Blast-Radius Graph**, multi-lever **What-If Intervention Simulator**, and grounded **Rovo Risk Coach (`rovo:agent`)**—with zero external API calls, zero external databases, and zero fabricated telemetry.

![SprintPulse Atlassian Forge Architecture](docs/architecture.png)

---

## Live Interactive Preview & Visual Showcase

Judges can explore the full interactive Sprint Risk Simulator & Jira Preview (`preview/`) locally without needing to install Jira Cloud first, running against the exact same deterministic `src/analytics.ts` and `src/rovoFormat.ts` engine used inside Forge.

| Desktop Risk Matrix (`1280×720`) | What-If Auto-Optimize Recovery (`17 → 94`) |
| :---: | :---: |
| ![Risk Matrix](docs/screenshots/desktop_risk_matrix.png) | ![Auto-Optimize](docs/screenshots/desktop_whatif_optimized.png) |

| Blocked-Issue Cascade DAG | Mobile Responsive View (`390×844`) |
| :---: | :---: |
| ![Cascade DAG](docs/screenshots/desktop_cascade_dag.png) | ![Mobile](docs/screenshots/mobile_responsive.png) |

---

## How Atlassian Forge & Rovo Are Used

- **Native Jira Cloud Modules (`manifest.yml`)**:
  - `jira:projectPage` (*SprintPulse Risk Radar*, `src/frontend/index.tsx` using `@forge/react` UI Kit 2): Health score `ProgressBar`, segmented penalty breakdown, `Tabs` across High-Risk Issues & Assignee WIP, Blocked Cascades, Daily Standup Brief, and live Rovo diagnostics.
  - `jira:issuePanel` (*SprintPulse Issue Risk*, `src/frontend/issuePanel.tsx`): Per-ticket risk score, risk drivers, and direct vs. transitive downstream blocked blast radius.
  - `rovo:agent` (**SprintPulse Risk Coach**, `src/rovo.ts` + `src/rovoFormat.ts`): Wired to deterministic Forge `action` modules:
    - `get-sprint-health`: Paginates active sprint issues via `asUser().requestJira(...)`, separates `dimensionScores` (`0–100`) from exact `weightedPenalties` (health points deducted), and returns `NO_ACTIVE_ISSUES` (`healthScore: null`) when empty rather than fabricating `100/Healthy`.
    - `get-blocked-cascade`: Runs cycle-safe BFS across Jira `issuelinks` (`Blocks` / `is blocked by`), checks `fetchSingleIssue` on missing roots (`ISSUE_NOT_FOUND` on 404), and reports explicit `rootInInitialSlice` & `cascadeCoverage` provenance.
- **Permission Scopes (`manifest.yml`)**:
  - `read:jira-work`: Reads active sprint / project issues via Jira REST API v3 (`/rest/api/3/search/jql` with `nextPageToken` pagination and `/rest/api/3/issue/{key}`).
  - `write:jira-work`: Strictly user-triggered write-back (`flagHighRiskIssue` adds label `sprint-risk`; `postStandupComment` posts the Daily Standup Risk Brief to an explicitly selected destination issue after server-side project-prefix and length validation).
  - **Zero External Egress**: No `external` permission blocks anywhere in `manifest.yml`.

---

## Deterministic Risk Scoring & Engine (`src/analytics.ts`)

$$\text{OverallHealth} = \text{clamp}_{0..100}\!\left(100 - \bigl(0.28\,S_{\text{wip}} + 0.32\,S_{\text{stale/blocked}} + 0.20\,S_{\text{scope}} + 0.20\,S_{\text{cycle}}\bigr)\right)$$

- **WIP Overload (`w = 0.28`)**: Measures in-progress concurrency per engineer against configurable WIP limits plus unassigned WIP tickets.
- **Stale / Blocked Cascade (`w = 0.32`)**: Flags explicitly blocked tickets, unresolved incoming `isBlockedBy` dependencies (ignoring already-`Done` blockers), and stale in-progress items exceeding threshold days.
- **Scope Creep (`w = 0.20`)**: Tracks issues created after `sprintStartAt` or flagged `addedMidSprint`, with story-point accounting (`customfield_10016` + `customfield_10026`).
- **Cycle-Time Proxy (`w = 0.20`)**: Surfaces aging in-progress work with median/P90/max age telemetry and bucketing (`0–2d`, `3–4d`, `5–7d`, `8d+`).
- **Multi-Lever What-If Simulator (`simulateIntervention`)**: Recomputes unified `simulated`, `simulatedIssues`, and `simulatedCascades` snapshots across blocker resolution, mid-sprint scope deferral (preserving external unresolved blockers), WIP reassignment, and story splitting.

---

## Architecture & Repository Layout

- `manifest.yml` — Forge `nodejs22.x` manifest (`jira:projectPage`, `jira:issuePanel`, `rovo:agent`, `action`, `function`, `read:jira-work`, `write:jira-work`).
- `src/analytics.ts` — Pure zero-egress deterministic risk, BFS dependency graph, and counterfactual simulation engine.
- `src/jira.ts` — Paginated Jira REST v3 adapter (`nextPageToken`, JQL key sanitization, fail-closed `jira_error` provenance).
- `src/rovo.ts` & `src/rovoFormat.ts` — Rovo action handlers & structured schema formatters.
- `src/index.ts` — Forge resolver (`getSprintAnalytics`, `getIssueRisk`, `runRovoDiagnostic`, `flagHighRiskIssue`, `postStandupComment`).
- `src/frontend/` — UI Kit 2 (`@forge/react`) `ProjectRiskRadar` & `IssueRiskPanel`.
- `preview/` — Local interactive Vite + React Jira Cloud Preview & Sprint Risk Simulator sharing `src/analytics.ts` and `src/rovoFormat.ts`.
- `scripts/verify_truth.mjs` — Automated truthfulness guard checking manifest integrity, pure engine isolation, and secret/placeholder absence.
- `docs/CROSS_MODEL_REVIEW.md` — 4-round adversarial audit ledger (`GPT-6.2 Astra` `93/100` × `Gemini` `95/100`).
- `.env.example` — Optional deployment metadata template (zero runtime API keys required).

---

## Local Development, Verification & Preview

```bash
npm install
npm test                # 41/41 Vitest unit & mocked Forge integration tests
npx tsc --noEmit        # Strict TypeScript check across Forge + Preview
npm run verify:truth    # Truthfulness & manifest guard
npm run build           # Production Vite preview bundle (preview/dist)
npm run preview         # Launch interactive preview at http://127.0.0.1:4173
```

---

## Deploying to Atlassian Jira Cloud (Forge CLI)

```bash
forge login
forge register          # Updates app.id in manifest.yml
forge lint
forge deploy
forge install           # Select Jira Cloud development site & approve read/write scopes
```

---

## Codegeist 2026 Submission Checklist

- [x] **100% Runs on Atlassian Forge (`nodejs22.x`)** with zero external egress in `manifest.yml`.
- [x] **Native UI Kit 2 + Rovo Integration** (`jira:projectPage`, `jira:issuePanel`, `rovo:agent` + 2 `action` modules).
- [x] **Local Interactive Showcase (`preview/`)** verified across `1280×720` and `390×844` with `0` console errors and `0` horizontal overflow.
- [x] **Truthfulness & Automated Guard (`npm run verify:truth`)**: Explicit `jira_error` / `jira_empty` handling, zero silent mock fallback, zero leaked secrets.
- [x] **Cross-Model Adversarial Sign-Off (`docs/CROSS_MODEL_REVIEW.md`)**: GPT-6.2 Astra `93/100` × Gemini `95/100`.
- [x] **Demo Assets Ready (`demo/`)**: Narrated 1280×720 MP4 (`demo/sprintpulse_demo.mp4`), cover thumbnail (`demo/sprintpulse_thumbnail.png`), and closing end card (`demo/sprintpulse_endcard.png`).
- [ ] **Manual Portal Step**: Run `forge deploy && forge install` against your live Codegeist Jira Cloud sandbox site, upload `demo/sprintpulse_demo.mp4` + `demo/sprintpulse_thumbnail.png`, and submit on Devpost before `2026-12-22`.
