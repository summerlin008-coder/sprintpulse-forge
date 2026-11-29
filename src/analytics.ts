export type StatusCategory = 'To Do' | 'In Progress' | 'Done';

export interface SprintIssue {
  key: string;
  summary: string;
  status: string;
  statusCategory: StatusCategory;
  assignee: string | null;
  priority: string;
  storyPoints: number;
  createdAt: string;
  updatedAt: string;
  /** Optional flag or label indicating the issue is blocked */
  isBlocked?: boolean;
  /** Optional flag indicating the issue was added after sprint start */
  addedMidSprint?: boolean;
  /** Optional sprint start ISO timestamp for scope-creep detection */
  sprintStartAt?: string;
  /** Optional list of issue keys that this issue blocks (outward "Blocks" links) */
  blocks?: string[];
  /** Optional list of issue keys that block this issue (inward "is blocked by" links) */
  isBlockedBy?: string[];
}

export interface RiskDimension {
  id: 'wip' | 'staleBlocked' | 'scopeCreep' | 'cycleTime';
  label: string;
  score: number; // 0 (no risk) to 100 (critical risk)
  level: 'Low' | 'Moderate' | 'High';
  detail: string;
}

export interface HighRiskIssue {
  key: string;
  summary: string;
  status: string;
  assignee: string;
  riskScore: number;
  reasons: string[];
}

export interface Recommendation {
  id: string;
  priority: 'High' | 'Medium' | 'Low';
  title: string;
  action: string;
}

export interface SprintAnalyticsReport {
  overallHealth: number; // 0 to 100 (100 = healthiest)
  healthStatus: 'Healthy' | 'At Risk' | 'Critical';
  totalIssues: number;
  inProgressCount: number;
  doneCount: number;
  dimensions: RiskDimension[];
  highRiskIssues: HighRiskIssue[];
  recommendations: Recommendation[];
  isDemoData: boolean;
  generatedAt: string;
}

export interface AnalyticsOptions {
  /** Reference timestamp for deterministic calculations (defaults to now) */
  now?: Date;
  /** Max recommended WIP per active assignee before overload kicks in (default: 2) */
  wipLimitPerAssignee?: number;
  /** Days without update before an In Progress issue is considered stale (default: 3) */
  staleDaysThreshold?: number;
  /** Expected cycle-time threshold in days for In Progress items (default: 5) */
  cycleTimeDaysThreshold?: number;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function toLevel(score: number): 'Low' | 'Moderate' | 'High' {
  if (score >= 65) return 'High';
  if (score >= 35) return 'Moderate';
  return 'Low';
}

function daysBetween(isoDate: string, now: Date): number {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) return 0;
  return Math.max(0, (now.getTime() - parsed.getTime()) / MS_PER_DAY);
}

/**
 * Computes deterministic SprintPulse risk analytics for a set of Jira issues.
 * Zero external APIs or LLM calls — 100% Runs on Atlassian.
 */
