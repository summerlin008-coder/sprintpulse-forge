import { describe, expect, it } from 'vitest';
import {
  analyzeIssueRisk,
  analyzeSprint,
  buildDependencyGraph,
  computeBlockedCascade,
  generateStandupBrief,
  simulateIntervention,
  simulateUnblock,
  type SprintIssue,
} from './analytics';

const FIXED_NOW = new Date('2026-11-28T12:00:00.000Z');

function daysAgo(days: number): string {
  return new Date(FIXED_NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
}

describe('analyzeSprint', () => {
  it('handles an empty sprint gracefully', () => {
    const report = analyzeSprint([], { now: FIXED_NOW });
    expect(report.overallHealth).toBe(100);
    expect(report.healthStatus).toBe('Healthy');
    expect(report.totalIssues).toBe(0);
    expect(report.highRiskIssues).toHaveLength(0);
    expect(report.recommendations).toHaveLength(1);
    expect(report.recommendations[0].id).toBe('empty-sprint');
  });

  it('scores a healthy sprint with low risk across all dimensions', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-1',
        summary: 'Implement login form',
        status: 'Done',
        statusCategory: 'Done',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(1),
      },
      {
        key: 'SP-2',
        summary: 'Add unit tests',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-3',
        summary: 'Prepare release notes',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Alice',
        priority: 'Low',
        storyPoints: 1,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(2),
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    expect(report.overallHealth).toBeGreaterThanOrEqual(85);
    expect(report.healthStatus).toBe('Healthy');
    expect(report.inProgressCount).toBe(1);
    expect(report.doneCount).toBe(1);
    expect(report.highRiskIssues).toHaveLength(0);
    expect(report.recommendations[0].id).toBe('rec-healthy');
  });

  it('detects WIP overload when assignees exceed WIP limit and have unassigned WIP', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-10',
        summary: 'Task 1',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-11',
        summary: 'Task 2',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-12',
        summary: 'Task 3',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-13',
        summary: 'Task 4',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: null,
        priority: 'High',
        storyPoints: 2,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW, wipLimitPerAssignee: 2 });
    const wipDim = report.dimensions.find((d) => d.id === 'wip');
    expect(wipDim).toBeDefined();
    expect(wipDim!.score).toBeGreaterThanOrEqual(50);
    expect(report.recommendations.some((r) => r.id === 'rec-wip')).toBe(true);
  });

  it('flags stale and blocked issues and ranks them in highRiskIssues', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-20',
        summary: 'Blocked by external API',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(8),
        updatedAt: daysAgo(5),
        isBlocked: true,
      },
      {
        key: 'SP-21',
        summary: 'Stale refactoring ticket',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(4),
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const staleDim = report.dimensions.find((d) => d.id === 'staleBlocked');
    expect(staleDim!.score).toBeGreaterThanOrEqual(65);
    expect(staleDim!.level).toBe('High');
    expect(report.healthStatus).toBe('At Risk');
    expect(report.highRiskIssues[0].key).toBe('SP-20');
    expect(report.highRiskIssues[0].reasons).toContain('Blocked');
    expect(report.recommendations.some((r) => r.id === 'rec-stale-blocked')).toBe(true);
  });

  it('detects scope creep via addedMidSprint and sprintStartAt', () => {
    const sprintStart = daysAgo(5);
    const issues: SprintIssue[] = [
      {
        key: 'SP-30',
        summary: 'Planned work',
        status: 'Done',
        statusCategory: 'Done',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(1),
        sprintStartAt: sprintStart,
      },
      {
        key: 'SP-31',
        summary: 'Urgent hotfix added mid-sprint',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
        sprintStartAt: sprintStart,
      },
      {
        key: 'SP-32',
        summary: 'Extra feature',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Low',
        storyPoints: 2,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
        addedMidSprint: true,
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const scopeDim = report.dimensions.find((d) => d.id === 'scopeCreep');
    expect(scopeDim!.score).toBeGreaterThanOrEqual(65);
    expect(report.recommendations.some((r) => r.id === 'rec-scope')).toBe(true);
  });
});

