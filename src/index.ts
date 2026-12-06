import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  analyzeIssueRisk,
  analyzeSprint,
  computeBlockedCascade,
  type BlockedCascadeResult,
  type SprintAnalyticsReport,
  type SprintIssue,
} from './analytics';
import {
  buildDemoIssues,
  fetchProjectIssues,
  fetchSingleIssue,
  mapJiraIssue,
  sanitizeIssueKey,
  sanitizeProjectKey,
  type DataSource,
  type ProjectFetchError,
  type ProjectFetchResult,
} from './jira';
import { getBlockedCascade, getSprintHealth } from './rovo';

export { buildDemoIssues, fetchProjectIssues, mapJiraIssue, sanitizeIssueKey, sanitizeProjectKey };
export type { DataSource, ProjectFetchError };

const resolver = new Resolver();
const MAX_BRIEF_LENGTH = 4000;

export interface ProjectReportPayload extends SprintAnalyticsReport {
  projectKey: string;
  dataSource: DataSource;
  isPartial: boolean;
  storyPointsAvailable: boolean;
  sprintName?: string;
  sprintNames?: string[];
  fallbackReason?: string;
  error?: ProjectFetchError;
  cascades: BlockedCascadeResult[];
  issues: SprintIssue[];
}

function readContextProjectKey(context: unknown): string | null {
  const ext = (context as { extension?: { project?: { key?: unknown } } } | undefined)?.extension;
  return sanitizeProjectKey(ext?.project?.key);
}

resolver.define(
  'getSprintAnalytics',
  async ({ context, payload }): Promise<ProjectReportPayload> => {
    const rawForceDemo = (payload as { forceDemo?: unknown } | undefined)?.forceDemo;
    const forceDemo = rawForceDemo === true;
    const contextProjectKey = readContextProjectKey(context);

    if (!contextProjectKey && !forceDemo) {
      const emptyReport = analyzeSprint([], {}, false);
      return {
        ...emptyReport,
        projectKey: 'UNKNOWN',
        dataSource: 'jira_error',
        isPartial: false,
        storyPointsAvailable: false,
        error: {
          code: 'MISSING_PROJECT_CONTEXT',
          message:
            'Forge did not provide a Jira project context. Open SprintPulse from a Jira Project sidebar or load the deterministic demo scenario.',
        },
        cascades: [],
        issues: [],
      };
    }

    const projectKey = contextProjectKey ?? 'DEMO';
    const fetched: ProjectFetchResult = forceDemo
      ? {
          issues: buildDemoIssues(projectKey),
          isDemoData: true,
          isPartial: false,
          storyPointsAvailable: true,
          cascadeCoverage: 'in_sprint_links_only',
          dataSource: 'demo_dataset',
          sprintName: `${projectKey} Demo Sprint`,
          sprintNames: [`${projectKey} Demo Sprint`],
        }
      : await fetchProjectIssues(projectKey);

    const report = analyzeSprint(fetched.issues, {}, fetched.isDemoData);
    const cascades = fetched.issues
      .filter((issue) => issue.statusCategory !== 'Done')
      .map((issue) => computeBlockedCascade(issue.key, fetched.issues))
      .filter((c) => c.blastRadiusScore > 0)
      .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore)
      .slice(0, 8);

    return {
      ...report,
      projectKey,
      dataSource: fetched.dataSource,
      isPartial: fetched.isPartial,
      storyPointsAvailable: fetched.storyPointsAvailable,
      sprintName: fetched.sprintName,
      sprintNames: fetched.sprintNames,
      fallbackReason: fetched.fallbackReason,
      error: fetched.error,
      cascades,
      issues: fetched.issues,
    };
  }
);

