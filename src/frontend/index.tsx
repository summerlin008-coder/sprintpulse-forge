import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  CodeBlock,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Tab,
  TabList,
  TabPanel,
  Tabs,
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

type DataSource =
  | 'jira_active_sprint'
  | 'jira_multi_sprint'
  | 'jira_project_fallback'
  | 'jira_empty'
  | 'demo_dataset'
  | 'jira_error';

type ProjectReportResponse = SprintAnalyticsReport & {
  projectKey?: string;
  dataSource?: DataSource;
  isPartial?: boolean;
  storyPointsAvailable?: boolean;
  sprintName?: string;
  sprintNames?: string[];
  fallbackReason?: string;
  error?: { code: string; status?: number; message: string };
  cascades?: BlockedCascadeResult[];
  issues?: SprintIssue[];
};

function healthAppearance(
  status: SprintAnalyticsReport['healthStatus']
): 'success' | 'inprogress' | 'removed' {
  if (status === 'Healthy') return 'success';
  if (status === 'At Risk') return 'inprogress';
  return 'removed';
}

function progressAppearance(
  status: SprintAnalyticsReport['healthStatus']
): 'success' | 'default' {
  return status === 'Healthy' ? 'success' : 'default';
}

function levelAppearance(level: 'Low' | 'Moderate' | 'High'): 'success' | 'inprogress' | 'removed' {
  if (level === 'Low') return 'success';
  if (level === 'Moderate') return 'inprogress';
  return 'removed';
}

function dataSourceBadge(report: ProjectReportResponse): {
  label: string;
  appearance: 'success' | 'inprogress' | 'moved' | 'removed';
} {
  if (report.isDemoData || report.dataSource === 'demo_dataset') {
    return { label: 'DEMO SCENARIO', appearance: 'moved' };
  }
  if (report.dataSource === 'jira_multi_sprint') {
    return {
      label: report.isPartial ? 'MULTI-SPRINT (PARTIAL)' : 'LIVE MULTI-SPRINT',
      appearance: 'inprogress',
    };
  }
  if (report.dataSource === 'jira_project_fallback') {
    return {
      label: report.isPartial ? 'PROJECT SAMPLE (PARTIAL)' : 'LIVE PROJECT SAMPLE',
      appearance: 'inprogress',
    };
  }
  if (report.isPartial) {
    return { label: 'LIVE SPRINT (PARTIAL)', appearance: 'inprogress' };
  }
  return { label: 'LIVE ACTIVE SPRINT', appearance: 'success' };
}

