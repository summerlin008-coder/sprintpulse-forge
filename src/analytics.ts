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
  weight: number; // 0 to 1 contribution weight
  weightedPenalty: number; // exact points subtracted from 100 before overall clamp
  level: 'Low' | 'Moderate' | 'High';
  detail: string;
}

export interface HighRiskIssue {
  key: string;
  summary: string;
  status: string;
  assignee: string;
  storyPoints: number;
  ageDays: number;
  staleDays: number;
  riskScore: number;
  blastRadiusCount: number;
  reasons: string[];
}

export interface Recommendation {
  id: string;
  priority: 'High' | 'Medium' | 'Low';
  title: string;
  action: string;
}

export interface AssigneeWipLoad {
  assignee: string;
  inProgressCount: number;
  toDoCount: number;
  doneCount: number;
  wipPoints: number;
  totalPoints: number;
  overloaded: boolean;
}

export interface AgingBuckets {
  fresh0to2d: number;
  active3to4d: number;
  aging5to7d: number;
  critical8PlusDays: number;
}

export interface CycleTimeStats {
  medianAgeDays: number;
  p90AgeDays: number;
  maxAgeDays: number;
  agingCount: number;
  agingBuckets: AgingBuckets;
}

export interface ScopeStats {
  totalPoints: number;
  donePoints: number;
  inProgressPoints: number;
  midSprintCount: number;
  midSprintPoints: number;
  scopeCreepPointsPct: number;
}

