# SprintPulse — Product Requirements Document (PRD)

**Codegeist 2026 Submission**  
**Tracks:** *Apps for Software Teams* (Main Track) & *$2,500 Best Agents* (Bonus Prize)  
**Theme:** *"Build with context. Ship with confidence."*  
**Runtime:** 100% Runs on Atlassian (Forge `nodejs22.x` + UI Kit 2 + Rovo)

---

## 1. Executive Summary & Dual-Prize Strategy

Software teams ship late not because they lack Jira data, but because sprint risk is fragmented across boards, issue links, and stale tickets. **SprintPulse** turns raw Jira sprint telemetry into a deterministic, explainable **Sprint Confidence Score (0–100)** and **Blocked-Issue Blast-Radius Graph**—entirely inside Atlassian Forge with zero external APIs.

### Dual-Prize Alignment
1. **Main Track — Apps for Software Teams:**
   - Delivers immediate, zero-config value on every Jira project (`jira:projectPage`) and issue (`jira:issuePanel`) using native UI Kit 2 (`@forge/react`).
   - Replaces guesswork in daily standups and sprint reviews with deterministic risk scoring, WIP overload detection, and dependency cascade analysis.
2. **Bonus Prize — Best Agents (`rovo:agent` + `rovo:action`):**
   - **SprintPulse Risk Coach** is a native Rovo Agent backed by two deterministic Forge actions (`get-sprint-health` and `get-blocked-cascade`).
   - Engineering Managers and Tech Leads can ask natural-language questions (*"Are we ready to ship Sprint 42?"*, *"What is the blast radius of PROJ-104?"*) and receive grounded, citation-backed answers computed from live Jira data.

---

## 2. Target Personas

| Persona | Primary Goal | Key Pain Point | How SprintPulse Helps |
| :--- | :--- | :--- | :--- |
| **Engineering Manager (EM)** | Predictable delivery & release readiness | Surprised by late-sprint spillover and hidden blockers | Project-level Confidence Radar + Rovo Release Readiness check |
| **Scrum Master / PM** | Unblock the team & protect sprint scope | Manual triage of stale tickets, WIP spikes, and scope creep | Automated penalty breakdown + Top Risky Issues table |
| **Tech Lead** | Understand technical dependencies & blast radius | Hard to see how one blocked ticket stalls downstream work | Issue-level Blast-Radius Inspector + dependency depth traversal |

---

## 3. Core User Journeys

### Journey A: Project-Level Sprint Confidence Radar (`jira:projectPage`)
1. User opens **SprintPulse Risk Radar** from the Jira project sidebar.
2. App fetches active sprint issues (or project fallback if no active sprint) via `@forge/api` (`asUser()`).
3. User sees:
   - **Confidence Score (0–100)** with status `Lozenge` (`HEALTHY` ≥ 80, `AT RISK` 50–79, `CRITICAL` < 50) and `ProgressBar`.
   - **4 Penalty Breakdown Cards**: WIP Overload, Blocked/Stale Cascade, Scope Creep, Cycle-Time Outliers.
   - **Tabbed Views (`Tabs`)**: *Top Risky Issues* (`DynamicTable` with issue key, status, risk score, and primary driver) and *Blocked Cascades* (root blockers and downstream impact count).
4. User clicks any issue key to jump directly to the Jira issue.

### Journey B: Issue-Level Blast-Radius & Risk Inspector (`jira:issuePanel`)
1. User opens a Jira issue and expands the **SprintPulse Issue Risk** panel.
2. App computes the issue's individual risk profile and traverses its `issuelinks` (`blocks` / `is blocked by`) graph.
3. User sees:
   - Issue-level risk `Lozenge` and concise `SectionMessage` explaining *why* the issue is flagged (e.g., *"Stale in In Progress for 5.2 days; blocks 3 downstream issues"*).
   - **Blast Radius**: Direct and transitive count of downstream blocked issues, with clickable keys.

### Journey C: Conversational Release Readiness with Rovo Agent (`rovo:agent`)
1. User opens Rovo Chat in Jira and mentions **SprintPulse Risk Coach**.
2. User asks: *"What's our sprint health for PROJ, and what's blocking release?"*
3. Rovo invokes `get-sprint-health` (and optionally `get-blocked-cascade` for top blockers).
4. Agent responds with a structured, deterministic summary: exact 0–100 score, top penalty drivers, and concrete unblocking recommendations—never hallucinating metrics.

---

## 4. Functional Requirements

- **FR-1 (Sprint & Issue Data Ingestion):** Fetch active sprint issues via Jira Agile/REST v3 APIs using `asUser().requestJira(...)`. Gracefully fall back to recent project issues when no active sprint exists.
- **FR-2 (Deterministic Risk Engine):** Compute a reproducible 0–100 Sprint Health Score from 4 weighted penalty categories (WIP Overload, Blocked/Stale Cascade, Scope Creep, Cycle-Time Outliers).
- **FR-3 (Dependency Graph Traversal):** Build a directed graph from Jira `issuelinks` (`blocks` / `is blocked by`) and compute transitive blast radius with cycle detection.
- **FR-4 (Project Page UI):** Render Confidence Radar, penalty breakdown, and interactive `DynamicTable` in UI Kit 2 (`@forge/react`).
- **FR-5 (Issue Panel UI):** Render issue-specific risk drivers and downstream blast radius in UI Kit 2.
- **FR-6 (Rovo Agent & Actions):** Expose `get-sprint-health` and `get-blocked-cascade` as `rovo:action` modules wired to `rovo:agent` (`SprintPulse Risk Coach`).

---

## 5. Non-Functional Requirements

- **NFR-1 (100% Runs on Atlassian):** Zero external network calls, zero external databases, zero third-party AI keys. All compute runs inside Forge `nodejs22.x`.
- **NFR-2 (Least-Privilege Security):** Request only `read:jira-work` and user-confirmed `write:jira-work` scopes in `manifest.yml`. No `external` egress permissions.
- **NFR-3 (Performance):** Deterministic analytics engine executes in **< 500ms** for typical sprints (up to 200 issues) after Jira API payload retrieval.
- **NFR-4 (Reliability & Graceful Degradation):** Handle empty sprints, missing story points, missing `issuelinks`, and API rate/permission errors with clear `SectionMessage` states and structured Rovo error payloads.

---

## 6. Judging Pillar Acceptance Criteria

| Pillar (Weight) | Acceptance Criteria |
| :--- | :--- |
| **Tech (20%)** | Clean TypeScript architecture, strict `tsc --noEmit`, comprehensive Vitest unit tests for scoring & graph traversal, minimal `read:jira-work` scope, 100% Runs on Atlassian. |
| **Design (20%)** | Native UI Kit 2 (`@forge/react`) using `Lozenge`, `DynamicTable`, `SectionMessage`, `ProgressBar`, `Tabs`. Clear visual hierarchy, zero clutter, scannable in < 5 seconds. |
| **Impact (20%)** | Solves real sprint predictability & blocker visibility pain for EMs, PMs, and Tech Leads with actionable, explainable metrics. |
| **Innovation (20%)** | Combines deterministic graph-based blast-radius analytics with a native Rovo Agent (`SprintPulse Risk Coach`) for conversational release readiness. |
| **Presentation (20%)** | Crisp README, architecture diagram, live Jira Cloud Sandbox verification, and clear demo script showing all 3 user journeys. |
