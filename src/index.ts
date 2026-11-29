import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  analyzeIssueRisk,
  analyzeSprint,
  computeBlockedCascade,
  type BlockedCascadeResult,
  type SprintAnalyticsReport,
  type SprintIssue,
  type StatusCategory,
} from './analytics';

const resolver = new Resolver();

interface JiraIssueLinkRaw {
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: { key?: string };
  outwardIssue?: { key?: string };
}

interface JiraIssueRaw {
  key: string;
  fields: {
    summary?: string;
    status?: {
      name?: string;
      statusCategory?: { name?: string };
    };
    assignee?: { displayName?: string } | null;
    priority?: { name?: string };
    created?: string;
    updated?: string;
    labels?: string[];
    customfield_10016?: number; // Common Jira Software story points field
    issuelinks?: JiraIssueLinkRaw[];
  };
}

function mapStatusCategory(name?: string): StatusCategory {
  if (name === 'Done') return 'Done';
  if (name === 'In Progress') return 'In Progress';
  return 'To Do';
}

function mapJiraIssue(raw: JiraIssueRaw): SprintIssue {
  const fields = raw.fields ?? {};
  const labels = fields.labels ?? [];
  const statusName = fields.status?.name ?? 'To Do';
  const isBlocked =
    labels.some((l) => l.toLowerCase().includes('block')) ||
    statusName.toLowerCase().includes('block');

  const blocks: string[] = [];
  const isBlockedBy: string[] = [];
  for (const link of fields.issuelinks ?? []) {
    const typeName = (link.type?.name ?? '').toLowerCase();
    if (typeName.includes('block')) {
      if (link.outwardIssue?.key) blocks.push(link.outwardIssue.key);
      if (link.inwardIssue?.key) isBlockedBy.push(link.inwardIssue.key);
    }
  }

  return {
    key: raw.key,
    summary: fields.summary ?? 'Untitled issue',
    status: statusName,
    statusCategory: mapStatusCategory(fields.status?.statusCategory?.name),
    assignee: fields.assignee?.displayName ?? null,
    priority: fields.priority?.name ?? 'Medium',
    storyPoints: typeof fields.customfield_10016 === 'number' ? fields.customfield_10016 : 0,
    createdAt: fields.created ?? new Date().toISOString(),
    updatedAt: fields.updated ?? new Date().toISOString(),
    isBlocked,
    blocks,
    isBlockedBy,
  };
}

function buildDemoIssues(projectKey: string): SprintIssue[] {
  const now = Date.now();
  const daysAgo = (d: number) => new Date(now - d * 24 * 60 * 60 * 1000).toISOString();

  return [
    {
      key: `${projectKey}-101`,
      summary: 'OAuth token refresh race condition (Blocked by Infra)',
      status: 'Blocked',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'Highest',
      storyPoints: 5,
      createdAt: daysAgo(7),
      updatedAt: daysAgo(4),
      isBlocked: true,
      blocks: [`${projectKey}-102`, `${projectKey}-104`],
    },
    {
      key: `${projectKey}-102`,
      summary: 'Migrate sprint burndown query to paginated JQL',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'High',
      storyPoints: 5,
      createdAt: daysAgo(6),
      updatedAt: daysAgo(4),
      blocks: [`${projectKey}-103`],
      isBlockedBy: [`${projectKey}-101`],
    },
    {
      key: `${projectKey}-103`,
      summary: 'Add Forge UI Kit risk breakdown table',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'Medium',
      storyPoints: 3,
      createdAt: daysAgo(2),
      updatedAt: daysAgo(0),
      addedMidSprint: true,
    },
    {
      key: `${projectKey}-104`,
      summary: 'Unassigned hotfix for webhook retry',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: null,
      priority: 'High',
      storyPoints: 2,
      createdAt: daysAgo(1),
      updatedAt: daysAgo(0),
      addedMidSprint: true,
    },
    {
      key: `${projectKey}-105`,
      summary: 'Set up Vitest unit tests for analytics engine',
      status: 'Done',
      statusCategory: 'Done',
      assignee: 'Samira Chen',
      priority: 'Medium',
      storyPoints: 3,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(1),
    },
    {
      key: `${projectKey}-106`,
      summary: 'Update manifest scopes to least privilege',
      status: 'Done',
      statusCategory: 'Done',
      assignee: 'Samira Chen',
      priority: 'Low',
      storyPoints: 1,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(2),
    },
  ];
}