export interface SprintAnalyticsReport {
  overallHealth: number; // 0 to 100 (100 = healthiest)
  healthStatus: 'Healthy' | 'At Risk' | 'Critical';
  totalIssues: number;
  inProgressCount: number;
  doneCount: number;
  dimensions: RiskDimension[];
  highRiskIssues: HighRiskIssue[];
  allIssueRisks: HighRiskIssue[];
  recommendations: Recommendation[];
  assigneeLoads: AssigneeWipLoad[];
  cycleTimeStats: CycleTimeStats;
  scopeStats: ScopeStats;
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

export interface DependencyGraphEdge {
  from: string;
  to: string;
}

export interface DependencyGraphNode {
  key: string;
  summary: string;
  status: string;
  statusCategory: StatusCategory;
  assignee: string;
  isBlocked: boolean;
  inDegree: number;
  outDegree: number;
  blastRadiusCount: number;
  inCycle: boolean;
}

export interface DependencyGraph {
  nodes: DependencyGraphNode[];
  edges: DependencyGraphEdge[];
  cycleNodes: string[];
  maxChainDepth: number;
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const BLOCKED_WORD_RE = /\bblocked\b/i;

export const DIMENSION_WEIGHTS = {
  wip: 0.28,
  staleBlocked: 0.32,
  scopeCreep: 0.2,
  cycleTime: 0.2,
} as const;

interface NormalizedOptions {
  now: Date;
  wipLimitPerAssignee: number;
  staleDaysThreshold: number;
  cycleTimeDaysThreshold: number;
}

function normalizeOptions(options: AnalyticsOptions = {}): NormalizedOptions {
  const rawNow =
    options.now instanceof Date && !Number.isNaN(options.now.getTime())
      ? options.now
      : new Date();
  const rawWip = Number(options.wipLimitPerAssignee ?? 2);
  const rawStale = Number(options.staleDaysThreshold ?? 3);
  const rawCycle = Number(options.cycleTimeDaysThreshold ?? 5);

  return {
    now: rawNow,
    wipLimitPerAssignee: Math.max(1, Number.isFinite(rawWip) ? Math.round(rawWip) : 2),
    staleDaysThreshold: Math.max(1, Number.isFinite(rawStale) ? rawStale : 3),
    cycleTimeDaysThreshold: Math.max(1, Number.isFinite(rawCycle) ? rawCycle : 5),
  };
}

function clamp(value: number, min = 0, max = 100): number {
  if (!Number.isFinite(value)) return min;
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

function safeStoryPoints(issue: SprintIssue): number {
  return Number.isFinite(issue.storyPoints) && issue.storyPoints > 0 ? issue.storyPoints : 0;
}

export function isIssueBlocked(issue: SprintIssue, doneKeys?: ReadonlySet<string>): boolean {
  if (issue.statusCategory === 'Done') {
    return false;
  }
  const unresolvedIncoming = (issue.isBlockedBy ?? []).filter((key) => !doneKeys?.has(key));
  const hasIncomingBlockers = unresolvedIncoming.length > 0;
  if (issue.isBlocked === false && !hasIncomingBlockers && !BLOCKED_WORD_RE.test(issue.status)) {
    return false;
  }
  return (
    Boolean(issue.isBlocked) ||
    hasIncomingBlockers ||
    BLOCKED_WORD_RE.test(issue.status) ||
    BLOCKED_WORD_RE.test(issue.summary)
  );
}

export function isMidSprintAddition(issue: SprintIssue): boolean {
  if (issue.addedMidSprint) return true;
  if (issue.sprintStartAt) {
    const createdMs = new Date(issue.createdAt).getTime();
    const startMs = new Date(issue.sprintStartAt).getTime();
    if (Number.isFinite(createdMs) && Number.isFinite(startMs)) {
      return createdMs > startMs;
    }
  }
  return false;
}

function percentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  const idx = Math.min(sortedAsc.length - 1, Math.max(0, Math.ceil(p * sortedAsc.length) - 1));
  return Number(sortedAsc[idx].toFixed(1));
}

function buildAdjacencyAndInbound(issues: SprintIssue[]): {
  outgoing: Map<string, Set<string>>;
  incoming: Map<string, Set<string>>;
} {
  const outgoing = new Map<string, Set<string>>();
  const incoming = new Map<string, Set<string>>();

  const addEdge = (from: string, to: string) => {
    if (!from || !to || from === to) return;
    let outSet = outgoing.get(from);
    if (!outSet) {
      outSet = new Set<string>();
      outgoing.set(from, outSet);
    }
    outSet.add(to);

    let inSet = incoming.get(to);
    if (!inSet) {
      inSet = new Set<string>();
      incoming.set(to, inSet);
    }
    inSet.add(from);
  };

  for (const issue of issues) {
    for (const target of issue.blocks ?? []) {
      addEdge(issue.key, target);
    }
    for (const blocker of issue.isBlockedBy ?? []) {
      addEdge(blocker, issue.key);
    }
  }

  return { outgoing, incoming };
}

function scoreSingleIssue(
  issue: SprintIssue,
  cascade: BlockedCascadeResult,
  opts: NormalizedOptions,
  doneKeys?: ReadonlySet<string>
): {
  riskScore: number;
  riskLevel: 'Low' | 'Moderate' | 'High';
  reasons: string[];
  ageDays: number;
  staleDays: number;
} {
  const staleDays = daysBetween(issue.updatedAt, opts.now);
  const ageDays = daysBetween(issue.createdAt, opts.now);

  if (issue.statusCategory === 'Done') {
    return {
      riskScore: 0,
      riskLevel: 'Low',
      reasons: ['Resolved / Done'],
      ageDays: Number(ageDays.toFixed(1)),
      staleDays: Number(staleDays.toFixed(1)),
    };
  }

  const reasons: string[] = [];
  let score = 0;

  if (isIssueBlocked(issue, doneKeys)) {
    score += 40;
    reasons.push('Blocked');
  }

  if (issue.statusCategory === 'In Progress') {
    if (staleDays >= opts.staleDaysThreshold) {
      score += 25;
      reasons.push(`Stale (${Math.round(staleDays)}d since update)`);
    }
    if (ageDays >= opts.cycleTimeDaysThreshold) {
      score += 20;
      reasons.push(`Aging (${Math.round(ageDays)}d old)`);
    }
    if (!issue.assignee) {
      score += 15;
      reasons.push('Unassigned WIP');
    }
  } else if (!issue.assignee) {
    score += 10;
    reasons.push('Unassigned');
  }

  if (isMidSprintAddition(issue)) {
    score += 10;
    reasons.push('Added mid-sprint');
  }

  if (['Highest', 'High', 'Critical', 'Blocker'].includes(issue.priority)) {
    score += 10;
    reasons.push(`${issue.priority} priority`);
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
    riskScore,
    riskLevel: toLevel(riskScore),
    reasons,
    ageDays: Number(ageDays.toFixed(1)),
    staleDays: Number(staleDays.toFixed(1)),
  };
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
  const opts = normalizeOptions(options);
  const { now, wipLimitPerAssignee, staleDaysThreshold, cycleTimeDaysThreshold } = opts;

  const totalIssues = issues.length;
  if (totalIssues === 0) {
    return {
      overallHealth: 100,
      healthStatus: 'Healthy',
      totalIssues: 0,
      inProgressCount: 0,
      doneCount: 0,
      dimensions: [
        {
          id: 'wip',
          label: 'WIP Overload',
          score: 0,
          weight: DIMENSION_WEIGHTS.wip,
          weightedPenalty: 0,
          level: 'Low',
          detail: 'No active issues.',
        },
        {
          id: 'staleBlocked',
          label: 'Stale / Blocked',
          score: 0,
          weight: DIMENSION_WEIGHTS.staleBlocked,
          weightedPenalty: 0,
          level: 'Low',
          detail: 'No stale or blocked issues.',
        },
        {
          id: 'scopeCreep',
          label: 'Scope Creep',
          score: 0,
          weight: DIMENSION_WEIGHTS.scopeCreep,
          weightedPenalty: 0,
          level: 'Low',
          detail: 'No mid-sprint additions.',
        },
        {
          id: 'cycleTime',
          label: 'Cycle-Time Risk',
          score: 0,
          weight: DIMENSION_WEIGHTS.cycleTime,
          weightedPenalty: 0,
          level: 'Low',
          detail: 'No aging in-progress work.',
        },
      ],
      highRiskIssues: [],
      allIssueRisks: [],
      recommendations: [
        {
          id: 'empty-sprint',
          priority: 'Low',
          title: 'Add issues to your active sprint',
          action: 'Populate the sprint backlog to begin tracking WIP, cycle time, and scope creep.',
        },
      ],
      assigneeLoads: [],
      cycleTimeStats: {
        medianAgeDays: 0,
        p90AgeDays: 0,
        maxAgeDays: 0,
        agingCount: 0,
        agingBuckets: { fresh0to2d: 0, active3to4d: 0, aging5to7d: 0, critical8PlusDays: 0 },
      },
      scopeStats: {
        totalPoints: 0,
        donePoints: 0,
        inProgressPoints: 0,
        midSprintCount: 0,
        midSprintPoints: 0,
        scopeCreepPointsPct: 0,
      },
      isDemoData,
      generatedAt: now.toISOString(),
    };
  }

  const inProgressIssues = issues.filter((i) => i.statusCategory === 'In Progress');
  const doneIssues = issues.filter((i) => i.statusCategory === 'Done');
  const doneKeys = new Set(doneIssues.map((i) => i.key));
  const activeIssues = issues.filter((i) => i.statusCategory !== 'Done');

  // 1. WIP Overload Score + Per-Assignee Breakdown
  const assigneeMap = new Map<string, AssigneeWipLoad>();
  const assigneeWip = new Map<string, number>();
  let unassignedWip = 0;

  for (const issue of issues) {
    const owner = issue.assignee ?? 'Unassigned';
    let entry = assigneeMap.get(owner);
    if (!entry) {
      entry = {
        assignee: owner,
        inProgressCount: 0,
        toDoCount: 0,
        doneCount: 0,
        wipPoints: 0,
        totalPoints: 0,
        overloaded: false,
      };
      assigneeMap.set(owner, entry);
    }
    const pts = safeStoryPoints(issue);
    entry.totalPoints += pts;

    if (issue.statusCategory === 'In Progress') {
      entry.inProgressCount += 1;
      entry.wipPoints += pts;
      if (!issue.assignee) {
        unassignedWip += 1;
      } else {
        assigneeWip.set(issue.assignee, (assigneeWip.get(issue.assignee) ?? 0) + 1);
      }
    } else if (issue.statusCategory === 'To Do') {
      entry.toDoCount += 1;
    } else {
      entry.doneCount += 1;
    }
  }

  for (const entry of assigneeMap.values()) {
    entry.overloaded =
      entry.assignee !== 'Unassigned' && entry.inProgressCount > wipLimitPerAssignee;
  }

  const assigneeLoads = Array.from(assigneeMap.values()).sort(
    (a, b) =>
      b.inProgressCount - a.inProgressCount ||
      b.wipPoints - a.wipPoints ||
      a.assignee.localeCompare(b.assignee)
  );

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
    const blocked = isIssueBlocked(issue, doneKeys);
    if (isStale) staleCount += 1;
    if (blocked) blockedCount += 1;
  }
  const staleBlockedRatio = (staleCount + blockedCount * 1.4) / Math.max(1, activeIssues.length);
  const staleBlockedScore = clamp(staleBlockedRatio * 85);