export function analyzeSprint(
  issues: SprintIssue[],
  options: AnalyticsOptions = {},
  isDemoData = false
): SprintAnalyticsReport {
  const now = options.now ?? new Date();
  const wipLimitPerAssignee = options.wipLimitPerAssignee ?? 2;
  const staleDaysThreshold = options.staleDaysThreshold ?? 3;
  const cycleTimeDaysThreshold = options.cycleTimeDaysThreshold ?? 5;

  const totalIssues = issues.length;
  if (totalIssues === 0) {
    return {
      overallHealth: 100,
      healthStatus: 'Healthy',
      totalIssues: 0,
      inProgressCount: 0,
      doneCount: 0,
      dimensions: [
        { id: 'wip', label: 'WIP Overload', score: 0, level: 'Low', detail: 'No active issues.' },
        { id: 'staleBlocked', label: 'Stale / Blocked', score: 0, level: 'Low', detail: 'No stale or blocked issues.' },
        { id: 'scopeCreep', label: 'Scope Creep', score: 0, level: 'Low', detail: 'No mid-sprint additions.' },
        { id: 'cycleTime', label: 'Cycle-Time Risk', score: 0, level: 'Low', detail: 'No aging in-progress work.' },
      ],
      highRiskIssues: [],
      recommendations: [
        {
          id: 'empty-sprint',
          priority: 'Low',
          title: 'Add issues to your active sprint',
          action: 'Populate the sprint backlog to begin tracking WIP, cycle time, and scope creep.',
        },
      ],
      isDemoData,
      generatedAt: now.toISOString(),
    };
  }

  const inProgressIssues = issues.filter((i) => i.statusCategory === 'In Progress');
  const doneIssues = issues.filter((i) => i.statusCategory === 'Done');
  const activeIssues = issues.filter((i) => i.statusCategory !== 'Done');

  // 1. WIP Overload Score
  const assigneeWip = new Map<string, number>();
  let unassignedWip = 0;
  for (const issue of inProgressIssues) {
    if (!issue.assignee) {
      unassignedWip += 1;
    } else {
      assigneeWip.set(issue.assignee, (assigneeWip.get(issue.assignee) ?? 0) + 1);
    }
  }
  const overloadedAssignees = Array.from(assigneeWip.values()).filter(
    (count) => count > wipLimitPerAssignee
  ).length;
  const maxWipForOne = Math.max(0, ...Array.from(assigneeWip.values()));
  const activeAssignees = Math.max(1, assigneeWip.size);
  const wipRatio = inProgressIssues.length / (activeAssignees * wipLimitPerAssignee);
  const wipScore = clamp(
    (wipRatio > 1 ? (wipRatio - 1) * 55 : 0) +
      overloadedAssignees * 15 +
      unassignedWip * 12 +
      (maxWipForOne > wipLimitPerAssignee + 1 ? 15 : 0)
  );

  // 2. Stale / Blocked Issue Risk
  let staleCount = 0;
  let blockedCount = 0;
  for (const issue of activeIssues) {
    const daysSinceUpdate = daysBetween(issue.updatedAt, now);
    const isStale = issue.statusCategory === 'In Progress' && daysSinceUpdate >= staleDaysThreshold;
    const blocked =
      Boolean(issue.isBlocked) ||
      issue.status.toLowerCase().includes('block') ||
      issue.summary.toLowerCase().includes('blocked');
    if (isStale) staleCount += 1;
    if (blocked) blockedCount += 1;
  }
  const staleBlockedRatio = (staleCount + blockedCount * 1.4) / Math.max(1, activeIssues.length);
  const staleBlockedScore = clamp(staleBlockedRatio * 85);

  // 3. Scope Creep Ratio
  const midSprintCount = issues.filter((issue) => {
    if (issue.addedMidSprint) return true;
    if (issue.sprintStartAt) {
      return new Date(issue.createdAt).getTime() > new Date(issue.sprintStartAt).getTime();
    }
    return false;
  }).length;
  const scopeCreepPct = (midSprintCount / totalIssues) * 100;
  const scopeCreepScore = clamp(scopeCreepPct * 1.8);

  // 4. Cycle-Time Risk
  let agingInProgressCount = 0;
  let maxAgeDays = 0;
  for (const issue of inProgressIssues) {
    const ageDays = daysBetween(issue.createdAt, now);
    if (ageDays > maxAgeDays) maxAgeDays = ageDays;
    if (ageDays >= cycleTimeDaysThreshold) {
      agingInProgressCount += 1;
    }
  }
  const agingRatio = agingInProgressCount / Math.max(1, inProgressIssues.length);
  const cycleTimeScore = clamp(
    agingRatio * 75 + (maxAgeDays > cycleTimeDaysThreshold * 2 ? 20 : 0)
  );

  const dimensions: RiskDimension[] = [
    {
      id: 'wip',
      label: 'WIP Overload',
      score: wipScore,
      level: toLevel(wipScore),
      detail: `${inProgressIssues.length} in progress across ${assigneeWip.size} assignee(s)${
        unassignedWip > 0 ? ` (${unassignedWip} unassigned)` : ''
      }.`,
    },
    {
      id: 'staleBlocked',
      label: 'Stale / Blocked',
      score: staleBlockedScore,
      level: toLevel(staleBlockedScore),
      detail: `${blockedCount} blocked, ${staleCount} stale (>${staleDaysThreshold}d without update).`,
    },
    {
      id: 'scopeCreep',
      label: 'Scope Creep',
      score: scopeCreepScore,
      level: toLevel(scopeCreepScore),
      detail: `${midSprintCount} of ${totalIssues} issues added mid-sprint (${Math.round(scopeCreepPct)}%).`,
    },
    {
      id: 'cycleTime',
      label: 'Cycle-Time Risk',
      score: cycleTimeScore,
      level: toLevel(cycleTimeScore),
      detail: `${agingInProgressCount} in-progress issue(s) aging >= ${cycleTimeDaysThreshold}d (max ${Math.round(
        maxAgeDays
      )}d).`,
    },
  ];

  // Weighted overall health (100 = healthiest)
  const weightedRisk =
    wipScore * 0.28 +
    staleBlockedScore * 0.32 +
    scopeCreepScore * 0.2 +
    cycleTimeScore * 0.2;
  const overallHealth = clamp(100 - weightedRisk);
  const healthStatus: 'Healthy' | 'At Risk' | 'Critical' =
    overallHealth >= 75 ? 'Healthy' : overallHealth >= 45 ? 'At Risk' : 'Critical';

  // Per-issue risk scoring
  const highRiskIssues: HighRiskIssue[] = activeIssues
    .map((issue) => {
      const reasons: string[] = [];
      let score = 0;

      const blocked =
        Boolean(issue.isBlocked) ||
        issue.status.toLowerCase().includes('block') ||
        issue.summary.toLowerCase().includes('blocked');
      if (blocked) {
        score += 40;
        reasons.push('Blocked');
      }

      const daysSinceUpdate = daysBetween(issue.updatedAt, now);
      if (issue.statusCategory === 'In Progress' && daysSinceUpdate >= staleDaysThreshold) {
        score += 25;
        reasons.push(`Stale (${Math.round(daysSinceUpdate)}d since update)`);
      }

      const ageDays = daysBetween(issue.createdAt, now);
      if (issue.statusCategory === 'In Progress' && ageDays >= cycleTimeDaysThreshold) {
        score += 20;
        reasons.push(`Aging (${Math.round(ageDays)}d old)`);
      }

      if (issue.statusCategory === 'In Progress' && !issue.assignee) {
        score += 15;
        reasons.push('Unassigned WIP');
      }

      if (issue.addedMidSprint) {
        score += 10;
        reasons.push('Added mid-sprint');
      }

      if (['Highest', 'High', 'Critical', 'Blocker'].includes(issue.priority)) {
        score += 10;
        reasons.push(`${issue.priority} priority`);
      }

      return {
        key: issue.key,
        summary: issue.summary,
        status: issue.status,
        assignee: issue.assignee ?? 'Unassigned',
        riskScore: clamp(score),
        reasons,
      };
    })
    .filter((item) => item.riskScore >= 20)
    .sort((a, b) => b.riskScore - a.riskScore)
    .slice(0, 8);

  // Actionable recommendations
  const recommendations: Recommendation[] = [];
  if (wipScore >= 40) {
    recommendations.push({
      id: 'rec-wip',
      priority: wipScore >= 65 ? 'High' : 'Medium',
      title: 'Enforce WIP limits & swarm on active tickets',
      action: `Pause pulling new "To Do" items. ${inProgressIssues.length} items are in progress; focus on closing existing work first.`,
    });
  }
  if (staleBlockedScore >= 35) {
    recommendations.push({
      id: 'rec-stale-blocked',
      priority: 'High',
      title: 'Unblock & triage stale issues in daily standup',
      action: `${blockedCount} blocked and ${staleCount} stale issue(s) need immediate owner check-ins or dependency escalation.`,
    });
  }
  if (scopeCreepScore >= 35) {
    recommendations.push({
      id: 'rec-scope',
      priority: 'Medium',
      title: 'Protect sprint scope from mid-sprint additions',
      action: `${midSprintCount} issue(s) entered mid-sprint. Trade out equivalent story points before accepting new scope.`,
    });
  }
  if (cycleTimeScore >= 40) {
    recommendations.push({
      id: 'rec-cycle',
      priority: 'Medium',
      title: 'Split aging in-progress stories',
      action: `${agingInProgressCount} issue(s) have exceeded ${cycleTimeDaysThreshold} days. Break large tickets into smaller deliverable subtasks.`,
    });
  }
  if (recommendations.length === 0) {
    recommendations.push({
      id: 'rec-healthy',
      priority: 'Low',
      title: 'Sprint execution is on track',
      action: 'Maintain current WIP discipline and continue daily blocker checks.',
    });
  }

  return {
    overallHealth,
    healthStatus,
    totalIssues,
    inProgressCount: inProgressIssues.length,
    doneCount: doneIssues.length,
    dimensions,
    highRiskIssues,
    recommendations,
    isDemoData,
    generatedAt: now.toISOString(),
  };
}

