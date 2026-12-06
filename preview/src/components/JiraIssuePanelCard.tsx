import React from 'react';
import type { IssueRiskReport } from '@engine/analytics';

interface JiraIssuePanelCardProps {
  issueRisk: IssueRiskReport | null;
  availableKeys: string[];
  onSelectIssue: (key: string) => void;
}

export const JiraIssuePanelCard: React.FC<JiraIssuePanelCardProps> = ({
  issueRisk,
  availableKeys,
  onSelectIssue,
}) => {
  if (!issueRisk) {
    return (
      <div className="sp-card" style={{ padding: '16px' }}>
        <h3 className="sp-card-title">Forge jira:issuePanel Preview</h3>
        <p style={{ color: 'var(--ink-secondary)', marginTop: '6px' }}>
          Select an issue key to inspect its individual risk drivers and downstream blast radius.
        </p>
      </div>
    );
  }

  const levelClass =
    issueRisk.riskLevel === 'High'
      ? 'sp-lozenge--critical'
      : issueRisk.riskLevel === 'Moderate'
      ? 'sp-lozenge--warning'
      : 'sp-lozenge--healthy';

  return (
    <div className="sp-card">
      <div className="sp-card-header">
        <div>
          <span style={{ fontSize: '11px', color: 'var(--ink-muted)', display: 'block' }}>
            Forge module: jira:issuePanel (native UI Kit 2)
          </span>
          <h3 className="sp-card-title">SprintPulse Issue Risk — {issueRisk.issueKey}</h3>
        </div>
        <select
          aria-label="Inspect Jira issue key"
          className="sp-select"
          value={issueRisk.issueKey}
          onChange={(e) => onSelectIssue(e.target.value)}
        >
          {availableKeys.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>

      <div style={{ padding: '14px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <div style={{ fontWeight: 600, fontSize: '13.5px' }}>{issueRisk.summary}</div>
          <span className={`sp-lozenge ${levelClass} tabular`}>
            {issueRisk.riskLevel} ({issueRisk.riskScore}/100)
          </span>
        </div>

        <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--ink-secondary)' }}>
          <span>
            Assignee: <strong style={{ color: 'var(--ink-primary)' }}>{issueRisk.assignee}</strong>
          </span>
          <span>
            Status: <strong style={{ color: 'var(--ink-primary)' }}>{issueRisk.status}</strong>
          </span>
          <span>
            Blast Radius:{' '}
            <strong className="tabular" style={{ color: 'var(--semantic-critical)' }}>
              {issueRisk.cascade.blastRadiusScore}
            </strong>
          </span>
          <span>
            Max Depth:{' '}
            <strong className="tabular" style={{ color: 'var(--ink-primary)' }}>
              {issueRisk.cascade.maxDepth}
            </strong>
          </span>
        </div>

        <div className="sp-alert sp-alert--info">
          <div style={{ fontWeight: 600, fontSize: '12px' }}>Risk Drivers</div>
          <div style={{ fontSize: '12px' }}>{issueRisk.reasons.join(' | ')}</div>
        </div>

        <div>
          <div style={{ fontWeight: 600, fontSize: '12px', marginBottom: '6px' }}>
            Downstream Blocked Issues
          </div>
          {issueRisk.cascade.transitiveBlocked.length === 0 ? (
            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
              No downstream issues are blocked by this ticket.
            </div>
          ) : (
            <table className="sp-table">
              <thead>
                <tr>
                  <th>Issue Key</th>
                  <th>Cascade Hop</th>
                </tr>
              </thead>
              <tbody>
                {issueRisk.cascade.transitiveBlocked.map((key) => {
                  const isDirect = issueRisk.cascade.directBlocked.includes(key);
                  return (
                    <tr key={key}>
                      <td className="tabular" style={{ fontWeight: 600 }}>
                        <button
                          type="button"
                          className="sp-issue-key-btn"
                          onClick={() => onSelectIssue(key)}
                        >
                          {key}
                        </button>
                      </td>
                      <td>
                        <span
                          className={`sp-lozenge ${
                            isDirect ? 'sp-lozenge--critical' : 'sp-lozenge--warning'
                          }`}
                        >
                          {isDirect ? 'Direct' : 'Transitive'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
