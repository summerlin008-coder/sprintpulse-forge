# SprintPulse — Deterministic Jira Sprint Risk Radar

Built for the **Codegeist 2026 Hackathon** (**Runs on Atlassian**).

SprintPulse is a 100% deterministic, zero-external-API Atlassian Forge app for Jira. It analyzes active project issues directly inside Atlassian's runtime and surfaces early sprint delivery risks:

- **WIP Overload Score**: Detects overloaded assignees and unassigned work-in-progress.
- **Stale / Blocked Issue Risk**: Flags blocked tickets and in-progress issues with no recent updates.
- **Scope Creep Ratio**: Measures mid-sprint issue additions against total sprint scope.
- **Cycle-Time Risk**: Identifies aging in-progress work exceeding target thresholds.
- **Overall Sprint Health (0–100)** + **Actionable Recommendations**.

## Architecture

- `manifest.yml` — Forge app manifest defining `jira:projectPage` ("SprintPulse Risk Radar"), `jira:issuePanel` ("SprintPulse Issue Risk"), `function` resolver, and minimal `read:jira-work` scope.
- `src/analytics.ts` — Pure deterministic risk analytics engine (`analyzeSprint`).
- `src/analytics.test.ts` — Vitest unit test suite covering empty sprints, healthy sprints, WIP overload, stale/blocked issues, and scope creep.
- `src/index.ts` — Forge backend resolver calling Jira REST API v3 via `@forge/api` (`asUser().requestJira(...)`), with a graceful demo dataset fallback when a project has 0 issues.
- `src/frontend/index.tsx` — Forge UI Kit (`@forge/react`) frontend rendering the Sprint Health badge, Risk Breakdown table, High-Risk Issues list, and Actionable Recommendations.

## Local Development & Testing

```bash
npm install
npm test
npx tsc --noEmit
```

## Deploying with Atlassian Forge CLI

1. Log in to Forge:
   ```bash
   forge login
   ```
2. Register the app (updates `app.id` in `manifest.yml`):
   ```bash
   forge register
   ```
3. Deploy to your Forge environment:
   ```bash
   forge deploy
   ```
4. Install on your Jira Cloud site:
   ```bash
   forge install
   ```

## Rovo Agent (`SprintPulse Risk Coach`)

SprintPulse includes a native `rovo:agent` (**SprintPulse Risk Coach**) wired to two deterministic Forge `action` modules:
- `get-sprint-health` (`rovo.getSprintHealthHandler`): Computes the 0–100 Sprint Health Score, penalty breakdown, and top risky issues for a given `projectKey`.
- `get-blocked-cascade` (`rovo.getBlockedCascadeHandler`): Traverses Jira `issuelinks` (`Blocks` / `is blocked by`) with cycle-safe BFS to compute downstream blast radius for a given `issueKey`.

## Forge Deploy Instructions

```bash
npm install
npm test
npx tsc --noEmit
forge lint
forge deploy
forge install --upgrade
```
