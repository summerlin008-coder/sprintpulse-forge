import { describe, expect, it } from 'vitest';
import {
  analyzeIssueRisk,
  analyzeSprint,
  computeBlockedCascade,
  generateStandupBrief,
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
});