  // 3. Scope Creep Ratio & Story Point Accounting
  let totalPoints = 0;
  let donePoints = 0;
  let inProgressPoints = 0;
  let midSprintCount = 0;
  let midSprintPoints = 0;

  for (const issue of issues) {
    const pts = safeStoryPoints(issue);
    totalPoints += pts;
    if (issue.statusCategory === 'Done') donePoints += pts;
    if (issue.statusCategory === 'In Progress') inProgressPoints += pts;
    if (isMidSprintAddition(issue)) {
      midSprintCount += 1;
      midSprintPoints += pts;
    }
  }

  const scopeCreepPct = (midSprintCount / totalIssues) * 100;
  const scopeCreepPointsPct =
    totalPoints > 0 ? Math.round((midSprintPoints / totalPoints) * 100) : 0;
  const scopeCreepScore = clamp(scopeCreepPct * 1.8);

  // 4. Cycle-Time Proxy Risk (Issue Age since createdAt)
  let agingInProgressCount = 0;
  let maxAgeDays = 0;
  const inProgressAges: number[] = [];
  const agingBuckets: AgingBuckets = {
    fresh0to2d: 0,
    active3to4d: 0,
    aging5to7d: 0,
    critical8PlusDays: 0,
  };

  for (const issue of inProgressIssues) {
    const ageDays = daysBetween(issue.createdAt, now);
    inProgressAges.push(ageDays);
    if (ageDays > maxAgeDays) maxAgeDays = ageDays;
    if (ageDays >= cycleTimeDaysThreshold) {
      agingInProgressCount += 1;
    }
    if (ageDays < 3) agingBuckets.fresh0to2d += 1;
    else if (ageDays < 5) agingBuckets.active3to4d += 1;
    else if (ageDays < 8) agingBuckets.aging5to7d += 1;
    else agingBuckets.critical8PlusDays += 1;
  }