export async function fetchProjectIssues(projectKey: string): Promise<{
  issues: SprintIssue[];
  isDemoData: boolean;
}> {
  try {
    const jql = `project = "${projectKey}" ORDER BY updated DESC`;
    const response = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/search/jql?jql=${jql}&maxResults=50&fields=summary,status,assignee,priority,created,updated,labels,customfield_10016,issuelinks`,
        { headers: { Accept: 'application/json' } }
      );

    if (!response.ok) {
      return { issues: buildDemoIssues(projectKey), isDemoData: true };
    }

    const data = (await response.json()) as { issues?: JiraIssueRaw[] };
    const rawIssues = data.issues ?? [];
    if (rawIssues.length === 0) {
      return { issues: buildDemoIssues(projectKey), isDemoData: true };
    }

    return {
      issues: rawIssues.map(mapJiraIssue),
      isDemoData: false,
    };
  } catch {
    return { issues: buildDemoIssues(projectKey), isDemoData: true };
  }
}

resolver.define(
  'getSprintAnalytics',
  async ({
    context,
    payload,
  }): Promise<SprintAnalyticsReport & { cascades: BlockedCascadeResult[]; issues: SprintIssue[] }> => {
    const extension = context.extension as { project?: { key?: string } } | undefined;
    const projectKey = extension?.project?.key ?? 'DEMO';
    const forceDemo = Boolean((payload as { forceDemo?: boolean } | undefined)?.forceDemo);
    const { issues, isDemoData } = forceDemo
      ? { issues: buildDemoIssues(projectKey), isDemoData: true }
      : await fetchProjectIssues(projectKey);
    const report = analyzeSprint(issues, {}, isDemoData);
    const cascades = issues
      .map((issue) => computeBlockedCascade(issue.key, issues))
      .filter((c) => c.blastRadiusScore > 0)
      .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore)
      .slice(0, 8);

    return {
      ...report,
      cascades,
      issues,
    };
  }
);

resolver.define('getIssueRisk', async ({ context }) => {
  const extension = context.extension as {
    project?: { key?: string };
    issue?: { key?: string };
  } | undefined;
  const projectKey = extension?.project?.key ?? 'DEMO';
  const issueKey = extension?.issue?.key;
  const { issues, isDemoData } = await fetchProjectIssues(projectKey);
  const report = analyzeSprint(issues, {}, isDemoData);
  const issueRisk = issueKey ? analyzeIssueRisk(issueKey, issues) : null;
  const matchedIssue = issueKey
    ? report.highRiskIssues.find((item) => item.key === issueKey) ?? null
    : null;

  return {
    issueKey: issueKey ?? null,
    issueRisk,
    matchedIssue,
    report,
  };
});

resolver.define(
  'flagHighRiskIssue',
  async ({ payload }: { payload?: { issueKey?: string; forceDemo?: boolean } }) => {
    const issueKey = payload?.issueKey?.trim();
    const forceDemo = Boolean(payload?.forceDemo);

    if (forceDemo || !issueKey) {
      return {
        ok: true,
        demo: true,
        message: `Simulated adding label sprint-risk to ${issueKey || 'KAN-101'}`,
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
    payload,
  }: {
    payload?: { issueKey?: string; brief?: string; forceDemo?: boolean };
  }) => {
    const issueKey = payload?.issueKey?.trim();
    const brief = payload?.brief?.trim() ?? '';
    const forceDemo = Boolean(payload?.forceDemo);

    if (forceDemo || !issueKey) {
      return {
        ok: true,
        demo: true,
        message: `Simulated posting Daily Standup Risk Brief comment to ${issueKey || 'KAN-101'}`,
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
