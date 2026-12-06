# SprintPulse Design System (`DESIGN.md`)

**Benchmark Calibration:**
- **Atlassian Jira Cloud** (`atlassian.com/software/jira`): Enterprise daylight canvas (`#FFFFFF` / `#F7F8FA`), Cobalt primary CTA (`#0C66E4`), crisp slate ink (`#172B4D`), semantic status lozenges.
- **Linear** (`linear.app` + Mobbin benchmark): Disciplined 1px hairline borders, zero drop-shadow card walls, `tabular-nums` numeric alignment, compact 48px navigation bar, monospace issue keys.
- **Sentry** (`sentry.io` + Mobbin benchmark): High-density issue diagnostics rows, underline tab navigation, inline trend/severity micro-bars, fast triage triggers.

---

## 1. Named Color Tokens

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#F7F8FA` | Outer Jira project workspace background |
| `--bg-surface` | `#FFFFFF` | Primary diagnostic panels, tables, and sticky action rail |
| `--bg-well` | `#F1F2F4` | Left Jira navigation rail, recessed filter wells, table headers |
| `--border-hairline` | `#DFE1E6` | 1px structural borders and row dividers (no box shadows) |
| `--ink-primary` | `#172B4D` | Headlines, issue summaries, primary tabular metrics |
| `--ink-secondary` | `#44546F` | Diagnostic descriptions, owner names, axis labels |
| `--ink-muted` | `#626F86` | Timestamps, secondary metadata, muted captions |
| `--accent-primary` | `#0C66E4` | Primary action CTA, active tab underline, selected node ring |
| `--semantic-healthy` | `#1F845A` | Healthy confidence band (`>= 75`), resolved/unblocked delta |
| `--semantic-warning` | `#B65C02` | At-risk band (`45–74`), moderate dimension warning |
| `--semantic-critical` | `#C9372C` | Critical band (`< 45`), blocked cascade root, WIP overload |

Semantic soft fills for status lozenges only:
- Healthy fill `#DCFFF1`, Warning fill `#FFF7D6`, Critical fill `#FFECEB`, Info/Cobalt fill `#E9F2FF`.

---

## 2. Typography

- **UI Sans**: `'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
  - Page Header: `18px / 600` (`letter-spacing: -0.02em`)
  - Section / Tab Label: `13px / 600`
  - Body / Table Cell: `13px / 400–500` (`line-height: 1.45`)
  - Micro Metadata: `12px / 500`
- **Telemetry & IDs**: `'IBM Plex Mono', 'SF Mono', ui-monospace, Menlo, monospace`
  - Mandatory `font-variant-numeric: tabular-nums` on ALL scores, deltas, counts, story points, cycle days, and percentages.

---

## 3. Layout & Responsive Geometry

```
+-----------------------------------------------------------------------------+
| Topbar (48px): SprintPulse Mark | Project Scenario Switcher | Provenance    |
+---------------+-------------------------------------+-----------------------+
| Jira Sidebar  | Main Diagnostic Canvas              | Sticky Simulator Rail |
| (192px)       | minmax(0, 1fr) [min-width: 0]       | (348px)               |
|               |                                     |                       |
| Board         | [Focal] Confidence Score + Penalty  | What-If Simulator     |
| Backlog       | Breakdown Strip (4 Dimensions)      | Policy Sliders        |
| > Risk Radar  | ----------------------------------- | Active Interventions  |
| Issue Panel   | Underline Tabs:                     | Standup Brief &       |
| Rovo Coach    | Risks | Cascade Graph | Telemetry   | Jira Write-Back       |
+---------------+-------------------------------------+-----------------------+
```

- **Grid Overflow Guardrail**: `grid-template-columns: 192px minmax(0, 1fr) 348px` on desktop (`>= 1180px`), `minmax(0, 1fr) 340px` on tablet (`900px–1179px`), single-column stack `< 900px` down to `390×844` mobile with zero horizontal overflow (`scrollWidth <= innerWidth`).
- **Focal Point**: The **Sprint Confidence Strip** (`0–100` score + live What-If delta + stacked penalty attribution bar) anchors visual hierarchy immediately below the `48px` topbar.

---

## 4. Anti-AI-Slop Rules

1. **Zero shadow-walled SaaS cards**: Depth comes strictly from `#F7F8FA` vs `#FFFFFF` vs `#F1F2F4` surface steps and `1px solid #DFE1E6` hairlines.
2. **Zero decorative gradients**: No purple/cyan backdrop blurs or glowing halos.
3. **Zero ALL-CAPS eyebrow clutter**: Section titles use crisp sentence case (`Risk breakdown`, `Blocked cascades`).
4. **Zero `→` button suffixes or literal markdown backticks** in UI copy.
5. **Strict Truthfulness Badges**: Every data view clearly displays `LIVE JIRA CLOUD`, `DETERMINISTIC SIMULATION`, or `JIRA API ERROR` (never hiding failed API calls behind silent mocks).
