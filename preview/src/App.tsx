import React, { useMemo, useRef, useState } from 'react';
import {
  analyzeIssueRisk,
  buildDependencyGraph,
  generateStandupBrief,
  isIssueBlocked,
  isMidSprintAddition,
  simulateIntervention,
  type AnalyticsOptions,
  type RiskDimension,
  type SprintIssue,
} from '@engine/analytics';
import { CycleHistogramSvg } from './components/CycleHistogramSvg';
import { DependencyGraphSvg } from './components/DependencyGraphSvg';
import { JiraIssuePanelCard } from './components/JiraIssuePanelCard';
import { RovoCoachConsole } from './components/RovoCoachConsole';
import { REFERENCE_NOW_ISO, SCENARIOS, type SprintScenario } from './scenarios';

type WorkspaceTab = 'matrix' | 'cascades' | 'telemetry' | 'forge';

function healthLozengeClass(status: 'Healthy' | 'At Risk' | 'Critical'): string {
  if (status === 'Healthy') return 'sp-lozenge--healthy';
  if (status === 'At Risk') return 'sp-lozenge--warning';
  return 'sp-lozenge--critical';
}

function levelLozengeClass(level: 'Low' | 'Moderate' | 'High'): string {
  if (level === 'Low') return 'sp-lozenge--healthy';
  if (level === 'Moderate') return 'sp-lozenge--warning';
  return 'sp-lozenge--critical';
}

const DIM_COLORS: Record<RiskDimension['id'], string> = {
  wip: '#0C66E4',
  staleBlocked: '#C9372C',
  scopeCreep: '#B65C02',
  cycleTime: '#6E5DC6',
};

