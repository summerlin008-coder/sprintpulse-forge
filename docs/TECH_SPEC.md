# SprintPulse — Technical Specification (`TECH_SPEC.md`)

**Runtime:** Atlassian Forge (`nodejs20.x`)  
**Frontend:** UI Kit 2 (`@forge/react` ^10.10.0)  
**Backend:** `@forge/api` ^4.1.0, `@forge/resolver` ^1.6.2  
**Testing:** Vitest ^2.1.8  

---

## 1. Forge `manifest.yml` Architecture

SprintPulse uses a single unified resolver (`src/index.ts`) for UI Kit 2 modules and dedicated action handlers for Rovo, keeping permissions strictly scoped to `read:jira-work`.

```yaml
modules:
  jira:projectPage:
    - key: sprintpulse-project-page
      resource: main
      resolver:
        function: resolver
      render: native
      title: SprintPulse Risk Radar
  jira:issuePanel:
    - key: sprintpulse-issue-panel
      resource: main
      resolver:
        function: resolver
      render: native
      title: SprintPulse Issue Risk
      icon: https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg
  rovo:agent:
    - key: sprintpulse-risk-coach
      name: SprintPulse Risk Coach
      description: Deterministic sprint health & blocked-issue blast-radius coach for Jira teams.
      prompt: |
        You are SprintPulse Risk Coach, an engineering delivery assistant.
        Always call `get-sprint-health` for project-level sprint readiness questions and
        `get-blocked-cascade` for issue-level blocker/blast-radius questions.
        Report exact numbers returned by the actions. Never invent metrics.
      conversationStarters:
        - "Check sprint health for this project"
        - "What is the blast radius of our top blocked issue?"
        - "Are we ready to ship this sprint?"
      actions:
        - get-sprint-health
        - get-blocked-cascade
  action:
    - key: get-sprint-health
      name: Get Sprint Health
      function: rovo-get-sprint-health
      actionVerb: GET
      description: Computes deterministic 0-100 Sprint Health Score and penalty breakdown for a Jira project.
      inputs:
        projectKey:
          title: Project Key
          type: string
          required: true
          description: Jira project key (e.g. PROJ)
    - key: get-blocked-cascade
      name: Get Blocked Cascade
      function: rovo-get-blocked-cascade
      actionVerb: GET
      description: Traverses Jira issue links to compute downstream blocked-issue blast radius.
      inputs:
        issueKey:
          title: Issue Key
          type: string
          required: true
          description: Jira issue key (e.g. PROJ-104)
  function:
    - key: resolver
      handler: index.handler
    - key: rovo-get-sprint-health
      handler: rovo.getSprintHealthHandler
    - key: rovo-get-blocked-cascade
      handler: rovo.getBlockedCascadeHandler
resources:
  - key: main
    path: src/frontend/index.tsx
permissions:
  scopes:
    - read:jira-work
app:
  runtime:
    name: nodejs20.x
  id: ari:cloud:ecosystem::app/<app-id>
```

---

## 2. Deterministic Risk Scoring Formula

The scoring engine (`src/analytics/riskEngine.ts`) is pure, stateless, and deterministic.

$$\text{SprintHealth} = \max\bigl(0,\; 100 - (P_{\text{wip}} + P_{\text{blocked}} + P_{\text{scope}} + P_{\text{cycle}})\bigr)$$

| Penalty Component | Max Weight | Formula / Rule |
| :--- | :---: | :--- |
| **WIP Overload ($P_{\text{wip}}$)** | `25` | `min(25, max(0, (inProgressCount - wipLimit) * 5))` where `wipLimit = max(3, ceil(activeAssignees * 1.5))` |
| **Blocked / Stale Cascade ($P_{\text{blocked}}$)** | `35` | `min(35, blockedCount * 7 + staleInProgressCount * 4)` (stale = > 3 days without `updated` change) |
| **Scope Creep ($P_{\text{scope}}$)** | `20` | `min(20, addedAfterSprintStartCount * 4)` |
| **Cycle-Time Outliers ($P_{\text{cycle}}$)** | `20` | `min(20, outlierCount * 5)` (in-progress > 2× median sprint issue age) |

### Health Bands
- **80–100:** `HEALTHY` (Green `success` Lozenge)
- **50–79:** `AT RISK` (Yellow `moved` Lozenge)
- **0–49:** `CRITICAL` (Red `removed` Lozenge)

---

## 3. Blocked-Issue Dependency Graph Traversal