describe('computeBlockedCascade', () => {
  const makeIssue = (
    key: string,
    blocks: string[] = [],
    isBlockedBy: string[] = []
  ): SprintIssue => ({
    key,
    summary: `Issue ${key}`,
    status: 'In Progress',
    statusCategory: 'In Progress',
    assignee: 'Alice',
    priority: 'Medium',
    storyPoints: 3,
    createdAt: daysAgo(3),
    updatedAt: daysAgo(1),
    blocks,
    isBlockedBy,
  });

  it('computes linear cascade A -> B -> C', () => {
    const issues = [
      makeIssue('SP-1', ['SP-2']),
      makeIssue('SP-2', ['SP-3']),
      makeIssue('SP-3', []),
    ];

    const result = computeBlockedCascade('SP-1', issues);
    expect(result.directBlocked).toEqual(['SP-2']);
    expect(result.transitiveBlocked).toEqual(['SP-2', 'SP-3']);
    expect(result.maxDepth).toBe(2);
    expect(result.blastRadiusScore).toBe(2);
  });

  it('handles diamond graphs and cycles without infinite loops', () => {
    const issues = [
      makeIssue('SP-1', ['SP-2', 'SP-3']),
      makeIssue('SP-2', ['SP-4']),
      makeIssue('SP-3', ['SP-4']),
      makeIssue('SP-4', ['SP-1']), // cycle back to root
    ];

    const result = computeBlockedCascade('SP-1', issues);
    expect(result.directBlocked).toEqual(['SP-2', 'SP-3']);
    expect(result.transitiveBlocked).toEqual(['SP-2', 'SP-3', 'SP-4']);
    expect(result.maxDepth).toBe(2);
    expect(result.blastRadiusScore).toBe(3);
  });

  it('resolves inward isBlockedBy links', () => {
    const issues = [
      makeIssue('SP-1', []),
      makeIssue('SP-2', [], ['SP-1']),
    ];

    const result = computeBlockedCascade('SP-1', issues);
    expect(result.directBlocked).toEqual(['SP-2']);
    expect(result.blastRadiusScore).toBe(1);
  });
});

describe('analyzeIssueRisk', () => {
  it('computes issue blast radius and risk level', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-100',
        summary: 'Root blocker',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(5),
        isBlocked: true,
        blocks: ['SP-101', 'SP-102'],
      },
      {
        key: 'SP-101',
        summary: 'Downstream 1',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      },
      {
        key: 'SP-102',
        summary: 'Downstream 2',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      },
    ];

    const risk = analyzeIssueRisk('SP-100', issues, { now: FIXED_NOW });
    expect(risk).not.toBeNull();
    expect(risk!.riskLevel).toBe('High');
    expect(risk!.cascade.blastRadiusScore).toBe(2);
    expect(risk!.cascade.transitiveBlocked).toEqual(['SP-101', 'SP-102']);
  });

  it('returns null for unknown issue key', () => {
    expect(analyzeIssueRisk('SP-999', [], { now: FIXED_NOW })).toBeNull();
  });
});

describe('simulateUnblock', () => {
  it('recalculates sprint health and unblocks downstream issues when a blocker is resolved', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-1',
        summary: 'Root blocker',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(9),
        updatedAt: daysAgo(6),
        isBlocked: true,
        blocks: ['SP-2'],
      },
      {
        key: 'SP-2',
        summary: 'Downstream task',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(5),
        updatedAt: daysAgo(4),
        isBlocked: true,
        isBlockedBy: ['SP-1'],
      },
      {
        key: 'SP-3',
        summary: 'Healthy task',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
    ];

    const result = simulateUnblock(issues, ['SP-1'], FIXED_NOW);
    expect(result.healthDelta).toBeGreaterThan(0);
    expect(result.simulated.overallHealth).toBeGreaterThan(result.baseline.overallHealth);
    expect(result.simulated.doneCount).toBe(result.baseline.doneCount + 1);
    expect(result.unblockedKeys).toEqual(['SP-2']);
  });

  it('returns zero delta when resolvedKeys is empty', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-10',
        summary: 'Blocked task',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        isBlocked: true,
      },
    ];

    const result = simulateUnblock(issues, [], FIXED_NOW);
    expect(result.healthDelta).toBe(0);
    expect(result.simulated.overallHealth).toBe(result.baseline.overallHealth);
    expect(result.unblockedKeys).toEqual([]);
  });

  it('keeps an issue blocked until all of its blockers are resolved', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-20',
        summary: 'Blocker A',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        blocks: ['SP-22'],
      },
      {
        key: 'SP-21',
        summary: 'Blocker B',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        blocks: ['SP-22'],
      },
      {
        key: 'SP-22',
        summary: 'Multi-blocked task',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
        isBlocked: true,
        isBlockedBy: ['SP-20', 'SP-21'],
      },
    ];

    const partial = simulateUnblock(issues, ['SP-20'], FIXED_NOW);
    expect(partial.unblockedKeys).toEqual([]);

    const full = simulateUnblock(issues, ['SP-20', 'SP-21'], FIXED_NOW);
    expect(full.unblockedKeys).toEqual(['SP-22']);
  });
});