export const App: React.FC = () => {
  const [scenarioId, setScenarioId] = useState<SprintScenario['id']>('pay-q4');
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('matrix');
  const [dimFilter, setDimFilter] = useState<RiskDimension['id'] | 'all'>('all');
  const [selectedIssueKey, setSelectedIssueKey] = useState<string>('PAY-101');

  // Policy threshold controls
  const [wipLimit, setWipLimit] = useState<number>(2);
  const [staleDays, setStaleDays] = useState<number>(3);
  const [cycleDays, setCycleDays] = useState<number>(5);

  // What-If intervention levers
  const [resolvedKeys, setResolvedKeys] = useState<string[]>([]);
  const [deferredKeys, setDeferredKeys] = useState<string[]>([]);
  const [reassignedKeys, setReassignedKeys] = useState<Record<string, string>>({});
  const [splitKeys, setSplitKeys] = useState<string[]>([]);
  const [injectedIssues, setInjectedIssues] = useState<SprintIssue[]>([]);

  // Retry & write-back feedback
  const [retryCount, setRetryCount] = useState<number>(0);
  const [writeBackMsg, setWriteBackMsg] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);
  const railRef = useRef<HTMLElement | null>(null);

  const scenario = SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
  const baseIssues = useMemo(
    () => [...scenario.issues, ...injectedIssues],
    [scenario.issues, injectedIssues]
  );

  const now = useMemo(
    () => new Date(scenario.referenceDate || REFERENCE_NOW_ISO),
    [scenario.referenceDate]
  );

  const analyticsOptions: AnalyticsOptions = useMemo(
    () => ({
      now,
      wipLimitPerAssignee: wipLimit,
      staleDaysThreshold: staleDays,
      cycleTimeDaysThreshold: cycleDays,
    }),
    [now, wipLimit, staleDays, cycleDays]
  );

  // Unified snapshot across score, risk matrix, cascades, graph, issue panel, Rovo, and brief
  const simulation = useMemo(
    () =>
      simulateIntervention(
        baseIssues,
        {
          resolvedKeys,
          deferredMidSprintKeys: deferredKeys,
          reassignedKeys,
          splitAgingKeys: splitKeys,
        },
        analyticsOptions,
        true
      ),
    [baseIssues, resolvedKeys, deferredKeys, reassignedKeys, splitKeys, analyticsOptions]
  );

  const hasActiveIntervention =
    resolvedKeys.length > 0 ||
    deferredKeys.length > 0 ||
    Object.keys(reassignedKeys).length > 0 ||
    splitKeys.length > 0;

  const activeReport = simulation.simulated;
  const baselineReport = simulation.baseline;
  const simulatedIssues = simulation.simulatedIssues;
  const activeCascades = simulation.simulatedCascades;

  const depGraph = useMemo(() => buildDependencyGraph(simulatedIssues), [simulatedIssues]);

  const effectiveSelectedKey = simulatedIssues.some((i) => i.key === selectedIssueKey)
    ? selectedIssueKey
    : activeReport.allIssueRisks[0]?.key ?? simulatedIssues[0]?.key ?? '';

  const selectedIssueRisk = useMemo(
    () =>
      effectiveSelectedKey
        ? analyzeIssueRisk(effectiveSelectedKey, simulatedIssues, analyticsOptions)
        : null,
    [effectiveSelectedKey, simulatedIssues, analyticsOptions]
  );

  const standupBrief = useMemo(() => {
    if (scenario.isErrorState) return '';
    return generateStandupBrief(
      activeReport,
      activeCascades,
      hasActiveIntervention ? simulation : null,
      { dataLabel: 'DETERMINISTIC SIMULATION' }
    );
  }, [scenario.isErrorState, activeReport, activeCascades, hasActiveIntervention, simulation]);

  const switchScenario = (nextId: SprintScenario['id']) => {
    const next = SCENARIOS.find((s) => s.id === nextId) ?? SCENARIOS[0];
    setScenarioId(nextId);
    setResolvedKeys([]);
    setDeferredKeys([]);
    setReassignedKeys({});
    setSplitKeys([]);
    setInjectedIssues([]);
    setDimFilter('all');
    setWriteBackMsg(null);
    setCopyMsg(null);
    if (next.issues.length > 0) {
      setSelectedIssueKey(next.issues[0].key);
    }
  };

  const resetInterventions = () => {
    setResolvedKeys([]);
    setDeferredKeys([]);
    setReassignedKeys({});
    setSplitKeys([]);
    setInjectedIssues([]);
    setWriteBackMsg(null);
  };

  const toggleResolved = (key: string) => {
    setResolvedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleDeferred = (key: string) => {
    setDeferredKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleSplit = (key: string) => {
    setSplitKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const toggleRebalance = (issueKey: string) => {
    setReassignedKeys((prev) => {
      if (Object.prototype.hasOwnProperty.call(prev, issueKey)) {
        const copy = { ...prev };
        delete copy[issueKey];
        return copy;
      }
      const underloaded =
        baselineReport.assigneeLoads.find(
          (a) => a.assignee !== 'Unassigned' && !a.overloaded && a.inProgressCount < wipLimit
        )?.assignee ?? 'Samira Chen';
      return { ...prev, [issueKey]: underloaded };
    });
  };

  const handleAutoOptimize = () => {
    // 1. Resolve active blockers and blocker chains so downstream tickets genuinely unblock
    const blockerTargets = baseIssues
      .filter(
        (i) =>
          i.statusCategory !== 'Done' &&
          (isIssueBlocked(i) || (i.blocks?.length ?? 0) > 0)
      )
      .map((i) => i.key);
    const resolvedSet = new Set(blockerTargets);

    // 2. Defer non-blocker mid-sprint scope additions back to backlog
    const midSprintNonDone = baseIssues
      .filter(
        (i) =>
          !resolvedSet.has(i.key) &&
          isMidSprintAddition(i) &&
          i.statusCategory !== 'Done'
      )
      .map((i) => i.key);
    const deferredSet = new Set(midSprintNonDone);

    // 3. Split any remaining aging in-progress stories
    const agingActive = baseIssues
      .filter(
        (i) =>
          !deferredSet.has(i.key) &&
          !resolvedSet.has(i.key) &&
          i.statusCategory === 'In Progress' &&
          (now.getTime() - new Date(i.createdAt).getTime()) / 86400000 >= cycleDays
      )
      .map((i) => i.key);

    // 4. Rebalance remaining unassigned or overloaded WIP
    const underloadedPool = baselineReport.assigneeLoads
      .filter((a) => a.assignee !== 'Unassigned' && !a.overloaded)
      .map((a) => a.assignee);
    const targetOwner = underloadedPool[0] ?? 'Marcus Vance';
    const nextReassign: Record<string, string> = {};
    for (const issue of baseIssues) {
      if (
        !deferredSet.has(issue.key) &&
        !resolvedSet.has(issue.key) &&
        issue.statusCategory === 'In Progress' &&
        (!issue.assignee ||
          baselineReport.assigneeLoads.some(
            (a) => a.assignee === issue.assignee && a.overloaded
          ))
      ) {
        nextReassign[issue.key] = targetOwner;
      }
    }

    setResolvedKeys(blockerTargets);
    setDeferredKeys(midSprintNonDone);
    setSplitKeys(agingActive);
    setReassignedKeys(nextReassign);
  };

  const injectBlockedTicket = () => {
    const idx = injectedIssues.length + 1;
    const key = `${scenario.projectKey}-90${idx}`;
    const target = baseIssues.find((i) => i.statusCategory === 'In Progress')?.key;
    const baseMs = now.getTime();
    setInjectedIssues((prev) => [
      ...prev,
      {
        key,
        summary: `Injected upstream blocker #${idx} (SSO cert timeout)`,
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: null,
        priority: 'Highest',
        storyPoints: 5,
        createdAt: new Date(baseMs - 7 * 86400000).toISOString(),
        updatedAt: new Date(baseMs - 5 * 86400000).toISOString(),
        isBlocked: true,
        addedMidSprint: true,
        blocks: target ? [target] : [],
      },
    ]);
    setSelectedIssueKey(key);
  };

  const injectScopeCreepTicket = () => {
    const idx = injectedIssues.length + 1;
    const key = `${scenario.projectKey}-95${idx}`;
    const baseMs = now.getTime();
    setInjectedIssues((prev) => [
      ...prev,
      {
        key,
        summary: `Mid-sprint scope addition #${idx}: export CSV audit log`,
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alex Rivera',
        priority: 'High',
        storyPoints: 5,
        createdAt: new Date(baseMs - 1 * 86400000).toISOString(),
        updatedAt: new Date(baseMs).toISOString(),
        addedMidSprint: true,
      },
    ]);
    setSelectedIssueKey(key);
  };

  const handleCopyBrief = async () => {
    try {
      await navigator.clipboard.writeText(standupBrief);
      setCopyMsg('Standup brief copied to clipboard.');
    } catch {
      setCopyMsg('Standup brief generated below (clipboard unavailable in headless mode).');
    }
  };

  // All non-done simulated issues, plus any intervened issues so users can undo in place
  const simulatedIssueMap = useMemo(
    () => new Map(simulatedIssues.map((i) => [i.key, i])),
    [simulatedIssues]
  );

  const activeRiskMap = useMemo(
    () => new Map(activeReport.allIssueRisks.map((r) => [r.key, r])),
    [activeReport.allIssueRisks]
  );

  const visibleTableIssues = useMemo(() => {
    const resolvedSet = new Set(resolvedKeys);
    const deferredSet = new Set(deferredKeys);
    const list = baseIssues.filter(
      (issue) =>
        issue.statusCategory !== 'Done' ||
        resolvedSet.has(issue.key) ||
        deferredSet.has(issue.key)
    );

    if (dimFilter === 'all') return list;
    if (dimFilter === 'wip') {
      const overloadedNames = new Set(
        activeReport.assigneeLoads.filter((a) => a.overloaded).map((a) => a.assignee)
      );
      return list.filter((i) => {
        const cur = simulatedIssueMap.get(i.key) ?? i;
        return (
          cur.statusCategory !== 'Done' && (!cur.assignee || overloadedNames.has(cur.assignee))
        );
      });
    }
    if (dimFilter === 'staleBlocked') {
      return list.filter((i) => {
        const cur = simulatedIssueMap.get(i.key) ?? i;
        const stale = (now.getTime() - new Date(cur.updatedAt).getTime()) / 86400000 >= staleDays;
        return isIssueBlocked(cur) || (cur.statusCategory === 'In Progress' && stale);
      });
    }
    if (dimFilter === 'scopeCreep') {
      return list.filter((i) => isMidSprintAddition(i));
    }
    return list.filter((i) => {
      const cur = simulatedIssueMap.get(i.key) ?? i;
      const age = (now.getTime() - new Date(cur.createdAt).getTime()) / 86400000;
      return cur.statusCategory === 'In Progress' && age >= cycleDays;
    });
  }, [
    baseIssues,
    resolvedKeys,
    deferredKeys,
    dimFilter,
    activeReport.assigneeLoads,
    simulatedIssueMap,
    now,
    staleDays,
    cycleDays,
  ]);

  const totalWeightedPenalty = activeReport.dimensions.reduce(
    (sum, d) => sum + d.weightedPenalty,
    0
  );

  return (
    <div className="sp-shell">
      {/* Compact 50px Jira Cloud App Topbar */}
      <header className="sp-topbar">
        <div className="sp-brand">
          <div className="sp-brand-mark" aria-hidden="true">
            SP
          </div>
          <span className="sp-brand-title">SprintPulse Risk Radar</span>
          <span className="sp-brand-runtime">Forge nodejs22.x • Runs on Atlassian</span>
        </div>

        <div className="sp-topbar-controls">
          <select
            aria-label="Select Sprint Scenario"
            className="sp-select"
            value={scenarioId}
            onChange={(e) => switchScenario(e.target.value as SprintScenario['id'])}
          >
            {SCENARIOS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <span
            className={`sp-provenance ${
              scenario.isErrorState ? 'sp-provenance--err' : 'sp-provenance--sim'
            }`}
          >
            {scenario.isErrorState ? 'JIRA ERROR 403' : 'SIMULATION'}
          </span>
        </div>
      </header>

      <div className="sp-workspace">
        {/* Left Jira Project Navigation Rail */}
        <aside className="sp-sidebar">
          <div className="sp-project-badge">
            <div className="sp-project-key tabular">{scenario.projectKey} PROJECT</div>
            <div className="sp-project-name">{scenario.sprintName}</div>
          </div>

          <nav className="sp-nav-list" aria-label="Workspace Views">
            <button
              type="button"
              className={`sp-nav-btn ${activeTab === 'matrix' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('matrix')}
            >
              <span>Risk Matrix</span>
              <span className="tabular">{activeReport.allIssueRisks.length}</span>
            </button>
            <button
              type="button"
              className={`sp-nav-btn ${activeTab === 'cascades' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('cascades')}
            >
              <span>Cascades</span>
              <span className="tabular">{activeCascades.length}</span>
            </button>
            <button
              type="button"
              className={`sp-nav-btn ${activeTab === 'telemetry' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('telemetry')}
            >
              <span>Cycle & Scope</span>
              <span className="tabular">{activeReport.cycleTimeStats.agingCount}</span>
            </button>
            <button
              type="button"
              className={`sp-nav-btn ${activeTab === 'forge' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('forge')}
            >
              <span>Issue & Rovo</span>
              <span className="tabular">2</span>
            </button>
          </nav>

          {!scenario.isErrorState && (
            <div className="sp-sidebar-stats">
              <div className="sp-stat-row">
                <span>Health Score</span>
                <strong className="tabular">{activeReport.overallHealth}/100</strong>
              </div>
              <div className="sp-stat-row">
                <span>In Progress</span>
                <strong className="tabular">{activeReport.inProgressCount}</strong>
              </div>
              <div className="sp-stat-row">
                <span>Completed</span>
                <strong className="tabular">
                  {activeReport.scopeStats.donePoints}/{activeReport.scopeStats.totalPoints} pts
                </strong>
              </div>
              <div className="sp-stat-row">
                <span>Mid-Sprint Creep</span>
                <strong className="tabular">{activeReport.scopeStats.scopeCreepPointsPct}%</strong>
              </div>
            </div>
          )}
        </aside>

        {/* Main Diagnostic Canvas */}
        <main className="sp-main">
          {scenario.isErrorState ? (
            <div className="sp-focal-panel">
              <div className="sp-alert sp-alert--error">
                <div style={{ fontWeight: 700, fontSize: '14px' }}>
                  Jira REST API Error ({scenario.errorStatus} Forbidden) — Zero Silent Fallback
                </div>
                <div style={{ fontSize: '13px' }}>{scenario.errorMessage}</div>
                <div style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>
                  SprintPulse never masks failed Jira API responses with synthetic arrays. Inspect
                  scopes in manifest.yml, simulate a sync retry, or explicitly enter deterministic
                  simulation mode. Simulated retries: <span className="tabular">{retryCount}</span>.
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--primary"
                    onClick={() => setRetryCount((c) => c + 1)}
                  >
                    Simulate Retry
                  </button>
                  <button
                    type="button"
                    className="sp-btn"
                    onClick={() => switchScenario('pay-q4')}
                  >
                    Load Deterministic Simulation
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Focal Confidence Strip */}
              <section className="sp-focal-panel" aria-label="Sprint Confidence Summary">
                <div className="sp-focal-head">
                  <div className="sp-focal-title-group">
                    <h1>{scenario.sprintName}</h1>
                    <div className="sp-focal-subtitle">
                      {scenario.subtitle} | {activeReport.totalIssues} issues (
                      {activeReport.doneCount} done, {activeReport.inProgressCount} in progress)
                    </div>
                  </div>

                  <div className="sp-score-cluster">
                    <div>
                      <span className="sp-score-num tabular">{activeReport.overallHealth}</span>
                      <span className="sp-score-denom tabular">/100</span>
                    </div>
                    <span className={`sp-lozenge ${healthLozengeClass(activeReport.healthStatus)}`}>
                      {activeReport.healthStatus}
                    </span>
                    {hasActiveIntervention && (
                      <span
                        className={`sp-delta-chip tabular ${
                          simulation.healthDelta < 0 ? 'sp-delta-chip--neg' : ''
                        }`}
                      >
                        {simulation.healthDelta >= 0
                          ? `+${simulation.healthDelta}`
                          : simulation.healthDelta}{' '}
                        pts
                      </span>
                    )}
                  </div>
                </div>

                {/* Stacked Proportional Penalty Attribution Bar */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '11.5px',
                      color: 'var(--ink-secondary)',
                      marginBottom: '5px',
                    }}
                  >
                    <span>Weighted Penalties</span>
                    <span className="tabular">
                      Total penalty: -{totalWeightedPenalty.toFixed(1)} pts
                    </span>
                  </div>
                  <div className="sp-penalty-track">
                    {activeReport.dimensions.map((dim) => (
                      <div
                        key={dim.id}
                        className="sp-penalty-seg"
                        style={{
                          width: `${Math.max(0, dim.weightedPenalty)}%`,
                          background: DIM_COLORS[dim.id],
                        }}
                        title={`${dim.label}: -${dim.weightedPenalty} pts (weight ${dim.weight})`}
                      />
                    ))}
                  </div>
                </div>

                {/* 4 Clickable Dimension Diagnostic Cards */}
                <div className="sp-dim-grid">
                  {activeReport.dimensions.map((dim) => {
                    const isSelected = dimFilter === dim.id;
                    return (
                      <button
                        key={dim.id}
                        type="button"
                        className={`sp-dim-card ${isSelected ? 'is-selected' : ''}`}
                        onClick={() => {
                          setDimFilter((prev) => (prev === dim.id ? 'all' : dim.id));
                          setActiveTab('matrix');
                        }}
                      >
                        <div className="sp-dim-top">
                          <span className="sp-dim-name">{dim.label}</span>
                          <span className={`sp-lozenge ${levelLozengeClass(dim.level)}`}>
                            {dim.level}
                          </span>
                        </div>
                        <div className="sp-dim-score-row">
                          <span className="sp-dim-score tabular">{dim.score}/100</span>
                          <span className="sp-dim-penalty tabular">-{dim.weightedPenalty} pts</span>
                        </div>
                        <div className="sp-dim-detail">{dim.detail}</div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Mobile Above-the-Fold Quick Simulator Strip */}
              <div className="sp-mobile-sim-bar">
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontSize: '12.5px' }}>What-If:</strong>
                  <span className="tabular" style={{ fontSize: '12.5px' }}>
                    {baselineReport.overallHealth} to {activeReport.overallHealth}/100
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '6px' }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm sp-btn--primary"
                    onClick={handleAutoOptimize}
                  >
                    Auto-Optimize
                  </button>
                  {hasActiveIntervention && (
                    <button
                      type="button"
                      className="sp-btn sp-btn--sm"
                      onClick={resetInterventions}
                    >
                      Reset
                    </button>
                  )}
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    onClick={() => railRef.current?.scrollIntoView({ behavior: 'smooth' })}
                  >
                    Controls
                  </button>
                </div>
              </div>

              {/* Underline Tab Bar */}
              <div className="sp-tabs-bar" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'matrix'}
                  className={`sp-tab-btn ${activeTab === 'matrix' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('matrix')}
                >
                  Risk Matrix
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'cascades'}
                  className={`sp-tab-btn ${activeTab === 'cascades' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('cascades')}
                >
                  Cascades ({activeCascades.length})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'telemetry'}
                  className={`sp-tab-btn ${activeTab === 'telemetry' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('telemetry')}
                >
                  Cycle & Scope
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'forge'}
                  className={`sp-tab-btn ${activeTab === 'forge' ? 'is-active' : ''}`}
                  onClick={() => setActiveTab('forge')}
                >
                  Issue & Rovo
                </button>
              </div>

              {/* Tab 1: High-Risk Issues Matrix & Assignee WIP */}
              {activeTab === 'matrix' && (
                <>
                  <div className="sp-card">
                    <div className="sp-card-header">
                      <h2 className="sp-card-title">
                        Active Sprint Issues & What-If Interventions ({visibleTableIssues.length})
                      </h2>
                      <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                        {(
                          [
                            ['all', 'All Active'],
                            ['staleBlocked', 'Blocked / Stale'],
                            ['wip', 'WIP Overload'],
                            ['scopeCreep', 'Mid-Sprint'],
                            ['cycleTime', 'Aging'],
                          ] as const
                        ).map(([id, label]) => (
                          <button
                            key={id}
                            type="button"
                            className={`sp-btn sp-btn--sm ${
                              dimFilter === id ? 'sp-btn--primary' : ''
                            }`}
                            onClick={() => setDimFilter(id)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sp-table-wrap">
                      <table className="sp-table">
                        <thead>
                          <tr>
                            <th>Key</th>
                            <th>Issue & Live Drivers</th>
                            <th>Owner</th>
                            <th>Age</th>
                            <th>Risk</th>
                            <th>Simulate</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visibleTableIssues.map((baseIssue) => {
                            const isResolved = resolvedKeys.includes(baseIssue.key);
                            const isDeferred = deferredKeys.includes(baseIssue.key);
                            const isReassigned = Object.prototype.hasOwnProperty.call(
                              reassignedKeys,
                              baseIssue.key
                            );
                            const isSplit = splitKeys.includes(baseIssue.key);

                            const curIssue = simulatedIssueMap.get(baseIssue.key) ?? baseIssue;
                            const liveRisk = activeRiskMap.get(baseIssue.key);
                            const score =
                              isResolved || isDeferred ? 0 : liveRisk?.riskScore ?? 0;

                            const ageDays = Math.max(
                              0,
                              Math.round(
                                (now.getTime() - new Date(curIssue.createdAt).getTime()) / 86400000
                              )
                            );
                            const isSelected = effectiveSelectedKey === baseIssue.key;

                            const drivers = isDeferred
                              ? ['Deferred from sprint scope']
                              : isResolved
                              ? ['Simulated Done (unblocks downstream)']
                              : liveRisk?.reasons ?? [curIssue.status];

                            return (
                              <tr key={baseIssue.key} className={isSelected ? 'is-selected' : ''}>
                                <td>
                                  <button
                                    type="button"
                                    className="sp-issue-key-btn"
                                    onClick={() => setSelectedIssueKey(baseIssue.key)}
                                  >
                                    {baseIssue.key}
                                  </button>
                                </td>
                                <td>
                                  <div style={{ fontWeight: 500, color: 'var(--ink-primary)' }}>
                                    {baseIssue.summary}
                                  </div>
                                  <div className="sp-driver-list">
                                    {drivers.map((reason) => (
                                      <span key={reason} className="sp-driver-tag">
                                        {reason}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                                <td style={{ whiteSpace: 'nowrap', color: 'var(--ink-secondary)' }}>
                                  {curIssue.assignee ?? 'Unassigned'}
                                </td>
                                <td className="tabular" style={{ whiteSpace: 'nowrap' }}>
                                  {ageDays}d
                                </td>
                                <td>
                                  <span
                                    className={`sp-lozenge tabular ${
                                      isResolved || isDeferred
                                        ? 'sp-lozenge--healthy'
                                        : score >= 65
                                        ? 'sp-lozenge--critical'
                                        : score >= 35
                                        ? 'sp-lozenge--warning'
                                        : 'sp-lozenge--neutral'
                                    }`}
                                  >
                                    {score}
                                  </span>
                                </td>
                                <td>
                                  <div style={{ display: 'flex', gap: '4px', flexWrap: 'wrap' }}>
                                    {!isDeferred && (
                                      <button
                                        type="button"
                                        className={`sp-btn sp-btn--sm ${
                                          isResolved ? 'sp-btn--active' : ''
                                        }`}
                                        onClick={() => toggleResolved(baseIssue.key)}
                                      >
                                        {isResolved ? 'Undo Done' : 'Resolve'}
                                      </button>
                                    )}
                                    {isMidSprintAddition(baseIssue) && !isResolved && (
                                      <button
                                        type="button"
                                        className={`sp-btn sp-btn--sm ${
                                          isDeferred ? 'sp-btn--active' : ''
                                        }`}
                                        onClick={() => toggleDeferred(baseIssue.key)}
                                      >
                                        {isDeferred ? 'Undo Defer' : 'Defer'}
                                      </button>
                                    )}
                                    {!isResolved &&
                                      !isDeferred &&
                                      curIssue.statusCategory === 'In Progress' && (
                                        <>
                                          <button
                                            type="button"
                                            className={`sp-btn sp-btn--sm ${
                                              isReassigned ? 'sp-btn--active' : ''
                                            }`}
                                            onClick={() => toggleRebalance(baseIssue.key)}
                                          >
                                            {isReassigned ? 'Rebalanced' : 'Reassign'}
                                          </button>
                                          {(ageDays >= cycleDays || isSplit) && (
                                            <button
                                              type="button"
                                              className={`sp-btn sp-btn--sm ${
                                                isSplit ? 'sp-btn--active' : ''
                                              }`}
                                              onClick={() => toggleSplit(baseIssue.key)}
                                            >
                                              {isSplit ? 'Undo Split' : 'Split'}
                                            </button>
                                          )}
                                        </>
                                      )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Engineer WIP Load Distribution */}
                  <div className="sp-card">
                    <div className="sp-card-header">
                      <h2 className="sp-card-title">
                        Assignee WIP Distribution (Limit: {wipLimit} / engineer)
                      </h2>
                    </div>
                    <div className="sp-table-wrap">
                      <table className="sp-table">
                        <thead>
                          <tr>
                            <th>Engineer</th>
                            <th>In Progress</th>
                            <th>WIP Load</th>
                            <th>WIP Story Points</th>
                            <th>Done</th>
                            <th>Status</th>
                          </tr>
                        </thead>
                        <tbody>
                          {activeReport.assigneeLoads.map((row) => {
                            const pct = Math.min(
                              100,
                              Math.round((row.inProgressCount / Math.max(wipLimit + 2, 4)) * 100)
                            );
                            return (
                              <tr key={row.assignee}>
                                <td style={{ fontWeight: 600 }}>{row.assignee}</td>
                                <td className="tabular">{row.inProgressCount}</td>
                                <td>
                                  <div className="sp-wip-bar-track">
                                    <div
                                      className="sp-wip-bar-fill"
                                      style={{
                                        width: `${pct}%`,
                                        background: row.overloaded ? '#C9372C' : '#0C66E4',
                                      }}
                                    />
                                  </div>
                                </td>
                                <td className="tabular">{row.wipPoints} pts</td>
                                <td className="tabular">{row.doneCount}</td>
                                <td>
                                  {row.assignee === 'Unassigned' && row.inProgressCount > 0 ? (
                                    <span className="sp-lozenge sp-lozenge--warning">
                                      Unassigned WIP
                                    </span>
                                  ) : row.overloaded ? (
                                    <span className="sp-lozenge sp-lozenge--critical">
                                      Overloaded
                                    </span>
                                  ) : (
                                    <span className="sp-lozenge sp-lozenge--healthy">
                                      Balanced
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {/* Tab 2: Blocked Cascade Graph & Table */}
              {activeTab === 'cascades' && (
                <>
                  <div className="sp-card">
                    <div className="sp-card-header">
                      <h2 className="sp-card-title">
                        Blocked-Issue Dependency Cascade DAG (Cycle-Safe BFS)
                      </h2>
                      <span
                        className="tabular"
                        style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}
                      >
                        Shortest-Path Max Depth: {depGraph.maxChainDepth} | Cycles:{' '}
                        {depGraph.cycleNodes.length}
                      </span>
                    </div>
                    <DependencyGraphSvg
                      graph={depGraph}
                      selectedKey={effectiveSelectedKey}
                      resolvedKeys={resolvedKeys}
                      onSelectIssue={setSelectedIssueKey}
                      onToggleResolve={toggleResolved}
                    />
                  </div>

                  <div className="sp-card">
                    <div className="sp-card-header">
                      <h2 className="sp-card-title">Blast-Radius Cascade Breakdown</h2>
                    </div>
                    <div className="sp-table-wrap">
                      {activeCascades.length === 0 ? (
                        <div style={{ padding: '16px', color: 'var(--ink-secondary)' }}>
                          All active blocker cascades are resolved in this snapshot.
                        </div>
                      ) : (
                        <table className="sp-table">
                          <thead>
                            <tr>
                              <th>Root Issue</th>
                              <th>Direct</th>
                              <th>Blast Radius</th>
                              <th>Downstream Issues</th>
                              <th>Action</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activeCascades.map((c) => {
                              const isResolved = resolvedKeys.includes(c.issueKey);
                              return (
                                <tr key={c.issueKey}>
                                  <td>
                                    <button
                                      type="button"
                                      className="sp-issue-key-btn"
                                      onClick={() => setSelectedIssueKey(c.issueKey)}
                                    >
                                      {c.issueKey}
                                    </button>
                                  </td>
                                  <td className="tabular">{c.directBlocked.length}</td>
                                  <td className="tabular">
                                    {c.transitiveBlocked.length} downstream (depth {c.maxDepth})
                                  </td>
                                  <td className="tabular">{c.transitiveBlocked.join(', ')}</td>
                                  <td>
                                    <button
                                      type="button"
                                      className={`sp-btn sp-btn--sm ${
                                        isResolved ? 'sp-btn--active' : 'sp-btn--primary'
                                      }`}
                                      onClick={() => toggleResolved(c.issueKey)}
                                    >
                                      {isResolved ? 'Undo Unblock' : 'Simulate Unblock'}
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </div>
                  </div>
                </>
              )}

              {/* Tab 3: Cycle & Scope Telemetry + Recommendations */}
              {activeTab === 'telemetry' && (
                <>
                  <CycleHistogramSvg
                    cycleTimeStats={activeReport.cycleTimeStats}
                    scopeStats={activeReport.scopeStats}
                  />

                  <div className="sp-card">
                    <div className="sp-card-header">
                      <h2 className="sp-card-title">Actionable Recommendations</h2>
                    </div>
                    <div
                      style={{
                        padding: '14px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '10px',
                      }}
                    >
                      {activeReport.recommendations.map((rec) => (
                        <div
                          key={rec.id}
                          style={{
                            border: '1px solid var(--border-hairline)',
                            borderRadius: '6px',
                            padding: '10px 12px',
                            background: 'var(--bg-canvas)',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '8px',
                              marginBottom: '4px',
                            }}
                          >
                            <span
                              className={`sp-lozenge ${
                                rec.priority === 'High'
                                  ? 'sp-lozenge--critical'
                                  : rec.priority === 'Medium'
                                  ? 'sp-lozenge--warning'
                                  : 'sp-lozenge--healthy'
                              }`}
                            >
                              {rec.priority}
                            </span>
                            <strong style={{ fontSize: '13px' }}>{rec.title}</strong>
                          </div>
                          <div style={{ fontSize: '12.5px', color: 'var(--ink-secondary)' }}>
                            {rec.action}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Tab 4: Forge Issue Panel & Rovo Risk Coach */}
              {activeTab === 'forge' && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
                    gap: '14px',
                  }}
                >
                  <JiraIssuePanelCard
                    issueRisk={selectedIssueRisk}
                    availableKeys={simulatedIssues.map((i) => i.key)}
                    onSelectIssue={setSelectedIssueKey}
                  />
                  <RovoCoachConsole
                    projectKey={scenario.projectKey}
                    sprintName={scenario.sprintName}
                    report={activeReport}
                    issues={simulatedIssues}
                    selectedIssueKey={effectiveSelectedKey}
                  />
                </div>
              )}
            </>
          )}
        </main>

        {/* Sticky Right Simulator & Standup Brief Rail */}
        <aside ref={railRef} className="sp-rail" aria-label="What-If Sprint Simulator">
          {scenario.isErrorState ? (
            <div className="sp-rail-section">
              <h2 className="sp-rail-heading">Telemetry Unavailable</h2>
              <div className="sp-alert sp-alert--error">
                <div style={{ fontWeight: 600, fontSize: '12.5px' }}>
                  No Sprint Score Generated (HTTP {scenario.errorStatus})
                </div>
                <div style={{ fontSize: '12px' }}>
                  Simulator and Standup Brief export stay locked while Jira sync is failing so no
                  fabricated 100/Healthy telemetry can be exported.
                </div>
              </div>
              <button
                type="button"
                className="sp-btn sp-btn--primary"
                onClick={() => switchScenario('pay-q4')}
              >
                Switch to Simulation Dataset
              </button>
            </div>
          ) : (
            <>
              <div className="sp-rail-section">
                <h2 className="sp-rail-heading">
                  <span>What-If Sprint Simulator</span>
                  {hasActiveIntervention && (
                    <button
                      type="button"
                      className="sp-btn sp-btn--sm"
                      onClick={resetInterventions}
                    >
                      Reset
                    </button>
                  )}
                </h2>

                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}
                >
                  <div>
                    <div style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>Baseline</div>
                    <div className="tabular" style={{ fontSize: '18px', fontWeight: 600 }}>
                      {baselineReport.overallHealth}/100
                    </div>
                  </div>
                  <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>to</div>
                  <div style={{ textAlign: 'right' }}>
                    <div style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>Simulated</div>
                    <div
                      className="tabular"
                      style={{
                        fontSize: '18px',
                        fontWeight: 700,
                        color:
                          activeReport.overallHealth >= 75
                            ? 'var(--semantic-healthy)'
                            : activeReport.overallHealth >= 45
                            ? 'var(--semantic-warning)'
                            : 'var(--semantic-critical)',
                      }}
                    >
                      {activeReport.overallHealth}/100
                    </div>
                  </div>
                </div>

                {simulation.unblockedKeys.length > 0 && (
                  <div
                    style={{
                      fontSize: '11.5px',
                      color: 'var(--semantic-healthy)',
                      fontWeight: 600,
                    }}
                  >
                    Cascade unblocked: {simulation.unblockedKeys.join(', ')}
                  </div>
                )}

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--primary"
                    style={{ flex: 1 }}
                    onClick={handleAutoOptimize}
                  >
                    Auto-Optimize Sprint
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    style={{ flex: 1 }}
                    onClick={injectBlockedTicket}
                  >
                    + Inject Blocker
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    style={{ flex: 1 }}
                    onClick={injectScopeCreepTicket}
                  >
                    + Inject Scope Creep
                  </button>
                </div>
              </div>

              <div className="sp-rail-section">
                <h2 className="sp-rail-heading">Policy Thresholds</h2>
                <label className="sp-slider-row">
                  <span className="sp-slider-label">
                    <span>WIP Limit / Engineer</span>
                    <strong className="tabular">{wipLimit}</strong>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    value={wipLimit}
                    onChange={(e) => setWipLimit(Number(e.target.value))}
                  />
                </label>

                <label className="sp-slider-row">
                  <span className="sp-slider-label">
                    <span>Stale In-Progress Days</span>
                    <strong className="tabular">{staleDays}d</strong>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={7}
                    value={staleDays}
                    onChange={(e) => setStaleDays(Number(e.target.value))}
                  />
                </label>

                <label className="sp-slider-row">
                  <span className="sp-slider-label">
                    <span>Cycle-Time Proxy Target</span>
                    <strong className="tabular">{cycleDays}d</strong>
                  </span>
                  <input
                    type="range"
                    min={2}
                    max={10}
                    value={cycleDays}
                    onChange={(e) => setCycleDays(Number(e.target.value))}
                  />
                </label>
              </div>

              <div className="sp-rail-section">
                <h2 className="sp-rail-heading">
                  <span>Daily Standup Brief & Write-Back</span>
                </h2>
                <pre className="sp-brief-box">{standupBrief}</pre>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    onClick={() => void handleCopyBrief()}
                  >
                    Copy Brief
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    disabled={!effectiveSelectedKey}
                    onClick={() =>
                      setWriteBackMsg(
                        `Simulated Jira write-back: added label sprint-risk to ${effectiveSelectedKey}`
                      )
                    }
                  >
                    Flag {effectiveSelectedKey}
                  </button>
                  <button
                    type="button"
                    className="sp-btn sp-btn--sm"
                    disabled={!effectiveSelectedKey}
                    onClick={() =>
                      setWriteBackMsg(
                        `Simulated Jira write-back: posted Daily Standup Risk Brief comment to ${effectiveSelectedKey}`
                      )
                    }
                  >
                    Post Comment
                  </button>
                </div>
                {(copyMsg || writeBackMsg) && (
                  <div
                    style={{ fontSize: '11.5px', color: 'var(--accent-primary)', fontWeight: 500 }}
                  >
                    {writeBackMsg ?? copyMsg}
                  </div>
                )}
              </div>
            </>
          )}
        </aside>
      </div>
    </div>
  );
};