`src/analytics/dependencyGraph.ts` builds a directed adjacency list from Jira `issuelinks`:
- Edge `A -> B` exists if `A` has an outward link of type `"Blocks"` pointing to `B` (or `B` has an inward link `"is blocked by"` pointing to `A`).
- **BFS Traversal with `visited` Set:** Starting from any `issueKey`, BFS computes:
  - `directBlocked`: immediate neighbors (depth 1).
  - `transitiveBlocked`: all reachable downstream issues (depth ≥ 1), cycle-safe via `visited`.
  - `maxDepth`: longest shortest-path depth in the cascade.
  - `blastRadiusScore`: `transitiveBlocked.length` (used to rank root blockers).

---

## 4. Rovo Action I/O JSON Schemas

### `get-sprint-health`
- **Input:** `{ "projectKey": "PROJ" }`
- **Output (200):**
```json
{
  "projectKey": "PROJ",
  "sprintName": "Sprint 42",
  "healthScore": 64,
  "status": "AT_RISK",
  "penalties": {
    "wipOverload": 10,
    "blockedCascade": 18,
    "scopeCreep": 8,
    "cycleTimeOutliers": 0
  },
  "topRiskyIssues": [
    { "key": "PROJ-104", "summary": "Auth token refresh", "riskScore": 85, "driver": "Blocks 3 issues; stale 4d" }
  ]
}
```
- **Error / Fallback:** `{ "error": "NO_PROJECT_ACCESS", "message": "Unable to read project PROJ. Verify Jira permissions." }`

### `get-blocked-cascade`
- **Input:** `{ "issueKey": "PROJ-104" }`
- **Output (200):**
```json
{
  "issueKey": "PROJ-104",
  "directBlockedCount": 2,
  "transitiveBlockedCount": 4,
  "maxDepth": 2,
  "downstreamIssues": ["PROJ-108", "PROJ-112", "PROJ-115", "PROJ-119"]
}
```
- **Error / Fallback:** `{ "error": "ISSUE_NOT_FOUND", "message": "Issue PROJ-104 not found or inaccessible." }`

---

## 5. UI Kit 2 (`@forge/react`) Component Hierarchy

- `src/frontend/index.tsx` (detects `extension.type`: `jira:projectPage` vs `jira:issuePanel`)
  - **`ProjectRiskRadar`** (`jira:projectPage`)
    - Header: `Heading`, `Lozenge` (`HEALTHY` / `AT RISK` / `CRITICAL`), `ProgressBar` (0–100)
    - `SectionMessage` (when `CRITICAL` or empty sprint fallback)
    - Penalty Grid: 4 metric cards (`WIP Overload`, `Blocked/Stale`, `Scope Creep`, `Cycle Outliers`)
    - `Tabs`:
      - Tab 1: **Top Risky Issues** → `DynamicTable` (Key, Summary, Status `Lozenge`, Risk Driver)
      - Tab 2: **Blocked Cascades** → `DynamicTable` (Root Blocker, Direct, Transitive Blast Radius)
  - **`IssueRiskPanel`** (`jira:issuePanel`)
    - `Lozenge` (Issue Risk Level) + `SectionMessage` (primary risk explanation)
    - Blast-Radius summary + `DynamicTable` of downstream blocked issues

---

## 6. Unit Test Plan (Vitest) & Live Sandbox Verification

### Vitest Unit Test Plan (`npm test`)
1. `riskEngine.test.ts`:
   - Healthy sprint (0 penalties → score `100`, `HEALTHY`).
   - WIP overload + blocked cascade + scope creep + cycle-time outliers → exact weighted deductions and floor at `0`.
   - Empty sprint / zero assignees edge case.
2. `dependencyGraph.test.ts`:
   - Linear chain (`A -> B -> C`) → `directBlocked = 1`, `transitiveBlocked = 2`, `maxDepth = 2`.
   - Diamond graph & cycle (`A -> B -> A`) → no infinite loop, exact unique downstream count.
3. `rovoHandlers.test.ts`:
   - Valid `projectKey` / `issueKey` returns expected JSON schema.
   - Missing/invalid input returns structured error fallback without throwing.

### Live Jira Cloud Sandbox Verification Checklist
- [ ] `forge lint` passes with zero errors.
- [ ] `forge deploy` succeeds to development environment.
- [ ] `forge install --upgrade` succeeds on Jira Cloud Sandbox with `read:jira-work`.
- [ ] `jira:projectPage` renders Confidence Radar, `ProgressBar`, `Tabs`, and `DynamicTable`.
- [ ] `jira:issuePanel` renders Blast-Radius & Risk Inspector on a linked issue.
- [ ] Rovo Agent **SprintPulse Risk Coach** invokes `get-sprint-health` and `get-blocked-cascade` accurately.
