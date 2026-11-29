import { analyzeSprint, computeBlockedCascade } from './analytics';
import { fetchProjectIssues } from './index';

export interface RovoActionPayload {
  projectKey?: string;
  issueKey?: string;
  context?: {
    jira?: {
      projectKey?: string;
      issueKey?: string;
    };
  };
}

/**
 * Rovo action handler: `get-sprint-health`
 * Returns deterministic 0-100 Sprint Health Score and penalty breakdown for a Jira project.
 */
export async function getSprintHealth(payload: RovoActionPayload) {
  const projectKey = (
    payload.projectKey ??
    payload.context?.jira?.projectKey ??
    ''
  ).trim();

  if (!projectKey) {
    return {
      error: 'MISSING_PROJECT_KEY',
      message: 'Please provide a valid Jira projectKey (e.g. PROJ).',
    };
  }

  const { issues, isDemoData } = await fetchProjectIssues(projectKey);
  const report = analyzeSprint(issues, {}, isDemoData);

  const dimMap = Object.fromEntries(report.dimensions.map((d) => [d.id, d.score]));

  return {
    projectKey,
    healthScore: report.overallHealth,
    status: report.healthStatus.toUpperCase().replace(' ', '_'),
    totalIssues: report.totalIssues,
    inProgressCount: report.inProgressCount,
    doneCount: report.doneCount,
    isDemoData: report.isDemoData,
    penalties: {
      wipOverload: dimMap.wip ?? 0,
      blockedCascade: dimMap.staleBlocked ?? 0,
      scopeCreep: dimMap.scopeCreep ?? 0,
      cycleTimeOutliers: dimMap.cycleTime ?? 0,
    },
    topRiskyIssues: report.highRiskIssues.slice(0, 5).map((item) => ({
      key: item.key,
      summary: item.summary,
      riskScore: item.riskScore,
      driver: item.reasons.join('; '),
    })),
    recommendations: report.recommendations.map((r) => ({
      priority: r.priority,
      title: r.title,
      action: r.action,
    })),
  };
}

/**
 * Rovo action handler: `get-blocked-cascade`
 * Traverses Jira issue links to compute downstream blocked-issue blast radius.
 */
export async function getBlockedCascade(payload: RovoActionPayload) {
  const issueKey = (
    payload.issueKey ??
    payload.context?.jira?.issueKey ??
    ''
  ).trim();

  if (!issueKey) {
    return {
      error: 'MISSING_ISSUE_KEY',
      message: 'Please provide a valid Jira issueKey (e.g. PROJ-104).',
    };
  }

  const projectKey = issueKey.includes('-') ? issueKey.split('-')[0] : 'DEMO';
  const { issues, isDemoData } = await fetchProjectIssues(projectKey);
  const cascade = computeBlockedCascade(issueKey, issues);

  return {
    issueKey: cascade.issueKey,
    directBlockedCount: cascade.directBlocked.length,
    transitiveBlockedCount: cascade.transitiveBlocked.length,
    maxDepth: cascade.maxDepth,
    downstreamIssues: cascade.transitiveBlocked,
    isDemoData,
  };
}

export const getSprintHealthHandler = getSprintHealth;
export const getBlockedCascadeHandler = getBlockedCascade;