  inProgressAges.sort((a, b) => a - b);
  const agingRatio = agingInProgressCount / Math.max(1, inProgressIssues.length);
  const cycleTimeScore = clamp(
    agingRatio * 75 + (maxAgeDays > cycleTimeDaysThreshold * 2 ? 20 : 0)
  );

  const dimensions: RiskDimension[] = [
    {
      id: 'wip',
      label: 'WIP Overload',
      score: wipScore,
      weight: DIMENSION_WEIGHTS.wip,
      weightedPenalty: Number((wipScore * DIMENSION_WEIGHTS.wip).toFixed(2)),
      level: toLevel(wipScore),
      detail: `${inProgressIssues.length} in progress across ${assigneeWip.size} assignee(s)${
        unassignedWip > 0 ? ` (${unassignedWip} unassigned)` : ''
      }.`,
    },
    {
      id: 'staleBlocked',
      label: 'Stale / Blocked',
      score: staleBlockedScore,
      weight: DIMENSION_WEIGHTS.staleBlocked,
      weightedPenalty: Number((staleBlockedScore * DIMENSION_WEIGHTS.staleBlocked).toFixed(2)),
      level: toLevel(staleBlockedScore),
      detail: `${blockedCount} blocked, ${staleCount} stale (>${staleDaysThreshold}d without update).`,
    },
    {
      id: 'scopeCreep',
      label: 'Scope Creep',
      score: scopeCreepScore,
      weight: DIMENSION_WEIGHTS.scopeCreep,
      weightedPenalty: Number((scopeCreepScore * DIMENSION_WEIGHTS.scopeCreep).toFixed(2)),
      level: toLevel(scopeCreepScore),
      detail: `${midSprintCount} of ${totalIssues} issues added mid-sprint (${Math.round(scopeCreepPct)}%).`,
    },
    {
      id: 'cycleTime',
      label: 'Cycle-Time Risk',
      score: cycleTimeScore,
      weight: DIMENSION_WEIGHTS.cycleTime,
      weightedPenalty: Number((cycleTimeScore * DIMENSION_WEIGHTS.cycleTime).toFixed(2)),
      level: toLevel(cycleTimeScore),
      detail: `${agingInProgressCount} in-progress issue(s) aging >= ${cycleTimeDaysThreshold}d (max ${Math.round(
        maxAgeDays
      )}d).`,
    },
  ];

