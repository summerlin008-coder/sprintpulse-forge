import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import {
  generateStandupBrief,
  simulateUnblock,
  type BlockedCascadeResult,
  type SprintAnalyticsReport,
  type SprintIssue,
} from '../analytics';
import { IssueRiskPanel } from './issuePanel';

type ProjectReportResponse = SprintAnalyticsReport & {
  cascades?: BlockedCascadeResult[];
  issues?: SprintIssue[];
};

function healthAppearance(status: SprintAnalyticsReport['healthStatus']): 'success' | 'inprogress' | 'removed' {
  if (status === 'Healthy') return 'success';
  if (status === 'At Risk') return 'inprogress';
  return 'removed';
}

function levelAppearance(level: 'Low' | 'Moderate' | 'High'): 'success' | 'inprogress' | 'removed' {
  if (level === 'Low') return 'success';
  if (level === 'Moderate') return 'inprogress';
  return 'removed';
}

const ProjectRiskRadar: React.FC = () => {
  const [report, setReport] = useState<ProjectReportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forceDemo, setForceDemo] = useState<boolean>(false);
  const [simulatedKeys, setSimulatedKeys] = useState<string[]>([]);
  const [actionStatus, setActionStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [standupBrief, setStandupBrief] = useState<string | null>(null);
  const [rovoOutput, setRovoOutput] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    setError(null);
    invoke<ProjectReportResponse>('getSprintAnalytics', { forceDemo })
      .then((data) => {
        if (mounted) {
          setReport(data);
          setSimulatedKeys([]);
        }
      })
      .catch((err: unknown) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Failed to load SprintPulse analytics.');
        }
      });
    return () => {
      mounted = false;
    };
  }, [forceDemo]);

  const toggleSimulatedKey = (key: string) => {
    setSimulatedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleFlagIssue = async (issueKey: string) => {
    const res = await invoke<{ ok: boolean; demo: boolean; message: string }>(
      'flagHighRiskIssue',
      { issueKey, forceDemo }
    );
    setActionStatus({ ok: res.ok, message: res.message });
  };

  const handleGenerateBrief = () => {
    if (!report) return;
    const sim =
      simulatedKeys.length > 0 && report.issues
        ? simulateUnblock(report.issues, simulatedKeys)
        : null;
    const brief = generateStandupBrief(
      sim ? sim.simulated : report,
      report.cascades ?? [],
      sim
    );
    setStandupBrief(brief);
  };

  const handlePostBriefComment = async () => {
    if (!standupBrief || !report) return;
    const targetKey = report.highRiskIssues[0]?.key ?? 'KAN-101';
    const res = await invoke<{ ok: boolean; demo: boolean; message: string }>(
      'postStandupComment',
      { issueKey: targetKey, brief: standupBrief, forceDemo }
    );
    setActionStatus({ ok: res.ok, message: res.message });
  };

  const handleRunRovoTest = (prompt: string) => {
    if (!report) return;
    const topCascade = report.cascades?.[0];
    const output = JSON.stringify(
      {
        agent: 'SprintPulse Risk Coach',
        prompt,
        actionCalled: 'get-sprint-health',
        result: {
          overallHealth: report.overallHealth,
          healthStatus: report.healthStatus,
          readyToShip: report.overallHealth >= 75,
          topBlocker: topCascade
            ? `${topCascade.issueKey} (${topCascade.transitiveBlocked.length} downstream)`
            : 'None',
          topRecommendation: report.recommendations[0]?.title ?? 'None',
        },
      },
      null,
      2
    );
    setRovoOutput(output);
  };

  if (error) {
    return (
      <SectionMessage appearance="error" title="Unable to load SprintPulse">
        <Text>{error}</Text>
      </SectionMessage>
    );
  }

  if (!report) {
    return (
      <Box padding="space.300">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="medium" />
          <Text>Analyzing sprint risk...</Text>
        </Inline>
      </Box>
    );
  }

  const simulation =
    simulatedKeys.length > 0 && report.issues
      ? simulateUnblock(report.issues, simulatedKeys)
      : null;
  const activeReport = simulation ? simulation.simulated : report;

  const dimensionRows = activeReport.dimensions.map((dim) => ({
    key: dim.id,
    cells: [
      { key: `${dim.id}-label`, content: dim.label },
      {
        key: `${dim.id}-level`,
        content: <Lozenge appearance={levelAppearance(dim.level)}>{dim.level}</Lozenge>,
      },
      { key: `${dim.id}-score`, content: `${dim.score} / 100` },
      { key: `${dim.id}-detail`, content: dim.detail },
    ],
  }));

  return (
    <Box padding="space.200">
      <Stack space="space.250">
        {/* Header & Sprint Health Badge */}
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Heading as="h2">SprintPulse Risk Radar</Heading>
            <Text>
              {activeReport.totalIssues} issues • {activeReport.inProgressCount} in progress • {activeReport.doneCount} done
            </Text>
          </Stack>
          <Inline space="space.100" alignBlock="center">
            <Button
              appearance="subtle"
              onClick={() => setForceDemo((prev) => !prev)}
            >
              {forceDemo ? 'Live Jira Data' : 'Demo Sprint Scenario'}
            </Button>
            <Text>Sprint Health:</Text>
            <Lozenge appearance={healthAppearance(activeReport.healthStatus)} isBold>
              {activeReport.healthStatus} ({activeReport.overallHealth}/100)
            </Lozenge>
          </Inline>
        </Inline>

        {actionStatus && (
          <SectionMessage
            appearance={actionStatus.ok ? 'success' : 'error'}
            title={actionStatus.ok ? 'Jira Write-Back' : 'Action Failed'}
          >
            <Text>{actionStatus.message}</Text>
          </SectionMessage>
        )}

        {simulation && (
          <SectionMessage
            appearance="success"
            title="What-If Unblock Simulator Active"
          >
            <Stack space="space.100">
              <Text>
                Baseline Health: {simulation.baseline.overallHealth}/100 → Simulated Health:{' '}
                {simulation.simulated.overallHealth}/100 (
                {simulation.healthDelta >= 0 ? `+${simulation.healthDelta}` : simulation.healthDelta} pts)
                {simulation.unblockedKeys.length > 0
                  ? ` • Unblocked: ${simulation.unblockedKeys.join(', ')}`
                  : ''}
              </Text>
              <Inline>
                <Button appearance="subtle" onClick={() => setSimulatedKeys([])}>
                  Reset Simulation
                </Button>
              </Inline>
            </Stack>
          </SectionMessage>
        )}

        {report.isDemoData && (
          <SectionMessage appearance="information" title="Demo Dataset Active">
            <Text>
              No active issues were returned for this project, so SprintPulse is displaying a deterministic
              sample sprint to demonstrate risk detection.
            </Text>
          </SectionMessage>
        )}

        {/* Risk Breakdown Table */}
        <Stack space="space.100">
          <Heading as="h3">Risk Breakdown</Heading>
          <DynamicTable
            head={{
              cells: [
                { key: 'dimension', content: 'Dimension' },
                { key: 'level', content: 'Risk Level' },
                { key: 'score', content: 'Risk Score' },
                { key: 'detail', content: 'Signal' },
              ],
            }}
            rows={dimensionRows}
          />
        </Stack>

        {/* High-Risk Issues & What-If Unblock Simulator */}
        <Stack space="space.100">
          <Heading as="h3">What-If Unblock Simulator & High-Risk Issues</Heading>
          {report.highRiskIssues.length === 0 ? (
            <Text>No high-risk issues detected in the current sprint.</Text>
          ) : (
            <Stack space="space.100">
              {report.highRiskIssues.map((issue) => {
                const isSimulated = simulatedKeys.includes(issue.key);
                return (
                  <Box key={issue.key} padding="space.150">
                    <Inline spread="space-between" alignBlock="center">
                      <Stack space="space.050">
                        <Inline space="space.100" alignBlock="center">
                          <Lozenge appearance="moved">{issue.key}</Lozenge>
                          <Text>{issue.summary}</Text>
                        </Inline>
                        <Text>
                          Assignee: {issue.assignee} • Status: {issue.status} • Signals: {issue.reasons.join(', ')}
                        </Text>
                      </Stack>
                      <Inline space="space.100" alignBlock="center">
                        <Badge appearance="important">{issue.riskScore}</Badge>
                        <Button
                          appearance={isSimulated ? 'primary' : 'default'}
                          onClick={() => toggleSimulatedKey(issue.key)}
                        >
                          {isSimulated ? 'Undo Simulation' : 'Simulate Fix'}
                        </Button>
                        <Button
                          appearance="subtle"
                          onClick={() => void handleFlagIssue(issue.key)}
                        >
                          Flag sprint-risk
                        </Button>
                      </Inline>
                    </Inline>
                  </Box>
                );
              })}
            </Stack>
          )}
        </Stack>

        {/* Blocked Cascade Chain View */}
        <Stack space="space.100">
          <Heading as="h3">Blocked-Issue Cascade Chains</Heading>
          {report.cascades && report.cascades.length > 0 ? (
            <DynamicTable
              head={{
                cells: [
                  { key: 'root', content: 'Root Blocker' },
                  { key: 'direct', content: 'Direct' },
                  { key: 'transitive', content: 'Blast Radius' },
                  { key: 'chain', content: 'Downstream Issues' },
                ],
              }}
              rows={report.cascades.map((c) => ({
                key: c.issueKey,
                cells: [
                  { key: `${c.issueKey}-root`, content: <Lozenge appearance="removed">{c.issueKey}</Lozenge> },
                  { key: `${c.issueKey}-direct`, content: `${c.directBlocked.length}` },
                  { key: `${c.issueKey}-total`, content: `${c.transitiveBlocked.length} (depth ${c.maxDepth})` },
                  { key: `${c.issueKey}-chain`, content: c.transitiveBlocked.join(' → ') },
                ],
              }))}
            />
          ) : (
            <Text>No active blocked-issue cascades detected.</Text>
          )}
        </Stack>

        {/* Actionable Recommendations */}
        <Stack space="space.100">
          <Heading as="h3">Actionable Recommendations</Heading>
          {report.recommendations.map((rec) => (
            <SectionMessage
              key={rec.id}
              appearance={rec.priority === 'High' ? 'warning' : 'information'}
              title={`[${rec.priority}] ${rec.title}`}
            >
              <Text>{rec.action}</Text>
            </SectionMessage>
          ))}
        </Stack>

        {/* Daily Standup Risk Brief */}
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Heading as="h3">Daily Standup Risk Brief</Heading>
            <Inline space="space.100">
              <Button appearance="default" onClick={handleGenerateBrief}>
                Generate Standup Brief
              </Button>
              {standupBrief && (
                <Button appearance="subtle" onClick={() => void handlePostBriefComment()}>
                  Post Brief to Top Issue
                </Button>
              )}
            </Inline>
          </Inline>
          {standupBrief && (
            <Box padding="space.150" backgroundColor="color.background.neutral">
              <Text>{standupBrief}</Text>
            </Box>
          )}
        </Stack>

        {/* Rovo Risk Coach Quick Test */}
        <Stack space="space.100">
          <Inline spread="space-between" alignBlock="center">
            <Heading as="h3">Rovo Risk Coach Quick Test</Heading>
            <Button
              appearance="default"
              onClick={() => handleRunRovoTest('Are we ready to ship?')}
            >
              Test: Are we ready to ship?
            </Button>
          </Inline>
          {rovoOutput && (
            <Box padding="space.150" backgroundColor="color.background.neutral">
              <Text>{rovoOutput}</Text>
            </Box>
          )}
        </Stack>
      </Stack>
    </Box>
  );
};

const App: React.FC = () => {
  const [moduleType, setModuleType] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    view
      .getContext()
      .then((ctx) => {
        if (mounted) {
          const ext = ctx?.extension as { type?: string } | undefined;
          setModuleType(ext?.type ?? 'jira:projectPage');
        }
      })
      .catch(() => {
        if (mounted) setModuleType('jira:projectPage');
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (moduleType === null) {
    return (
      <Box padding="space.200">
        <Spinner size="medium" />
      </Box>
    );
  }

  if (moduleType === 'jira:issuePanel') {
    return <IssueRiskPanel />;
  }

  return <ProjectRiskRadar />;
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
