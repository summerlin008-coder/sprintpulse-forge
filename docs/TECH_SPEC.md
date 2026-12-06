# SprintPulse — Technical Specification (`TECH_SPEC.md`)

**Runtime:** Atlassian Forge (`nodejs22.x`)  
**Frontend:** UI Kit 2 (`@forge/react` ^10.10.0) + Local Interactive Showcase (`preview/`)  
**Backend:** `@forge/api` ^4.1.0, `@forge/resolver` ^1.6.2  
**Testing:** Vitest ^2.1.8 (`41` tests across `src/analytics.test.ts` and `src/rovo.test.ts`)

---

## 1. Forge `manifest.yml` Architecture

SprintPulse uses a unified resolver (`src/index.ts`) for UI Kit 2 modules (`jira:projectPage`, `jira:issuePanel`), dedicated Rovo action handlers (`src/rovo.ts`), and pure deterministic scoring (`src/analytics.ts`), keeping permissions strictly scoped to `read:jira-work` and `write:jira-work` with zero external egress.

- `jira:projectPage` (`sprintpulse-project-page`) -> `src/frontend/index.tsx`
- `jira:issuePanel` (`sprintpulse-issue-panel`) -> `src/frontend/issuePanel.tsx`
- `rovo:agent` (`sprintpulse-risk-coach`) -> `get-sprint-health` (`rovo.getSprintHealthHandler`) + `get-blocked-cascade` (`rovo.getBlockedCascadeHandler`)

---

## 2. Deterministic Risk Scoring Formula (`src/analytics.ts`)

$$\text{OverallHealth} = \max\Bigl(0,\; \min\Bigl(100,\; \text{round}\bigl(100 - (0.28\,S_{\text{wip}} + 0.32\,S_{\text{stale/blocked}} + 0.20\,S_{\text{scope}} + 0.20\,S_{\text{cycle}})\bigr)\Bigr)\Bigr)$$

| Dimension | Weight | Formula / Signal |
| :--- | :---: | :--- |
| **WIP Overload (`wip`)** | `0.28` | Overload ratio above `wipLimitPerAssignee` + overloaded engineers + unassigned WIP |
| **Stale / Blocked (`staleBlocked`)** | `0.32` | Explicitly blocked issues, unresolved incoming `isBlockedBy` links, and stale in-progress issues (`>= staleDaysThreshold`) |
| **Scope Creep (`scopeCreep`)** | `0.20` | Percentage of issues added mid-sprint (`addedMidSprint` or `createdAt > sprintStartAt`) |
| **Cycle-Time Risk (`cycleTime`)** | `0.20` | Aging in-progress ratio (`>= cycleTimeDaysThreshold`) + severe age outlier (`> 2× threshold`) |

Exact two-decimal `weightedPenalty = Number((score * weight).toFixed(2))` is preserved on every `RiskDimension` and exported in `rovoFormat.ts`.

### Health Bands
- **75–100:** `Healthy` (Green `success` Lozenge)
- **45–74:** `At Risk` (Yellow `inprogress` / Warning Lozenge)
- **0–44:** `Critical` (Red `removed` / Critical Lozenge)

---

## 3. Blocked-Issue Dependency Graph & Counterfactual Simulator

- **`computeBlockedCascade` & `buildDependencyGraph`**: Normalizes directed edges `A -> B` from both outward `blocks` and inward `isBlockedBy` links, then runs cycle-safe BFS and DFS cycle detection to return `directBlocked`, `transitiveBlocked`, `maxDepth`, `blastRadiusScore`, and `cycleNodes`.
- **`simulateIntervention` & `simulateUnblock`**: Computes unified post-intervention snapshots (`simulated`, `simulatedIssues`, `simulatedCascades`) across blocker resolution, mid-sprint deferral (leaving downstream external dependencies intact), WIP reassignment, and story splitting.

---

## 4. Rovo Action Schemas (`src/rovo.ts` & `src/rovoFormat.ts`)

- **`get-sprint-health`**: Validates `projectKey`, fetches paginated Jira issues (`nextPageToken` up to 5 pages), handles `jira_error` and `jira_empty` (`NO_ACTIVE_ISSUES`, `healthScore: null`) honestly, and returns `dimensionScores`, `weightedPenalties`, `storyPointsAvailable`, `topRiskyIssues`, and `recommendations`.
- **`get-blocked-cascade`**: Validates `issueKey`, loads project scope + direct `fetchSingleIssue` fallback (`ISSUE_NOT_FOUND` on 404), and returns `rootInAnalyzedScope`, `rootInInitialSlice`, `cascadeCoverage`, `coverageNote`, `directBlockedCount`, `transitiveBlockedCount`, `maxDepth`, and `downstreamIssues`.