  // Weighted overall health (100 = healthiest)
  const weightedRisk =
    wipScore * DIMENSION_WEIGHTS.wip +
    staleBlockedScore * DIMENSION_WEIGHTS.staleBlocked +
    scopeCreepScore * DIMENSION_WEIGHTS.scopeCreep +
    cycleTimeScore * DIMENSION_WEIGHTS.cycleTime;
  const overallHealth = clamp(100 - weightedRisk);
  const healthStatus: 'Healthy' | 'At Risk' | 'Critical' =
    overallHealth >= 75 ? 'Healthy' : overallHealth >= 45 ? 'At Risk' : 'Critical';

  // Score every active issue consistently; shortlist top 8 into highRiskIssues
  const allIssueRisks: HighRiskIssue[] = activeIssues
    .map((issue) => {
      const cascade = computeBlockedCascade(issue.key, issues);
      const scored = scoreSingleIssue(issue, cascade, opts, doneKeys);
      return {
        key: issue.key,
        summary: issue.summary,
        status: issue.status,
        assignee: issue.assignee ?? 'Unassigned',
        storyPoints: safeStoryPoints(issue),
        ageDays: scored.ageDays,
        staleDays: scored.staleDays,
        riskScore: scored.riskScore,
        blastRadiusCount: cascade.blastRadiusScore,
        reasons: scored.reasons,
      };
    })
    .sort((a, b) => b.riskScore - a.riskScore || b.blastRadiusCount - a.blastRadiusCount);