resolver.define('getIssueRisk', async ({ context, payload }) => {
  const ext = (context as {
    extension?: { project?: { key?: unknown }; issue?: { key?: unknown } };
  } | undefined)?.extension;
  const forceDemo = (payload as { forceDemo?: unknown } | undefined)?.forceDemo === true;
  const contextProjectKey = sanitizeProjectKey(ext?.project?.key);
  const issueKey = sanitizeIssueKey(ext?.issue?.key);

  if (!contextProjectKey && !forceDemo) {
    return {
      issueKey: issueKey ?? null,
      dataSource: 'jira_error' as DataSource,
      error: {
        code: 'MISSING_PROJECT_CONTEXT',
        message: 'Forge issue context did not provide a valid Jira project key.',
      },
      issueRisk: null,
      matchedIssue: null,
      report: analyzeSprint([], {}, false),
    };
  }

  const projectKey = contextProjectKey ?? 'DEMO';
  const fetched: ProjectFetchResult = forceDemo
    ? {
        issues: buildDemoIssues(projectKey),
        isDemoData: true,
        isPartial: false,
        storyPointsAvailable: true,
        cascadeCoverage: 'in_sprint_links_only',
        dataSource: 'demo_dataset',
      }
    : await fetchProjectIssues(projectKey);

  const issues = [...fetched.issues];
  if (!forceDemo && fetched.dataSource !== 'jira_error' && issueKey && !issues.some((i) => i.key === issueKey)) {
    const direct = await fetchSingleIssue(issueKey);
    if (direct.status === 'found' && direct.issue) {
      issues.push(direct.issue);
    }
  }

  const report = analyzeSprint(issues, {}, fetched.isDemoData);
  const issueRisk = issueKey ? analyzeIssueRisk(issueKey, issues) : null;
  const matchedIssue = issueKey
    ? report.allIssueRisks.find((item) => item.key === issueKey) ?? null
    : null;

  return {
    issueKey: issueKey ?? null,
    dataSource: fetched.dataSource,
    isPartial: fetched.isPartial,
    error: fetched.error,
    issueRisk,
    matchedIssue,
    report,
  };
});

resolver.define(
  'runRovoDiagnostic',
  async ({
    context,
    payload,
  }: {
    context: { extension?: unknown };
    payload?: { action?: unknown; issueKey?: unknown; forceDemo?: unknown };
  }) => {
    const forceDemo = payload?.forceDemo === true;
    const contextProjectKey = readContextProjectKey(context);
    const projectKey = contextProjectKey ?? 'DEMO';
    const action =
      payload?.action === 'get-blocked-cascade' ? 'get-blocked-cascade' : 'get-sprint-health';

    if (!contextProjectKey && !forceDemo) {
      return {
        agent: 'SprintPulse Risk Coach',
        snapshotScope: 'error_boundary',
        actionCalled: action,
        result: {
          error: 'MISSING_PROJECT_CONTEXT',
          message: 'No Jira project context available for live Rovo diagnostic.',
        },
      };
    }

    if (forceDemo) {
      const demoIssues = buildDemoIssues(projectKey);
      if (action === 'get-blocked-cascade') {
        const key = sanitizeIssueKey(payload?.issueKey) ?? `${projectKey}-101`;
        const cascade = computeBlockedCascade(key, demoIssues);
        return {
          agent: 'SprintPulse Risk Coach',
          snapshotScope: 'demo_baseline',
          actionCalled: 'get-blocked-cascade',
          result: {
            issueKey: cascade.issueKey,
            dataSource: 'demo_dataset',
            rootInAnalyzedScope: demoIssues.some((i) => i.key === key),
            rootInInitialSlice: demoIssues.some((i) => i.key === key),
            directBlockedCount: cascade.directBlocked.length,
            transitiveBlockedCount: cascade.transitiveBlocked.length,
            maxDepth: cascade.maxDepth,
            downstreamIssues: cascade.transitiveBlocked,
            isDemoData: true,
          },
        };
      }
      const report = analyzeSprint(demoIssues, {}, true);
      const scoreMap = Object.fromEntries(report.dimensions.map((d) => [d.id, d.score]));
      const penaltyMap = Object.fromEntries(
        report.dimensions.map((d) => [d.id, d.weightedPenalty])
      );
      return {
        agent: 'SprintPulse Risk Coach',
        snapshotScope: 'demo_baseline',
        actionCalled: 'get-sprint-health',
        result: {
          projectKey,
          dataSource: 'demo_dataset',
          healthScore: report.overallHealth,
          status: report.healthStatus.toUpperCase().replace(' ', '_'),
          dimensionScores: {
            wipOverload: scoreMap.wip ?? 0,
            staleAndBlocked: scoreMap.staleBlocked ?? 0,
            scopeCreep: scoreMap.scopeCreep ?? 0,
            cycleTimeOutliers: scoreMap.cycleTime ?? 0,
          },
          weightedPenalties: {
            wipOverload: penaltyMap.wip ?? 0,
            staleAndBlocked: penaltyMap.staleBlocked ?? 0,
            scopeCreep: penaltyMap.scopeCreep ?? 0,
            cycleTimeOutliers: penaltyMap.cycleTime ?? 0,
          },
          topRiskyIssues: report.highRiskIssues.slice(0, 5),
          recommendations: report.recommendations,
          isDemoData: true,
        },
      };
    }

    if (action === 'get-blocked-cascade') {
      const targetKey = sanitizeIssueKey(payload?.issueKey);
      if (!targetKey) {
        return {
          agent: 'SprintPulse Risk Coach',
          snapshotScope: 'live_baseline',
          actionCalled: 'get-blocked-cascade',
          result: {
            error: 'MISSING_ISSUE_KEY',
            message: 'Select a valid issue key before running cascade inspection.',
          },
        };
      }
      const result = await getBlockedCascade({ issueKey: targetKey });
      return {
        agent: 'SprintPulse Risk Coach',
        snapshotScope: 'live_baseline',
        actionCalled: 'get-blocked-cascade',
        result,
      };
    }

    const result = await getSprintHealth({ projectKey });
    return {
      agent: 'SprintPulse Risk Coach',
      snapshotScope: 'live_baseline',
      actionCalled: 'get-sprint-health',
      result,
    };
  }
);