describe('generateStandupBrief', () => {
  it('formats health score, top risk dimensions, top cascade, and top 2 recommendations', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-10',
        summary: 'Core blocker',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 5,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(5),
        isBlocked: true,
        blocks: ['SP-11'],
      },
      {
        key: 'SP-11',
        summary: 'Downstream task',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        isBlocked: true,
        isBlockedBy: ['SP-10'],
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const cascades = [computeBlockedCascade('SP-10', issues)];
    const brief = generateStandupBrief(report, cascades);

    expect(brief).toContain(`Health Score: ${report.overallHealth}/100 (${report.healthStatus})`);
    expect(brief).toContain('Top Risk Dimensions:');
    expect(brief).toContain('Top Blocked Cascade: SP-10 blocks 1 downstream (SP-11)');
    expect(brief).toContain('Top 2 Actionable Recommendations:');
    expect(brief).not.toContain('What-If Fix Gain:');
  });

  it('includes What-If Fix Gain when simulation is provided', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-30',
        summary: 'Blocker',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 5,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(5),
        isBlocked: true,
        blocks: ['SP-31'],
      },
      {
        key: 'SP-31',
        summary: 'Blocked',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        isBlocked: true,
        isBlockedBy: ['SP-30'],
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const cascades = [computeBlockedCascade('SP-30', issues)];
    const simulation = simulateUnblock(issues, ['SP-30'], FIXED_NOW);
    const brief = generateStandupBrief(report, cascades, simulation);

    expect(brief).toContain(
      `What-If Fix Gain: +${simulation.healthDelta} pts (${simulation.baseline.overallHealth} -> ${simulation.simulated.overallHealth}/100)`
    );
    expect(brief).toContain('Unblocks: SP-31');
  });

  it('does not falsely label blast radius issue count as /100', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-40',
        summary: 'Root blocker',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 5,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(4),
        isBlocked: true,
        blocks: ['SP-41', 'SP-42'],
      },
      {
        key: 'SP-41',
        summary: 'Child A',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
        isBlockedBy: ['SP-40'],
      },
      {
        key: 'SP-42',
        summary: 'Child B',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
        isBlockedBy: ['SP-40'],
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const cascades = [computeBlockedCascade('SP-40', issues)];
    const brief = generateStandupBrief(report, cascades);
    expect(brief).not.toContain('Blast Radius: 2/100');
    expect(brief).toContain('2 downstream');
  });
});

