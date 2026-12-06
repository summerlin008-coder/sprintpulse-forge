import type { BlockedCascadeResult, SprintAnalyticsReport } from './analytics';

export interface RovoSprintHealthResult {
  projectKey: string;
  dataSource: string;
  isPartial?: boolean;
  storyPointsAvailable?: boolean;
  cascadeCoverage?: 'in_sprint_links_only' | 'partial_pagination';
  sprintName?: string;
  sprintIds?: Array<number | string>;
  sprintNames?: string[];
  fallbackReason?: string;
  healthScore: number | null;
  status: string;
  totalIssues: number;
  inProgressCount: number;
  doneCount: number;
  isDemoData: boolean;
  message?: string;
  /** Raw 0-100 risk intensity per dimension (100 = worst) */
  dimensionScores?: {
    wipOverload: number;
    staleAndBlocked: number;
    scopeCreep: number;
    cycleTimeOutliers: number;
  };
  /** Exact health-point deductions (out of 100 total) subtracted from Sprint Health */
  weightedPenalties?: {
    wipOverload: number;
    staleAndBlocked: number;
    scopeCreep: number;
    cycleTimeOutliers: number;
  };
  /** Weighted health-point deductions (aligned with weightedPenalties) */
  penalties?: {
    wipOverload: number;
    staleAndBlocked: number;
    scopeCreep: number;
    cycleTimeOutliers: number;
  };
  topRiskyIssues?: Array<{
    key: string;
    summary: string;
    riskScore: number;
    blastRadiusCount: number;
    driver: string;
  }>;
  recommendations?: Array<{
    priority: 'High' | 'Medium' | 'Low';
    title: string;
    action: string;
  }>;
}

export interface RovoBlockedCascadeResult {
  issueKey: string;
  dataSource: string;
  rootInAnalyzedScope: boolean;
  rootInInitialSlice: boolean;
  isPartial?: boolean;
  cascadeCoverage?: 'in_sprint_links_only' | 'partial_pagination';
  coverageNote: string;
  directBlockedCount: number;
  transitiveBlockedCount: number;
  maxDepth: number;
  downstreamIssues: string[];
  isDemoData: boolean;
}

export function formatSprintHealthResponse(params: {
  projectKey: string;
  dataSource: string;
  isPartial?: boolean;
  storyPointsAvailable?: boolean;
  cascadeCoverage?: 'in_sprint_links_only' | 'partial_pagination';
  sprintName?: string;
  sprintIds?: Array<number | string>;
  sprintNames?: string[];
  fallbackReason?: string;
  report: SprintAnalyticsReport;
}): RovoSprintHealthResult {
  const {
    projectKey,
    dataSource,
    isPartial,
    storyPointsAvailable,
    cascadeCoverage,
    sprintName,
    sprintIds,
    sprintNames,
    fallbackReason,
    report,
  } = params;

  if (dataSource === 'jira_empty' || report.totalIssues === 0) {
    return {
      projectKey,
      dataSource,
      isPartial,
      storyPointsAvailable,
      cascadeCoverage,
      sprintName,
      sprintIds,
      sprintNames,
      fallbackReason,
      healthScore: null,
      status: 'NO_ACTIVE_ISSUES',
      totalIssues: 0,
      inProgressCount: 0,
      doneCount: 0,
      isDemoData: report.isDemoData,
      message: `No active issues found for project ${projectKey}. Populate an active sprint before scoring release readiness.`,
    };
  }

  const scoreMap = Object.fromEntries(report.dimensions.map((d) => [d.id, d.score]));
  const penaltyMap = Object.fromEntries(
    report.dimensions.map((d) => [d.id, d.weightedPenalty])
  );

  const weightedPenalties = {
    wipOverload: penaltyMap.wip ?? 0,
    staleAndBlocked: penaltyMap.staleBlocked ?? 0,
    scopeCreep: penaltyMap.scopeCreep ?? 0,
    cycleTimeOutliers: penaltyMap.cycleTime ?? 0,
  };

  return {
    projectKey,
    dataSource,
    isPartial,
    storyPointsAvailable,
    cascadeCoverage,
    sprintName,
    sprintIds,
    sprintNames,
    fallbackReason,
    healthScore: report.overallHealth,
    status: report.healthStatus.toUpperCase().replace(' ', '_'),
    totalIssues: report.totalIssues,
    inProgressCount: report.inProgressCount,
    doneCount: report.doneCount,
    isDemoData: report.isDemoData,
    dimensionScores: {
      wipOverload: scoreMap.wip ?? 0,
      staleAndBlocked: scoreMap.staleBlocked ?? 0,
      scopeCreep: scoreMap.scopeCreep ?? 0,
      cycleTimeOutliers: scoreMap.cycleTime ?? 0,
    },
    weightedPenalties,
    penalties: weightedPenalties,
    topRiskyIssues: report.highRiskIssues.slice(0, 5).map((item) => ({
      key: item.key,
      summary: item.summary,
      riskScore: item.riskScore,
      blastRadiusCount: item.blastRadiusCount,
      driver: item.reasons.join('; '),
    })),
    recommendations: report.recommendations.map((r) => ({
      priority: r.priority,
      title: r.title,
      action: r.action,
    })),
  };
}

export function formatBlockedCascadeResponse(params: {
  cascade: BlockedCascadeResult;
  dataSource: string;
  isDemoData: boolean;
  rootInAnalyzedScope?: boolean;
  rootInInitialSlice?: boolean;
  isPartial?: boolean;
  cascadeCoverage?: 'in_sprint_links_only' | 'partial_pagination';
}): RovoBlockedCascadeResult {
  const {
    cascade,
    dataSource,
    isDemoData,
    rootInAnalyzedScope = true,
    rootInInitialSlice = true,
    isPartial = false,
    cascadeCoverage = isPartial ? 'partial_pagination' : 'in_sprint_links_only',
  } = params;
  return {
    issueKey: cascade.issueKey,
    dataSource,
    rootInAnalyzedScope,
    rootInInitialSlice,
    isPartial,
    cascadeCoverage,
    coverageNote: isPartial
      ? 'Reachable via loaded links only; pagination cap reached so unexamined downstream issues may exist.'
      : 'Reachable via loaded sprint/project links; links outside loaded project/sprint scope are not traversed.',
    directBlockedCount: cascade.directBlocked.length,
    transitiveBlockedCount: cascade.transitiveBlocked.length,
    maxDepth: cascade.maxDepth,
    downstreamIssues: cascade.transitiveBlocked,
    isDemoData,
  };
}