  const highRiskIssues = allIssueRisks.filter((item) => item.riskScore >= 20).slice(0, 8);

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
    allIssueRisks,
    recommendations,
    assigneeLoads,
    cycleTimeStats: {
      medianAgeDays: percentile(inProgressAges, 0.5),
      p90AgeDays: percentile(inProgressAges, 0.9),
      maxAgeDays: Number(maxAgeDays.toFixed(1)),
      agingCount: agingInProgressCount,
      agingBuckets,
    },
    scopeStats: {
      totalPoints,
      donePoints,
      inProgressPoints,
      midSprintCount,
      midSprintPoints,
      scopeCreepPointsPct,
    },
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
  const { outgoing } = buildAdjacencyAndInbound(issues);
  const visited = new Set<string>([rootIssueKey]);
  const directSet = outgoing.get(rootIssueKey) ?? new Set<string>();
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
    const nextNeighbors = outgoing.get(current.key);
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
 * Builds the full directed dependency graph across all sprint issues, detecting any cycles.
 */
export function buildDependencyGraph(issues: SprintIssue[]): DependencyGraph {
  const { outgoing, incoming } = buildAdjacencyAndInbound(issues);
  const edges: DependencyGraphEdge[] = [];

  for (const [from, targets] of outgoing.entries()) {
    for (const to of targets) {
      edges.push({ from, to });
    }
  }

  const color = new Map<string, number>();
  const cycleSet = new Set<string>();

  const dfs = (node: string, stack: string[]) => {
    color.set(node, 1);
    stack.push(node);
    for (const next of outgoing.get(node) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) {
        const idx = stack.indexOf(next);
        if (idx >= 0) {
          for (let i = idx; i < stack.length; i += 1) {
            cycleSet.add(stack[i]);
          }
        }
      } else if (state === 0) {
        dfs(next, stack);
      }
    }
    stack.pop();
    color.set(node, 2);
  };

  for (const issue of issues) {
    if ((color.get(issue.key) ?? 0) === 0) {
      dfs(issue.key, []);
    }
  }

  const doneKeys = new Set(
    issues.filter((i) => i.statusCategory === 'Done').map((i) => i.key)
  );
  let maxChainDepth = 0;
  const nodes: DependencyGraphNode[] = issues.map((issue) => {
    const cascade = computeBlockedCascade(issue.key, issues);
    if (cascade.maxDepth > maxChainDepth) maxChainDepth = cascade.maxDepth;
    return {
      key: issue.key,
      summary: issue.summary,
      status: issue.status,
      statusCategory: issue.statusCategory,
      assignee: issue.assignee ?? 'Unassigned',
      isBlocked: isIssueBlocked(issue, doneKeys),
      inDegree: incoming.get(issue.key)?.size ?? 0,
      outDegree: outgoing.get(issue.key)?.size ?? 0,
      blastRadiusCount: cascade.blastRadiusScore,
      inCycle: cycleSet.has(issue.key),
    };
  });