export interface BlockedCascadeResult {
  issueKey: string;
  directBlocked: string[];
  transitiveBlocked: string[];
  maxDepth: number;
  blastRadiusScore: number;
}

export interface IssueRiskReport {
  issueKey: string;
  summary: string;
  status: string;
  assignee: string;
  riskScore: number;
  riskLevel: 'Low' | 'Moderate' | 'High';
  reasons: string[];
  cascade: BlockedCascadeResult;
}

/**
 * Cycle-safe BFS traversal of blocked-issue dependency graph.
 * Builds directed edges A -> B where A blocks B (from A.blocks or B.isBlockedBy).
 */
export function computeBlockedCascade(
  rootIssueKey: string,
  issues: SprintIssue[]
): BlockedCascadeResult {
  const adjacency = new Map<string, Set<string>>();

  const addEdge = (from: string, to: string) => {
    if (!from || !to || from === to) return;
    let neighbors = adjacency.get(from);
    if (!neighbors) {
      neighbors = new Set<string>();
      adjacency.set(from, neighbors);
    }
    neighbors.add(to);
  };

  for (const issue of issues) {
    for (const target of issue.blocks ?? []) {
      addEdge(issue.key, target);
    }
    for (const blocker of issue.isBlockedBy ?? []) {
      addEdge(blocker, issue.key);
    }
  }

  const visited = new Set<string>([rootIssueKey]);
  const directSet = adjacency.get(rootIssueKey) ?? new Set<string>();
  const directBlocked: string[] = [];
  const transitiveBlocked: string[] = [];

  const queue: Array<{ key: string; depth: number }> = [];
  for (const neighbor of directSet) {
    if (!visited.has(neighbor)) {
      visited.add(neighbor);
      directBlocked.push(neighbor);
      transitiveBlocked.push(neighbor);
      queue.push({ key: neighbor, depth: 1 });
    }
  }

  let maxDepth = directBlocked.length > 0 ? 1 : 0;
  let head = 0;

  while (head < queue.length) {
    const current = queue[head++];
    if (current.depth > maxDepth) {
      maxDepth = current.depth;
    }
    const nextNeighbors = adjacency.get(current.key);
    if (!nextNeighbors) continue;

    for (const next of nextNeighbors) {
      if (!visited.has(next)) {
        visited.add(next);
        transitiveBlocked.push(next);
        queue.push({ key: next, depth: current.depth + 1 });
      }
    }
  }

  return {
    issueKey: rootIssueKey,
    directBlocked,
    transitiveBlocked,
    maxDepth,
    blastRadiusScore: transitiveBlocked.length,
  };
}

