import React, { useState } from 'react';
import {
  computeBlockedCascade,
  type SprintAnalyticsReport,
  type SprintIssue,
} from '@engine/analytics';
import {
  formatBlockedCascadeResponse,
  formatSprintHealthResponse,
} from '@engine/rovoFormat';

interface RovoCoachConsoleProps {
  projectKey: string;
  sprintName: string;
  report: SprintAnalyticsReport;
  issues: SprintIssue[];
  selectedIssueKey: string;
}

export const RovoCoachConsole: React.FC<RovoCoachConsoleProps> = ({
  projectKey,
  sprintName,
  report,
  issues,
  selectedIssueKey,
}) => {
  const [activeQuery, setActiveQuery] = useState<'health' | 'cascade' | 'ship'>('health');

  const topBlockerKey =
    issues.find((i) => (i.blocks?.length ?? 0) > 0)?.key ?? selectedIssueKey;

  const buildPayload = () => {
    if (activeQuery === 'cascade') {
      const cascade = computeBlockedCascade(topBlockerKey, issues);
      return {
        agent: 'SprintPulse Risk Coach (rovo:agent)',
        actionInvoked: 'get-blocked-cascade',
        input: { issueKey: topBlockerKey },
        output: formatBlockedCascadeResponse({
          cascade,
          dataSource: 'deterministic_simulation',
          isDemoData: true,
          rootInAnalyzedScope: issues.some((i) => i.key === topBlockerKey),
        }),
      };
    }

    const health = formatSprintHealthResponse({
      projectKey,
      dataSource: issues.length === 0 ? 'jira_empty' : 'deterministic_simulation',
      sprintName,
      report,
    });

    if (activeQuery === 'ship') {
      const score = health.healthScore ?? 0;
      return {
        agent: 'SprintPulse Risk Coach (rovo:agent)',
        actionInvoked: 'get-sprint-health',
        input: { projectKey },
        coachVerdict:
          health.healthScore === null
            ? 'NO ACTIVE ISSUES — Populate sprint before scoring readiness.'
            : score >= 75
            ? `READY TO SHIP (${score}/100 HEALTHY). Continue WIP discipline.`
            : `HOLD RELEASE (${score}/100 ${health.status}). Resolve ${health.topRiskyIssues?.[0]?.key ?? 'top blockers'} first.`,
        output: health,
      };
    }

    return {
      agent: 'SprintPulse Risk Coach (rovo:agent)',
      actionInvoked: 'get-sprint-health',
      input: { projectKey },
      output: health,
    };
  };

  const payload = buildPayload();

  return (
    <div className="sp-card">
      <div className="sp-card-header">
        <div>
          <span style={{ fontSize: '11px', color: 'var(--ink-muted)', display: 'block' }}>
            Forge modules: rovo:agent + action (deterministic JSON grounded)
          </span>
          <h3 className="sp-card-title">SprintPulse Risk Coach Console</h3>
        </div>
      </div>

      <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          <button
            type="button"
            className={`sp-btn sp-btn--sm ${activeQuery === 'health' ? 'sp-btn--primary' : ''}`}
            onClick={() => setActiveQuery('health')}
          >
            Check sprint health for {projectKey}
          </button>
          <button
            type="button"
            className={`sp-btn sp-btn--sm ${activeQuery === 'cascade' ? 'sp-btn--primary' : ''}`}
            onClick={() => setActiveQuery('cascade')}
          >
            Blast radius of {topBlockerKey}
          </button>
          <button
            type="button"
            className={`sp-btn sp-btn--sm ${activeQuery === 'ship' ? 'sp-btn--primary' : ''}`}
            onClick={() => setActiveQuery('ship')}
          >
            Are we ready to ship?
          </button>
        </div>

        <pre
          className="sp-brief-box"
          style={{ maxHeight: '280px', margin: 0, background: '#f8f9fb' }}
        >
          {JSON.stringify(payload, null, 2)}
        </pre>
      </div>
    </div>
  );
};