  return {
    nodes,
    edges,
    cycleNodes: Array.from(cycleSet).sort(),
    maxChainDepth,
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

  const opts = normalizeOptions(options);
  const doneKeys = new Set(
    issues.filter((i) => i.statusCategory === 'Done').map((i) => i.key)
  );
  const cascade = computeBlockedCascade(issueKey, issues);
  const scored = scoreSingleIssue(target, cascade, opts, doneKeys);

  return {
    issueKey: target.key,
    summary: target.summary,
    status: target.status,
    assignee: target.assignee ?? 'Unassigned',
    riskScore: scored.riskScore,
    riskLevel: scored.riskLevel,
    reasons: scored.reasons,
    cascade,
  };
}

export interface UnblockSimulationResult {
  baseline: SprintAnalyticsReport;
  simulated: SprintAnalyticsReport;
  simulatedIssues: SprintIssue[];
  simulatedCascades: BlockedCascadeResult[];
  healthDelta: number;
  unblockedKeys: string[];
}

export interface InterventionSimulationParams {
  resolvedKeys?: string[];
  deferredMidSprintKeys?: string[];
  reassignedKeys?: Record<string, string>;
  splitAgingKeys?: string[];
}

export interface InterventionSimulationResult extends UnblockSimulationResult {
  dimensionDeltas: Record<RiskDimension['id'], number>;
  deferredKeys: string[];
  reassignedKeys: Record<string, string>;
  splitKeys: string[];
}

/**
 * Multi-lever What-If Sprint Intervention Simulator:
 * Evaluates unblocking blockers (normalized across outward + inward links),
 * deferring mid-sprint scope additions (which preserves external blocker dependencies),
 * rebalancing overloaded WIP, and splitting aging stories.
 */
export function simulateIntervention(
  issues: SprintIssue[],
  params: InterventionSimulationParams,
  options: AnalyticsOptions = {},
  isDemoData = false
): InterventionSimulationResult {
  const opts = normalizeOptions(options);
  const baseline = analyzeSprint(issues, opts, isDemoData);

  const resolvedSet = new Set(params.resolvedKeys ?? []);
  const deferredSet = new Set(params.deferredMidSprintKeys ?? []);
  const reassignedMap = params.reassignedKeys ?? {};
  const splitSet = new Set(params.splitAgingKeys ?? []);

  // Normalize full directed blocker graph (A.blocks -> B AND B.isBlockedBy -> A) before resolving
  const { outgoing, incoming } = buildAdjacencyAndInbound(issues);

  const unblockedKeys: string[] = [];
  const deferredKeys: string[] = [];
  const splitKeys: string[] = [];
  const simulatedIssues: SprintIssue[] = [];

  for (const issue of issues) {
    if (deferredSet.has(issue.key) && issue.statusCategory !== 'Done') {
      deferredKeys.push(issue.key);
      continue;
    }

    if (resolvedSet.has(issue.key)) {
      simulatedIssues.push({
        ...issue,
        status: 'Done',
        statusCategory: 'Done',
        isBlocked: false,
        blocks: [],
        isBlockedBy: [],
      });
      continue;
    }

    // Only RESOLVED (Done) blockers clear downstream dependencies; deferring unfinished work leaves it unresolved.
    const normalizedBlockers = Array.from(incoming.get(issue.key) ?? []);
    const remainingBlockers = normalizedBlockers.filter((k) => !resolvedSet.has(k));
    const remainingBlocks = Array.from(outgoing.get(issue.key) ?? []).filter(
      (k) => !resolvedSet.has(k) && !deferredSet.has(k)
    );

    const hadResolvedBlocker = normalizedBlockers.some((k) => resolvedSet.has(k));
    const isNowUnblocked = hadResolvedBlocker && remainingBlockers.length === 0;

    if (isNowUnblocked) {
      unblockedKeys.push(issue.key);
    }

    const nextStatus =
      isNowUnblocked && BLOCKED_WORD_RE.test(issue.status)
        ? issue.statusCategory === 'In Progress'
          ? 'In Progress'
          : 'To Do'
        : issue.status;

    const nextAssignee = Object.prototype.hasOwnProperty.call(reassignedMap, issue.key)
      ? reassignedMap[issue.key]
      : issue.assignee;

    const isSplit = splitSet.has(issue.key) && issue.statusCategory === 'In Progress';
    if (isSplit) splitKeys.push(issue.key);

    const freshIso = new Date(opts.now.getTime() - MS_PER_DAY * 0.5).toISOString();

    simulatedIssues.push({
      ...issue,
      status: nextStatus,
      assignee: nextAssignee,
      isBlocked: isNowUnblocked ? false : issue.isBlocked,
      isBlockedBy: remainingBlockers,
      blocks: remainingBlocks,
      createdAt: isSplit ? freshIso : issue.createdAt,
      updatedAt: isSplit || isNowUnblocked ? opts.now.toISOString() : issue.updatedAt,
    });
  }

  const simulated = analyzeSprint(simulatedIssues, opts, isDemoData);
  const simulatedCascades = simulatedIssues
    .filter((issue) => issue.statusCategory !== 'Done')
    .map((issue) => computeBlockedCascade(issue.key, simulatedIssues))
    .filter((c) => c.blastRadiusScore > 0)
    .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore);