/**
 * Computes an individual issue's risk profile and downstream blast radius.
 */
export function analyzeIssueRisk(
  issueKey: string,
  issues: SprintIssue[],
  options: AnalyticsOptions = {}
): IssueRiskReport | null {
  const target = issues.find((i) => i.key === issueKey);
  if (!target) return null;

  const now = options.now ?? new Date();
  const staleDaysThreshold = options.staleDaysThreshold ?? 3;
  const cycleTimeDaysThreshold = options.cycleTimeDaysThreshold ?? 5;

  const cascade = computeBlockedCascade(issueKey, issues);
  const reasons: string[] = [];
  let score = 0;

  if (target.isBlocked) {
    score += 40;
    reasons.push('Marked as Blocked');
  }

  if (target.statusCategory === 'In Progress') {
    const staleDays = daysBetween(target.updatedAt, now);
    if (staleDays >= staleDaysThreshold) {
      score += 30;
      reasons.push(`Stale in In Progress (${Math.floor(staleDays)}d without update)`);
    }
    const ageDays = daysBetween(target.createdAt, now);
    if (ageDays >= cycleTimeDaysThreshold) {
      score += 20;
      reasons.push(`Aging cycle time (${Math.floor(ageDays)}d since creation)`);
    }
  }

  if (target.addedMidSprint) {
    score += 15;
    reasons.push('Added mid-sprint');
  }

  if (!target.assignee && target.statusCategory !== 'Done') {
    score += 15;
    reasons.push('Unassigned');
  }

  if (cascade.blastRadiusScore > 0) {
    score += Math.min(30, cascade.blastRadiusScore * 10);
    reasons.push(
      `Blocks ${cascade.transitiveBlocked.length} downstream issue(s) (depth ${cascade.maxDepth})`
    );
  }

  if (reasons.length === 0) {
    reasons.push('No immediate risk drivers detected');
  }

  const riskScore = clamp(score);

  return {
    issueKey: target.key,
    summary: target.summary,
    status: target.status,
    assignee: target.assignee ?? 'Unassigned',
    riskScore,
    riskLevel: toLevel(riskScore),
    reasons,
    cascade,
  };
}

export interface UnblockSimulationResult {
  baseline: SprintAnalyticsReport;
  simulated: SprintAnalyticsReport;
  healthDelta: number;
  unblockedKeys: string[];
}