resolver.define(
  'flagHighRiskIssue',
  async ({
    context,
    payload,
  }: {
    context?: unknown;
    payload?: { issueKey?: unknown; forceDemo?: unknown };
  }) => {
    const issueKey = sanitizeIssueKey(payload?.issueKey);
    const forceDemo = payload?.forceDemo === true;
    const contextProjectKey = readContextProjectKey(context);

    if (!issueKey) {
      return {
        ok: false,
        demo: false,
        message: 'Invalid or missing issue key. Select an analyzed issue first.',
      };
    }

    if (forceDemo) {
      return {
        ok: true,
        demo: true,
        message: `Simulated adding label sprint-risk to ${issueKey}`,
      };
    }

    if (!contextProjectKey) {
      return {
        ok: false,
        demo: false,
        message: 'Missing Jira project context for live write-back.',
      };
    }

    if (!issueKey.startsWith(`${contextProjectKey}-`)) {
      return {
        ok: false,
        demo: false,
        message: `Destination rejected: ${issueKey} does not belong to project ${contextProjectKey}.`,
      };
    }

    try {
      const response = await api.asUser().requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          update: {
            labels: [{ add: 'sprint-risk' }],
          },
        }),
      });

      if (!response.ok) {
        return {
          ok: false,
          demo: false,
          message: `Jira API returned ${response.status} while adding sprint-risk to ${issueKey}`,
        };
      }

      return {
        ok: true,
        demo: false,
        message: `Added label sprint-risk to ${issueKey}`,
      };
    } catch (error) {
      return {
        ok: false,
        demo: false,
        message: `Failed to flag ${issueKey}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }
);

resolver.define(
  'postStandupComment',
  async ({
    context,
    payload,
  }: {
    context?: unknown;
    payload?: { issueKey?: unknown; brief?: unknown; forceDemo?: unknown };
  }) => {
    const issueKey = sanitizeIssueKey(payload?.issueKey);
    const brief = typeof payload?.brief === 'string' ? payload.brief.trim() : '';
    const forceDemo = payload?.forceDemo === true;
    const contextProjectKey = readContextProjectKey(context);

    if (!issueKey) {
      return {
        ok: false,
        demo: false,
        message: 'Invalid or missing destination issue key. Select a target issue before posting.',
      };
    }

    if (!brief) {
      return {
        ok: false,
        demo: false,
        message: 'Standup brief cannot be empty.',
      };
    }

    if (brief.length > MAX_BRIEF_LENGTH) {
      return {
        ok: false,
        demo: false,
        message: `Standup brief exceeds ${MAX_BRIEF_LENGTH} characters.`,
      };
    }

    if (forceDemo) {
      return {
        ok: true,
        demo: true,
        message: `Simulated posting Daily Standup Risk Brief comment to ${issueKey}`,
      };
    }

    if (!contextProjectKey) {
      return {
        ok: false,
        demo: false,
        message: 'Missing Jira project context for live write-back.',
      };
    }

    if (!issueKey.startsWith(`${contextProjectKey}-`)) {
      return {
        ok: false,
        demo: false,
        message: `Destination rejected: ${issueKey} does not belong to project ${contextProjectKey}.`,
      };
    }

    try {
      const response = await api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            body: {
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: brief }],
                },
              ],
            },
          }),
        });

      if (!response.ok) {
        return {
          ok: false,
          demo: false,
          message: `Jira API returned ${response.status} while posting standup brief to ${issueKey}`,
        };
      }

      return {
        ok: true,
        demo: false,
        message: `Posted Daily Standup Risk Brief to ${issueKey}`,
      };
    } catch (error) {
      return {
        ok: false,
        demo: false,
        message: `Failed to post comment to ${issueKey}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      };
    }
  }
);

export const handler = resolver.getDefinitions();