describe('v3 analytics invariants, telemetry, and multi-lever simulation', () => {
  it('guards against zero/negative WIP limits, invalid dates, and future timestamps without NaN', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-70',
        summary: 'Malformed dates task',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: -5,
        createdAt: 'not-a-date',
        updatedAt: new Date(FIXED_NOW.getTime() + 86400000).toISOString(),
      },
    ];

    const report = analyzeSprint(issues, {
      now: FIXED_NOW,
      wipLimitPerAssignee: 0,
      staleDaysThreshold: 0,
      cycleTimeDaysThreshold: -2,
    });
    expect(Number.isFinite(report.overallHealth)).toBe(true);
    expect(report.overallHealth).toBeGreaterThanOrEqual(0);
    expect(report.overallHealth).toBeLessThanOrEqual(100);
    expect(report.scopeStats.totalPoints).toBe(0);
    for (const dim of report.dimensions) {
      expect(Number.isFinite(dim.score)).toBe(true);
      expect(Number.isFinite(dim.weightedPenalty)).toBe(true);
    }
  });

  it('produces identical riskScore for an issue in analyzeSprint and analyzeIssueRisk', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-80',
        summary: 'Payment gateway deadlock',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Highest',
        storyPoints: 8,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(5),
        isBlocked: true,
        addedMidSprint: true,
        blocks: ['SP-81', 'SP-82'],
      },
      {
        key: 'SP-81',
        summary: 'Webhook retry',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
        isBlockedBy: ['SP-80'],
      },
      {
        key: 'SP-82',
        summary: 'Checkout UI',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Low',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
        isBlockedBy: ['SP-80'],
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const projectItem = report.highRiskIssues.find((i) => i.key === 'SP-80');
    const issueReport = analyzeIssueRisk('SP-80', issues, { now: FIXED_NOW });
    expect(projectItem).toBeDefined();
    expect(issueReport).not.toBeNull();
    expect(projectItem!.riskScore).toBe(issueReport!.riskScore);
    expect(projectItem!.reasons).toEqual(issueReport!.reasons);
  });

  it('clears Blocked status on downstream issues when simulateUnblock resolves their blocker', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-90',
        summary: 'Infra fix',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(4),
        isBlocked: true,
        blocks: ['SP-91'],
      },
      {
        key: 'SP-91',
        summary: 'Dependent API',
        status: 'Blocked',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
        isBlocked: true,
        isBlockedBy: ['SP-90'],
      },
    ];

    const sim = simulateUnblock(issues, ['SP-90'], { now: FIXED_NOW });
    expect(sim.unblockedKeys).toEqual(['SP-91']);
    const staleDim = sim.simulated.dimensions.find((d) => d.id === 'staleBlocked');
    expect(staleDim!.score).toBe(0);
    expect(sim.healthDelta).toBeGreaterThan(0);
  });

  it('computes assigneeLoads, cycleTimeStats, scopeStats, and dependency graph', () => {
    const sprintStart = daysAgo(5);
    const issues: SprintIssue[] = [
      {
        key: 'SP-201',
        summary: 'API blocker',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(9),
        updatedAt: daysAgo(4),
        isBlocked: true,
        sprintStartAt: sprintStart,
        blocks: ['SP-202'],
      },
      {
        key: 'SP-202',
        summary: 'Checkout form',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(1),
        sprintStartAt: sprintStart,
        isBlockedBy: ['SP-201'],
      },
      {
        key: 'SP-203',
        summary: 'Extra telemetry hook',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
        sprintStartAt: sprintStart,
        addedMidSprint: true,
      },
      {
        key: 'SP-204',
        summary: 'Shipped auth patch',
        status: 'Done',
        statusCategory: 'Done',
        assignee: 'Samira',
        priority: 'Medium',
        storyPoints: 5,
        createdAt: daysAgo(6),
        updatedAt: daysAgo(1),
        sprintStartAt: sprintStart,
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW, wipLimitPerAssignee: 2 });
    const alexLoad = report.assigneeLoads.find((a) => a.assignee === 'Alex');
    expect(alexLoad).toBeDefined();
    expect(alexLoad!.inProgressCount).toBe(3);
    expect(alexLoad!.wipPoints).toBe(11);
    expect(alexLoad!.overloaded).toBe(true);

    expect(report.cycleTimeStats.maxAgeDays).toBeGreaterThanOrEqual(9);
    expect(report.cycleTimeStats.agingBuckets.critical8PlusDays).toBe(1);
    expect(report.scopeStats.totalPoints).toBe(16);
    expect(report.scopeStats.donePoints).toBe(5);
    expect(report.scopeStats.midSprintCount).toBe(2);
    expect(report.scopeStats.midSprintPoints).toBe(6);

    const graph = buildDependencyGraph(issues);
    expect(graph.nodes).toHaveLength(4);
    expect(graph.edges).toEqual([{ from: 'SP-201', to: 'SP-202' }]);
    expect(graph.cycleNodes).toEqual([]);
  });

  it('supports multi-lever simulateIntervention (unblock + defer scope + reassign WIP + split aging)', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-301',
        summary: 'Core blocker',
        status: 'Blocked',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(8),
        updatedAt: daysAgo(5),
        isBlocked: true,
        blocks: ['SP-302'],
      },
      {
        key: 'SP-302',
        summary: 'Stale downstream',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'High',
        storyPoints: 5,
        createdAt: daysAgo(7),
        updatedAt: daysAgo(4),
        isBlockedBy: ['SP-301'],
      },
      {
        key: 'SP-303',
        summary: 'Overload ticket 3',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alex',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-304',
        summary: 'Mid-sprint feature request',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Samira',
        priority: 'Low',
        storyPoints: 5,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
        addedMidSprint: true,
      },
    ];

    const result = simulateIntervention(
      issues,
      {
        resolvedKeys: ['SP-301'],
        deferredMidSprintKeys: ['SP-304'],
        reassignedKeys: { 'SP-303': 'Samira' },
        splitAgingKeys: ['SP-302'],
      },
      { now: FIXED_NOW, wipLimitPerAssignee: 2 }
    );

    expect(result.healthDelta).toBeGreaterThan(30);
    expect(result.simulated.overallHealth).toBeGreaterThan(result.baseline.overallHealth);
    expect(result.simulated.totalIssues).toBe(3); // SP-304 deferred
    expect(result.unblockedKeys).toEqual(['SP-302']);
    expect(result.deferredKeys).toEqual(['SP-304']);
    expect(result.splitKeys).toEqual(['SP-302']);
    expect(result.simulated.assigneeLoads.every((a) => !a.overloaded)).toBe(true);
    expect(result.simulatedIssues).toHaveLength(3);
  });

  it('does not misclassify "unblocked" text as blocked', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-401',
        summary: 'Unblocked after auth patch merged',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
      },
    ];
    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const staleDim = report.dimensions.find((d) => d.id === 'staleBlocked');
    expect(staleDim!.score).toBe(0);
    expect(report.highRiskIssues).toHaveLength(0);
  });

  it('keeps B blocked when both A and C declare outward blocks: [B] without mirrored isBlockedBy and only A resolves', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-501',
        summary: 'Blocker A',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(2),
        blocks: ['SP-503'],
      },
      {
        key: 'SP-502',
        summary: 'Blocker C',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(2),
        blocks: ['SP-503'],
      },
      {
        key: 'SP-503',
        summary: 'Blocked target B',
        status: 'Blocked',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(2),
        isBlocked: true,
      },
    ];

    const partial = simulateUnblock(issues, ['SP-501'], { now: FIXED_NOW });
    expect(partial.unblockedKeys).toEqual([]);
    const bAfterPartial = partial.simulatedIssues.find((i) => i.key === 'SP-503');
    expect(bAfterPartial?.isBlocked).toBe(true);
    expect(partial.simulatedCascades.some((c) => c.issueKey === 'SP-502')).toBe(true);

    const full = simulateUnblock(issues, ['SP-501', 'SP-502'], { now: FIXED_NOW });
    expect(full.unblockedKeys).toEqual(['SP-503']);
    const bAfterFull = full.simulatedIssues.find((i) => i.key === 'SP-503');
    expect(bAfterFull?.isBlocked).toBe(false);
    expect(bAfterFull?.status).toBe('To Do');
  });

  it('computes allIssueRisks for every active issue beyond the top-8 highRiskIssues shortlist', () => {
    const issues: SprintIssue[] = Array.from({ length: 10 }, (_, idx) => ({
      key: `SP-${600 + idx}`,
      summary: `Risky ticket ${idx}`,
      status: 'Blocked',
      statusCategory: 'In Progress',
      assignee: 'Alice',
      priority: 'Highest',
      storyPoints: 3,
      createdAt: daysAgo(7),
      updatedAt: daysAgo(4),
      isBlocked: true,
    }));

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    expect(report.highRiskIssues).toHaveLength(8);
    expect(report.allIssueRisks).toHaveLength(10);
    const ninth = report.allIssueRisks.find((i) => i.key === 'SP-608');
    const panelRisk = analyzeIssueRisk('SP-608', issues, { now: FIXED_NOW });
    expect(ninth).toBeDefined();
    expect(ninth!.riskScore).toBe(panelRisk!.riskScore);
  });

  it('scores Done issues at 0 risk in analyzeIssueRisk and keeps dependents blocked when a blocker is deferred rather than resolved', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-701',
        summary: 'Mid-sprint blocker A',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Highest',
        storyPoints: 5,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
        addedMidSprint: true,
        blocks: ['SP-702'],
      },
      {
        key: 'SP-702',
        summary: 'Downstream B without explicit isBlocked flag',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 3,
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        isBlockedBy: ['SP-701'],
      },
      {
        key: 'SP-703',
        summary: 'Completed urgent mid-sprint item',
        status: 'Done',
        statusCategory: 'Done',
        assignee: 'Carol',
        priority: 'Highest',
        storyPoints: 3,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
        addedMidSprint: true,
      },
    ];

    const doneRisk = analyzeIssueRisk('SP-703', issues, { now: FIXED_NOW });
    expect(doneRisk!.riskScore).toBe(0);
    expect(doneRisk!.riskLevel).toBe('Low');

    const deferredResult = simulateIntervention(
      issues,
      { deferredMidSprintKeys: ['SP-701'] },
      { now: FIXED_NOW },
      true
    );
    expect(deferredResult.unblockedKeys).toEqual([]);
    expect(deferredResult.simulated.isDemoData).toBe(true);
    const bAfterDefer = deferredResult.simulatedIssues.find((i) => i.key === 'SP-702');
    expect(bAfterDefer?.isBlockedBy).toEqual(['SP-701']);
    expect(deferredResult.simulated.allIssueRisks.find((i) => i.key === 'SP-702')?.reasons).toContain(
      'Blocked'
    );
  });

  it('preserves provenance and partial flags inside generateStandupBrief', () => {
    const report = analyzeSprint([], { now: FIXED_NOW }, false);
    const brief = generateStandupBrief(report, [], null, {
      dataLabel: 'LIVE PROJECT SAMPLE',
      isPartial: true,
      fallbackReason: 'Active sprint JQL unavailable; showing recent project issues.',
    });
    expect(brief).toContain('[LIVE PROJECT SAMPLE | Partial Coverage]');
    expect(brief).toContain('Active sprint JQL unavailable');
  });

  it('treats an issue whose only isBlockedBy blocker is already Done in the dataset as unblocked and exports exact 2-decimal penalties', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-801',
        summary: 'Upstream done task',
        status: 'Done',
        statusCategory: 'Done',
        assignee: 'Alice',
        priority: 'High',
        storyPoints: 3,
        createdAt: daysAgo(5),
        updatedAt: daysAgo(1),
        blocks: ['SP-802'],
      },
      {
        key: 'SP-802',
        summary: 'Downstream active task',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Bob',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
        isBlockedBy: ['SP-801'],
      },
      {
        key: 'SP-803',
        summary: 'Mid-sprint small addition',
        status: 'To Do',
        statusCategory: 'To Do',
        assignee: 'Carol',
        priority: 'Low',
        storyPoints: 1,
        createdAt: daysAgo(1),
        updatedAt: daysAgo(0),
        addedMidSprint: true,
      },
    ];

    const report = analyzeSprint(issues, { now: FIXED_NOW });
    const staleDim = report.dimensions.find((d) => d.id === 'staleBlocked');
    expect(staleDim!.score).toBe(0);
    expect(report.allIssueRisks.find((i) => i.key === 'SP-802')?.reasons).not.toContain('Blocked');

    const exactSum = report.dimensions.reduce((acc, d) => acc + d.weightedPenalty, 0);
    expect(Math.round(100 - exactSum)).toBe(report.overallHealth);
  });

  it('exports exact two-decimal weightedPenalty values without premature rounding drift', () => {
    const issues: SprintIssue[] = [
      {
        key: 'SP-851',
        summary: 'Active 1',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-852',
        summary: 'Active 2',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
      },
      {
        key: 'SP-853',
        summary: 'Active 3 (over limit)',
        status: 'In Progress',
        statusCategory: 'In Progress',
        assignee: 'Alice',
        priority: 'Medium',
        storyPoints: 2,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(0),
      },
    ];
    // 3 in progress / 2 limit => wipScore = clamp((1.5 - 1)*55 + 15) = clamp(42.5) = 43
    // 43 * 0.28 = 12.04 exactly (would fail if rounded to 12 or 12.0)
    const report = analyzeSprint(issues, { now: FIXED_NOW, wipLimitPerAssignee: 2 });
    const wipDim = report.dimensions.find((d) => d.id === 'wip');
    expect(wipDim!.score).toBe(43);
    expect(wipDim!.weightedPenalty).toBe(12.04);
    expect(report.overallHealth).toBe(Math.round(100 - 12.04));
  });
});