/**
 * Pure What-If Unblock Simulator:
 * Treats issues in `resolvedKeys` as Done and clears any blocked links pointing to them,
 * recalculating full Sprint Health so teams can see the exact score gain before swarming.
 */
export function simulateUnblock(
  issues: SprintIssue[],
  resolvedKeys: string[],
  now: Date = new Date()
): UnblockSimulationResult {
  const baseline = analyzeSprint(issues, { now });
  const resolvedSet = new Set(resolvedKeys);

  // Collect all keys that were directly blocked by any resolved key
  const directlyBlockedByResolved = new Set<string>();
  for (const issue of issues) {
    if (resolvedSet.has(issue.key)) {
      for (const targetKey of issue.blocks ?? []) {
        if (!resolvedSet.has(targetKey)) {
          directlyBlockedByResolved.add(targetKey);
        }
      }
    }
  }

  const unblockedKeys: string[] = [];

  const simulatedIssues: SprintIssue[] = issues.map((issue) => {
    if (resolvedSet.has(issue.key)) {
      return {
        ...issue,
        status: 'Done',
        statusCategory: 'Done',
        isBlocked: false,
        blocks: [],
        isBlockedBy: [],
      };
    }

    const prevBlockedBy = issue.isBlockedBy ?? [];
    const remainingBlockedBy = prevBlockedBy.filter((k) => !resolvedSet.has(k));
    const remainingBlocks = (issue.blocks ?? []).filter((k) => !resolvedSet.has(k));

    const hadResolvedBlocker =
      prevBlockedBy.some((k) => resolvedSet.has(k)) || directlyBlockedByResolved.has(issue.key);
    const isNowUnblocked = hadResolvedBlocker && remainingBlockedBy.length === 0;

    if (isNowUnblocked) {
      unblockedKeys.push(issue.key);
    }

    return {
      ...issue,
      isBlocked: isNowUnblocked ? false : issue.isBlocked,
      isBlockedBy: remainingBlockedBy,
      blocks: remainingBlocks,
    };
  });

  const simulated = analyzeSprint(simulatedIssues, { now });
  const healthDelta = simulated.overallHealth - baseline.overallHealth;

  return {
    baseline,
    simulated,
    healthDelta,
    unblockedKeys,
  };
}

/**
 * Generates a crisp, structured Daily Standup Risk Brief from sprint analytics,
 * blocked-issue cascades, and an optional What-If unblock simulation.
 */
export function generateStandupBrief(
  report: SprintAnalyticsReport,
  cascades: BlockedCascadeResult[],
  simulation?: UnblockSimulationResult | null
): string {
  const lines: string[] = [
    `SprintPulse Daily Standup Risk Brief${report.isDemoData ? ' [Demo]' : ''}`,
    `Health Score: ${report.overallHealth}/100 (${report.healthStatus}) | Done: ${report.doneCount}/${report.totalIssues} | In Progress: ${report.inProgressCount}`,
  ];

  const topDimensions = [...report.dimensions]
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  if (topDimensions.length > 0) {
    lines.push('Top Risk Dimensions:');
    for (const dim of topDimensions) {
      lines.push(`- ${dim.label}: ${dim.score}/100 (${dim.level}) — ${dim.detail}`);
    }
  }

  const topCascade = [...cascades]
    .filter((c) => c.transitiveBlocked.length > 0)
    .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore || b.transitiveBlocked.length - a.transitiveBlocked.length)[0];
  if (topCascade) {
    lines.push(
      `Top Blocked Cascade: ${topCascade.issueKey} blocks ${topCascade.transitiveBlocked.length} downstream (${topCascade.transitiveBlocked.join(', ')}) | Blast Radius: ${topCascade.blastRadiusScore}/100`
    );
  } else {
    lines.push('Top Blocked Cascade: None');
  }

  if (simulation) {
    const sign = simulation.healthDelta >= 0 ? '+' : '';
    const unblockedSuffix =
      simulation.unblockedKeys.length > 0
        ? ` | Unblocks: ${simulation.unblockedKeys.join(', ')}`
        : '';
    lines.push(
      `What-If Fix Gain: ${sign}${simulation.healthDelta} pts (${simulation.baseline.overallHealth} -> ${simulation.simulated.overallHealth}/100)${unblockedSuffix}`
    );
  }

  const topRecs = report.recommendations.slice(0, 2);
  if (topRecs.length > 0) {
    lines.push('Top 2 Actionable Recommendations:');
    topRecs.forEach((rec, idx) => {
      lines.push(`${idx + 1}. [${rec.priority}] ${rec.title}: ${rec.action}`);
    });
  }

  return lines.join('\n');
}