  const healthDelta = simulated.overallHealth - baseline.overallHealth;
  const baseDims = Object.fromEntries(baseline.dimensions.map((d) => [d.id, d.score]));
  const simDims = Object.fromEntries(simulated.dimensions.map((d) => [d.id, d.score]));

  return {
    baseline,
    simulated,
    simulatedIssues,
    simulatedCascades,
    healthDelta,
    unblockedKeys,
    deferredKeys,
    reassignedKeys: { ...reassignedMap },
    splitKeys,
    dimensionDeltas: {
      wip: (simDims.wip ?? 0) - (baseDims.wip ?? 0),
      staleBlocked: (simDims.staleBlocked ?? 0) - (baseDims.staleBlocked ?? 0),
      scopeCreep: (simDims.scopeCreep ?? 0) - (baseDims.scopeCreep ?? 0),
      cycleTime: (simDims.cycleTime ?? 0) - (baseDims.cycleTime ?? 0),
    },
  };
}

/**
 * Pure What-If Unblock Simulator:
 * Treats issues in `resolvedKeys` as Done and clears any blocked links pointing to them,
 * recalculating full Sprint Health so teams can see the exact score gain before swarming.
 */
export function simulateUnblock(
  issues: SprintIssue[],
  resolvedKeys: string[],
  optionsOrNow: Date | AnalyticsOptions = new Date(),
  isDemoData = false
): UnblockSimulationResult {
  const options: AnalyticsOptions =
    optionsOrNow instanceof Date ? { now: optionsOrNow } : optionsOrNow;
  const result = simulateIntervention(issues, { resolvedKeys }, options, isDemoData);
  return {
    baseline: result.baseline,
    simulated: result.simulated,
    simulatedIssues: result.simulatedIssues,
    simulatedCascades: result.simulatedCascades,
    healthDelta: result.healthDelta,
    unblockedKeys: result.unblockedKeys,
  };
}

export interface StandupBriefProvenance {
  dataLabel?: string;
  isPartial?: boolean;
  fallbackReason?: string;
}

/**
 * Generates a crisp, structured Daily Standup Risk Brief from sprint analytics,
 * blocked-issue cascades, an optional What-If unblock simulation, and provenance tags.
 */
export function generateStandupBrief(
  report: SprintAnalyticsReport,
  cascades: BlockedCascadeResult[],
  simulation?: UnblockSimulationResult | null,
  provenance?: StandupBriefProvenance
): string {
  const headerTags: string[] = [];
  if (provenance?.dataLabel) {
    headerTags.push(provenance.dataLabel);
  } else if (report.isDemoData) {
    headerTags.push('Demo');
  }
  if (provenance?.isPartial) {
    headerTags.push('Partial Coverage');
  }
  const tagSuffix = headerTags.length > 0 ? ` [${headerTags.join(' | ')}]` : '';

  const lines: string[] = [
    `SprintPulse Daily Standup Risk Brief${tagSuffix}`,
    `Health Score: ${report.overallHealth}/100 (${report.healthStatus}) | Done: ${report.doneCount}/${report.totalIssues} | In Progress: ${report.inProgressCount}`,
  ];

  if (provenance?.fallbackReason) {
    lines.push(`Scope Notice: ${provenance.fallbackReason}`);
  }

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
    .sort(
      (a, b) =>
        b.blastRadiusScore - a.blastRadiusScore ||
        b.transitiveBlocked.length - a.transitiveBlocked.length
    )[0];
  if (topCascade) {
    lines.push(
      `Top Blocked Cascade: ${topCascade.issueKey} blocks ${topCascade.transitiveBlocked.length} downstream (${topCascade.transitiveBlocked.join(', ')}) | Blast Radius: ${topCascade.blastRadiusScore} downstream (depth ${topCascade.maxDepth})`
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