const ProjectRiskRadar: React.FC = () => {
  const [report, setReport] = useState<ProjectReportResponse | null>(null);
  const [invokeError, setInvokeError] = useState<string | null>(null);
  const [forceDemo, setForceDemo] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(true);
  const [simulatedKeys, setSimulatedKeys] = useState<string[]>([]);
  const [selectedCommentTarget, setSelectedCommentTarget] = useState<string | null>(null);
  const [writePending, setWritePending] = useState<boolean>(false);
  const [actionStatus, setActionStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [standupBrief, setStandupBrief] = useState<string | null>(null);
  const [rovoOutput, setRovoOutput] = useState<string | null>(null);
  const [rovoLoading, setRovoLoading] = useState<boolean>(false);
  const loadEpochRef = useRef<number>(0);

  const loadAnalytics = useCallback(() => {
    loadEpochRef.current += 1;
    setStandupBrief(null);
    setSelectedCommentTarget(null);
    setRovoOutput(null);
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let mounted = true;
    const myEpoch = ++loadEpochRef.current;
    setInvokeError(null);
    setIsRefreshing(true);
    setStandupBrief(null);
    setSelectedCommentTarget(null);
    setRovoOutput(null);

    invoke<ProjectReportResponse>('getSprintAnalytics', { forceDemo })
      .then((data) => {
        if (mounted && loadEpochRef.current === myEpoch) {
          setReport(data);
          setSimulatedKeys([]);
          setSelectedCommentTarget(null);
          setStandupBrief(null);
          setRovoOutput(null);
        }
      })
      .catch((err: unknown) => {
        if (mounted && loadEpochRef.current === myEpoch) {
          setInvokeError(
            err instanceof Error ? err.message : 'Failed to load SprintPulse analytics.'
          );
        }
      })
      .finally(() => {
        if (mounted && loadEpochRef.current === myEpoch) setIsRefreshing(false);
      });
    return () => {
      mounted = false;
    };
  }, [forceDemo, reloadNonce]);

  const toggleSimulatedKey = (key: string) => {
    setSimulatedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
    setStandupBrief(null);
  };

  const handleFlagIssue = async (issueKey: string) => {
    setWritePending(true);
    try {
      const res = await invoke<{ ok: boolean; demo: boolean; message: string }>(
        'flagHighRiskIssue',
        { issueKey, forceDemo: forceDemo || Boolean(report?.isDemoData) }
      );
      setActionStatus({ ok: res.ok, message: res.message });
    } finally {
      setWritePending(false);
    }
  };

  const simulation =
    report && simulatedKeys.length > 0 && report.issues
      ? simulateUnblock(report.issues, simulatedKeys, new Date(), report.isDemoData)
      : null;

  const activeReport = simulation ? simulation.simulated : report;
  const activeCascades = simulation
    ? simulation.simulatedCascades
    : report?.cascades ?? [];

  const handleGenerateBrief = () => {
    if (!activeReport || !report) return;
    const badgeInfo = dataSourceBadge(report);
    const brief = generateStandupBrief(activeReport, activeCascades, simulation, {
      dataLabel: badgeInfo.label,
      isPartial: report.isPartial,
      fallbackReason: report.fallbackReason,
    });
    setStandupBrief(brief);
  };

  const handlePostBriefComment = async () => {
    if (!standupBrief || !selectedCommentTarget) return;
    setWritePending(true);
    try {
      const res = await invoke<{ ok: boolean; demo: boolean; message: string }>(
        'postStandupComment',
        {
          issueKey: selectedCommentTarget,
          brief: standupBrief,
          forceDemo: forceDemo || Boolean(report?.isDemoData),
        }
      );
      setActionStatus({ ok: res.ok, message: res.message });
    } finally {
      setWritePending(false);
    }
  };

  const handleRunRovoAction = async (
    action: 'get-sprint-health' | 'get-blocked-cascade',
    issueKey?: string
  ) => {
    const startEpoch = loadEpochRef.current;
    setRovoLoading(true);
    try {
      const response = await invoke('runRovoDiagnostic', {
        action,
        issueKey,
        forceDemo: forceDemo || Boolean(report?.isDemoData),
      });
      if (loadEpochRef.current === startEpoch) {
        setRovoOutput(JSON.stringify(response, null, 2));
      }
    } catch (err: unknown) {
      if (loadEpochRef.current === startEpoch) {
        setRovoOutput(
          JSON.stringify(
            {
              error: 'ROVO_INVOKE_FAILED',
              message: err instanceof Error ? err.message : 'Unable to execute Rovo diagnostic.',
            },
            null,
            2
          )
        );
      }
    } finally {
      if (loadEpochRef.current === startEpoch) {
        setRovoLoading(false);
      }
    }
  };

  if (invokeError) {
    return (
      <SectionMessage appearance="error" title="Unable to load SprintPulse">
        <Stack space="space.100">
          <Text>{invokeError}</Text>
          <Inline space="space.100">
            <Button appearance="default" onClick={loadAnalytics}>
              Retry Jira Sync
            </Button>
            <Button appearance="subtle" onClick={() => setForceDemo(true)}>
              Load Demo Sprint Scenario
            </Button>
          </Inline>
        </Stack>
      </SectionMessage>
    );
  }

  if (!report || !activeReport) {
    return (
      <Box padding="space.300">
        <Inline space="space.150" alignBlock="center">
          <Spinner size="medium" />
          <Text>Analyzing sprint risk...</Text>
        </Inline>
      </Box>
    );
  }

  if (report.dataSource === 'jira_error' && report.error) {
    return (
      <Box padding="space.200">
        <SectionMessage appearance="error" title={`Jira API Error (${report.error.code})`}>
          <Stack space="space.100">
            <Text>{report.error.message}</Text>
            <Inline space="space.100">
              <Button appearance="default" onClick={loadAnalytics}>
                Retry Jira Sync
              </Button>
              <Button appearance="subtle" onClick={() => setForceDemo(true)}>
                Load Demo Sprint Scenario
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      </Box>
    );
  }

  if (report.dataSource === 'jira_empty' && report.totalIssues === 0) {
    return (
      <Box padding="space.200">
        <SectionMessage appearance="information" title="No Active Issues Found">
          <Stack space="space.100">
            <Text>
              Jira returned 0 issues for project {report.projectKey ?? 'this project'}. Populate an
              active sprint or inspect the deterministic demo scenario.
            </Text>
            <Inline space="space.100">
              <Button appearance="default" onClick={() => setForceDemo(true)}>
                Load Demo Sprint Scenario
              </Button>
              <Button appearance="subtle" onClick={loadAnalytics}>
                Refresh Jira Query
              </Button>
            </Inline>
          </Stack>
        </SectionMessage>
      </Box>
    );
  }

  const badge = dataSourceBadge(report);

  const dimensionRows = activeReport.dimensions.map((dim) => ({
    key: dim.id,
    cells: [
      { key: `${dim.id}-label`, content: dim.label },
      {
        key: `${dim.id}-level`,
        content: <Lozenge appearance={levelAppearance(dim.level)}>{dim.level}</Lozenge>,
      },
      { key: `${dim.id}-score`, content: `${dim.score} / 100` },
      { key: `${dim.id}-penalty`, content: `-${dim.weightedPenalty} pts` },
      { key: `${dim.id}-detail`, content: dim.detail },
    ],
  }));

  const assigneeRows = activeReport.assigneeLoads.map((entry) => ({
    key: entry.assignee,
    cells: [
      { key: `${entry.assignee}-name`, content: entry.assignee },
      { key: `${entry.assignee}-wip`, content: `${entry.inProgressCount}` },
      {
        key: `${entry.assignee}-pts`,
        content: report.storyPointsAvailable === false ? 'N/A' : `${entry.wipPoints} pts`,
      },
      { key: `${entry.assignee}-done`, content: `${entry.doneCount}` },
      {
        key: `${entry.assignee}-status`,
        content: entry.overloaded ? (
          <Lozenge appearance="removed">Overloaded</Lozenge>
        ) : (
          <Lozenge appearance="success">Balanced</Lozenge>
        ),
      },
    ],
  }));

  const issueSelectOptions = (report.issues ?? []).map((issue) => ({
    label: `${issue.key} — ${issue.summary.slice(0, 48)}`,
    value: issue.key,
  }));

  const selectedIssueObj = (report.issues ?? []).find((i) => i.key === selectedCommentTarget);
  const topBlockerKey = activeCascades[0]?.issueKey ?? activeReport.highRiskIssues[0]?.key;

  return (
    <Box padding="space.200">
      <Stack space="space.250">
        {/* Header & Sprint Health Score */}
        <Inline spread="space-between" alignBlock="center">
          <Stack space="space.050">
            <Inline space="space.100" alignBlock="center">
              <Heading as="h2">SprintPulse Risk Radar</Heading>
              <Lozenge appearance={badge.appearance}>{badge.label}</Lozenge>
            </Inline>
            <Text>
              {activeReport.totalIssues} issues | {activeReport.inProgressCount} in progress |{' '}
              {activeReport.doneCount} done |{' '}
              {report.storyPointsAvailable === false
                ? 'story points unavailable'
                : `${activeReport.scopeStats.donePoints}/${activeReport.scopeStats.totalPoints} pts completed`}
            </Text>
          </Stack>
          <Inline space="space.100" alignBlock="center">
            <Button appearance="subtle" onClick={() => setForceDemo((prev) => !prev)}>
              {forceDemo ? 'Switch to Live Jira Data' : 'Load Demo Scenario'}
            </Button>
            <Lozenge appearance={healthAppearance(activeReport.healthStatus)} isBold>
              {activeReport.healthStatus} ({activeReport.overallHealth}/100)
            </Lozenge>
          </Inline>
        </Inline>

        <ProgressBar
          appearance={progressAppearance(activeReport.healthStatus)}
          ariaLabel="Sprint Health Score"
          value={activeReport.overallHealth / 100}
        />

        {(report.fallbackReason || report.isPartial) && !report.isDemoData && (
          <SectionMessage appearance="warning" title="Scope & Coverage Notice">
            <Text>
              {[
                report.fallbackReason,
                report.isPartial
                  ? `Analysis covers the first ${report.totalIssues} issues (pagination cap reached).`
                  : null,
              ]
                .filter(Boolean)
                .join(' ')}
            </Text>
          </SectionMessage>
        )}

        {actionStatus && (
          <SectionMessage
            appearance={actionStatus.ok ? 'success' : 'error'}
            title={actionStatus.ok ? 'Jira Write-Back' : 'Action Failed'}
          >
            <Text>{actionStatus.message}</Text>
          </SectionMessage>
        )}

        {simulation && (
          <SectionMessage appearance="success" title="What-If Unblock Simulator Active">
            <Stack space="space.100">
              <Text>
                Baseline Health: {simulation.baseline.overallHealth}/100 to Simulated Health:{' '}
                {simulation.simulated.overallHealth}/100 (
                {simulation.healthDelta >= 0 ? `+${simulation.healthDelta}` : simulation.healthDelta}{' '}
                pts)
                {simulation.unblockedKeys.length > 0
                  ? ` | Unblocked: ${simulation.unblockedKeys.join(', ')}`
                  : ''}
              </Text>
              <Inline>
                <Button
                  appearance="subtle"
                  onClick={() => {
                    setSimulatedKeys([]);
                    setStandupBrief(null);
                  }}
                >
                  Reset Simulation
                </Button>
              </Inline>
            </Stack>
          </SectionMessage>
        )}

        {report.isDemoData && (
          <SectionMessage appearance="information" title="Deterministic Demo Dataset Active">
            <Text>
              Displaying deterministic sample sprint telemetry so you can test WIP overload,
              blocked cascades, and What-If unblocking without modifying live Jira tickets.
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
                { key: 'penalty', content: 'Penalty' },
                { key: 'detail', content: 'Signal' },
              ],
            }}
            rows={dimensionRows}
          />
        </Stack>

        <Tabs id="sprintpulse-main-tabs">
          <TabList>
            <Tab>High-Risk Issues & WIP</Tab>
            <Tab>Blocked Cascades</Tab>
            <Tab>Standup & Rovo Coach</Tab>
          </TabList>

          <TabPanel>
            <Stack space="space.200">
              <Stack space="space.100">
                <Heading as="h3">What-If Unblock Simulator & High-Risk Issues</Heading>
                {report.allIssueRisks.length === 0 ? (
                  <Text>No active issues detected in the current sprint.</Text>
                ) : (
                  <Stack space="space.100">
                    {report.allIssueRisks.map((baseIssue) => {
                      const isSimulated = simulatedKeys.includes(baseIssue.key);
                      const liveIssue = activeReport.allIssueRisks.find(
                        (item) => item.key === baseIssue.key
                      );
                      const displayScore = isSimulated ? 0 : liveIssue?.riskScore ?? baseIssue.riskScore;
                      const displayReasons = isSimulated
                        ? ['Simulated Done (unblocks downstream)']
                        : liveIssue?.reasons ?? baseIssue.reasons;
                      return (
                        <Box key={baseIssue.key} padding="space.150">
                          <Inline spread="space-between" alignBlock="center">
                            <Stack space="space.050">
                              <Inline space="space.100" alignBlock="center">
                                <Lozenge appearance="moved">{baseIssue.key}</Lozenge>
                                <Text>{baseIssue.summary}</Text>
                              </Inline>
                              <Text>
                                Assignee: {baseIssue.assignee} | Status:{' '}
                                {isSimulated ? 'Done (Simulated)' : liveIssue?.status ?? baseIssue.status}{' '}
                                | Age Proxy: {baseIssue.ageDays}d | Drivers:{' '}
                                {displayReasons.join(', ')}
                              </Text>
                            </Stack>
                            <Inline space="space.100" alignBlock="center">
                              <Badge appearance={isSimulated ? 'added' : 'important'}>
                                {displayScore}
                              </Badge>
                              <Button
                                appearance={isSimulated ? 'primary' : 'default'}
                                onClick={() => toggleSimulatedKey(baseIssue.key)}
                              >
                                {isSimulated ? 'Undo Simulation' : 'Simulate Fix'}
                              </Button>
                              <Button
                                appearance="subtle"
                                isDisabled={writePending}
                                onClick={() => void handleFlagIssue(baseIssue.key)}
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

              <Stack space="space.100">
                <Heading as="h3">Assignee WIP Distribution</Heading>
                <DynamicTable
                  head={{
                    cells: [
                      { key: 'assignee', content: 'Engineer' },
                      { key: 'wip', content: 'In Progress' },
                      { key: 'pts', content: 'WIP Points' },
                      { key: 'done', content: 'Done' },
                      { key: 'status', content: 'Load Status' },
                    ],
                  }}
                  rows={assigneeRows}
                />
              </Stack>
            </Stack>
          </TabPanel>

          <TabPanel>
            <Stack space="space.150">
              <Heading as="h3">Blocked-Issue Cascade Chains</Heading>
              {activeCascades.length > 0 ? (
                <DynamicTable
                  head={{
                    cells: [
                      { key: 'root', content: 'Root Blocker' },
                      { key: 'direct', content: 'Direct' },
                      { key: 'transitive', content: 'Blast Radius' },
                      { key: 'chain', content: 'Downstream Issues' },
                    ],
                  }}
                  rows={activeCascades.map((c) => ({
                    key: c.issueKey,
                    cells: [
                      {
                        key: `${c.issueKey}-root`,
                        content: <Lozenge appearance="removed">{c.issueKey}</Lozenge>,
                      },
                      { key: `${c.issueKey}-direct`, content: `${c.directBlocked.length}` },
                      {
                        key: `${c.issueKey}-total`,
                        content: `${c.transitiveBlocked.length} (depth ${c.maxDepth})`,
                      },
                      { key: `${c.issueKey}-chain`, content: c.transitiveBlocked.join(', ') },
                    ],
                  }))}
                />
              ) : (
                <Text>No active blocked-issue cascades detected.</Text>
              )}

              <Heading as="h3">Actionable Recommendations</Heading>
              {activeReport.recommendations.map((rec) => (
                <SectionMessage
                  key={rec.id}
                  appearance={rec.priority === 'High' ? 'warning' : 'information'}
                  title={`[${rec.priority}] ${rec.title}`}
                >
                  <Text>{rec.action}</Text>
                </SectionMessage>
              ))}
            </Stack>
          </TabPanel>

          <TabPanel>
            <Stack space="space.200">
              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h3">Daily Standup Risk Brief</Heading>
                  <Button appearance="default" onClick={handleGenerateBrief}>
                    Generate Standup Brief
                  </Button>
                </Inline>

                {standupBrief && (
                  <Stack space="space.100">
                    <CodeBlock language="text" text={standupBrief} />
                    <Inline space="space.150" alignBlock="center">
                      <Box xcss={{ minWidth: '280px' }}>
                        <Select
                          inputId="standup-target-issue"
                          placeholder="Select verified target issue..."
                          options={issueSelectOptions}
                          value={
                            issueSelectOptions.find((o) => o.value === selectedCommentTarget) ?? null
                          }
                          onChange={(opt: { value?: string } | null) =>
                            setSelectedCommentTarget(opt?.value ?? null)
                          }
                        />
                      </Box>
                      <Button
                        appearance="primary"
                        isDisabled={isRefreshing || !selectedCommentTarget || writePending}
                        onClick={() => void handlePostBriefComment()}
                      >
                        {writePending
                          ? 'Posting...'
                          : selectedCommentTarget
                          ? `Post Brief to ${selectedCommentTarget}`
                          : 'Select Target Issue First'}
                      </Button>
                    </Inline>
                    {selectedIssueObj && (
                      <Text>
                        Destination: {selectedIssueObj.key} ({selectedIssueObj.summary})
                        {simulation ? ' — includes simulated What-If forecast' : ''}
                      </Text>
                    )}
                  </Stack>
                )}
              </Stack>

              <Stack space="space.100">
                <Inline spread="space-between" alignBlock="center">
                  <Heading as="h3">Rovo Risk Coach Diagnostics</Heading>
                  <Inline space="space.100">
                    <Button
                      appearance="default"
                      isDisabled={rovoLoading}
                      onClick={() => void handleRunRovoAction('get-sprint-health')}
                    >
                      Run get-sprint-health
                    </Button>
                    {topBlockerKey && (
                      <Button
                        appearance="subtle"
                        isDisabled={rovoLoading}
                        onClick={() =>
                          void handleRunRovoAction('get-blocked-cascade', topBlockerKey)
                        }
                      >
                        Run get-blocked-cascade ({topBlockerKey})
                      </Button>
                    )}
                  </Inline>
                </Inline>
                {rovoOutput && <CodeBlock language="json" text={rovoOutput} />}
              </Stack>
            </Stack>
          </TabPanel>
        </Tabs>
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
