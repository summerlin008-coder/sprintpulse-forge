import api, { route } from '@forge/api';
import type { SprintIssue, StatusCategory } from './analytics';

export interface JiraIssueLinkRaw {
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: { key?: string };
  outwardIssue?: { key?: string };
}

export interface JiraSprintFieldRaw {
  id?: number;
  name?: string;
  state?: string;
  startDate?: string;
  endDate?: string;
}

export interface JiraIssueRaw {
  key: string;
  fields: Record<string, unknown> & {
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
    customfield_10016?: number;
    customfield_10020?: JiraSprintFieldRaw[];
    issuelinks?: JiraIssueLinkRaw[];
  };
}

export type DataSource =
  | 'jira_active_sprint'
  | 'jira_multi_sprint'
  | 'jira_project_fallback'
  | 'jira_empty'
  | 'demo_dataset'
  | 'jira_error';

export interface ProjectFetchError {
  code: string;
  status?: number;
  message: string;
}

export interface ProjectFetchResult {
  issues: SprintIssue[];
  isDemoData: boolean;
  isPartial: boolean;
  storyPointsAvailable: boolean;
  cascadeCoverage: 'in_sprint_links_only' | 'partial_pagination';
  dataSource: DataSource;
  sprintName?: string;
  sprintIds?: Array<number | string>;
  sprintNames?: string[];
  fallbackReason?: string;
  error?: ProjectFetchError;
}

export interface SingleIssueFetchResult {
  issue: SprintIssue | null;
  status: 'found' | 'not_found' | 'error';
  error?: ProjectFetchError;
}

const PROJECT_KEY_RE = /^[A-Z][A-Z0-9_]{0,31}$/;
const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{0,31}-\d+$/;
const MAX_JQL_PAGES = 5;
const JQL_PAGE_SIZE = 50;

export function sanitizeProjectKey(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return PROJECT_KEY_RE.test(cleaned) ? cleaned : null;
}

export function sanitizeIssueKey(raw?: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase();
  return ISSUE_KEY_RE.test(cleaned) ? cleaned : null;
}

export function mapStatusCategory(name?: string): StatusCategory {
  if (name === 'Done') return 'Done';
  if (name === 'In Progress') return 'In Progress';
  return 'To Do';
}

function extractStoryPoints(
  fields: JiraIssueRaw['fields'],
  preferredFieldId = 'customfield_10016'
): number {
  const candidates = [preferredFieldId, 'customfield_10016', 'customfield_10026'];
  for (const key of candidates) {
    const val = fields[key];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return 0;
}

function extractSprints(
  fields: JiraIssueRaw['fields'],
  preferredFieldId = 'customfield_10020'
): JiraSprintFieldRaw[] {
  const candidates = [preferredFieldId, 'customfield_10020'];
  for (const key of candidates) {
    const val = fields[key];
    if (Array.isArray(val)) return val as JiraSprintFieldRaw[];
  }
  return [];
}

export function mapJiraIssue(
  raw: JiraIssueRaw,
  fieldMap?: { storyPointsFieldId?: string; sprintFieldId?: string }
): SprintIssue {
  const fields = raw.fields ?? {};
  const labels = Array.isArray(fields.labels) ? fields.labels : [];
  const statusName = fields.status?.name ?? 'To Do';
  const isBlocked =
    labels.some((l) => l.toLowerCase().includes('block')) ||
    /\bblocked\b/i.test(statusName);

  const blocks: string[] = [];
  const isBlockedBy: string[] = [];
  for (const link of fields.issuelinks ?? []) {
    const typeName = (link.type?.name ?? '').toLowerCase();
    if (typeName.includes('block')) {
      if (link.outwardIssue?.key) blocks.push(link.outwardIssue.key);
      if (link.inwardIssue?.key) isBlockedBy.push(link.inwardIssue.key);
    }
  }

  const sprints = extractSprints(fields, fieldMap?.sprintFieldId);
  const activeSprint = sprints.find((s) => s.state === 'active') ?? sprints[0];

  return {
    key: raw.key,
    summary: fields.summary ?? 'Untitled issue',
    status: statusName,
    statusCategory: mapStatusCategory(fields.status?.statusCategory?.name),
    assignee: fields.assignee?.displayName ?? null,
    priority: fields.priority?.name ?? 'Medium',
    storyPoints: extractStoryPoints(fields, fieldMap?.storyPointsFieldId),
    createdAt: fields.created ?? new Date().toISOString(),
    updatedAt: fields.updated ?? new Date().toISOString(),
    sprintStartAt: activeSprint?.startDate,
    isBlocked,
    blocks,
    isBlockedBy,
  };
}

export function buildDemoIssues(projectKey: string, nowMs = Date.now()): SprintIssue[] {
  const safeKey = sanitizeProjectKey(projectKey) ?? 'DEMO';
  const daysAgo = (d: number) => new Date(nowMs - d * 24 * 60 * 60 * 1000).toISOString();
  const sprintStartAt = daysAgo(5);

  return [
    {
      key: `${safeKey}-101`,
      summary: 'OAuth token refresh race condition (Blocked by Infra)',
      status: 'Blocked',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'Highest',
      storyPoints: 5,
      createdAt: daysAgo(7),
      updatedAt: daysAgo(4),
      sprintStartAt,
      isBlocked: true,
      blocks: [`${safeKey}-102`, `${safeKey}-104`],
    },
    {
      key: `${safeKey}-102`,
      summary: 'Migrate sprint burndown query to paginated JQL',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'High',
      storyPoints: 5,
      createdAt: daysAgo(6),
      updatedAt: daysAgo(4),
      sprintStartAt,
      blocks: [`${safeKey}-103`],
      isBlockedBy: [`${safeKey}-101`],
    },
    {
      key: `${safeKey}-103`,
      summary: 'Add Forge UI Kit risk breakdown table',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: 'Alex Rivera',
      priority: 'Medium',
      storyPoints: 3,
      createdAt: daysAgo(2),
      updatedAt: daysAgo(0),
      sprintStartAt,
      addedMidSprint: true,
      isBlockedBy: [`${safeKey}-102`],
    },
    {
      key: `${safeKey}-104`,
      summary: 'Unassigned hotfix for webhook retry',
      status: 'In Progress',
      statusCategory: 'In Progress',
      assignee: null,
      priority: 'High',
      storyPoints: 2,
      createdAt: daysAgo(1),
      updatedAt: daysAgo(0),
      sprintStartAt,
      addedMidSprint: true,
      isBlockedBy: [`${safeKey}-101`],
    },
    {
      key: `${safeKey}-105`,
      summary: 'Set up Vitest unit tests for analytics engine',
      status: 'Done',
      statusCategory: 'Done',
      assignee: 'Samira Chen',
      priority: 'Medium',
      storyPoints: 3,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(1),
      sprintStartAt,
    },
    {
      key: `${safeKey}-106`,
      summary: 'Update manifest scopes to least privilege',
      status: 'Done',
      statusCategory: 'Done',
      assignee: 'Samira Chen',
      priority: 'Low',
      storyPoints: 1,
      createdAt: daysAgo(5),
      updatedAt: daysAgo(2),
      sprintStartAt,
    },
  ];
}

const JQL_FIELDS =
  'summary,status,assignee,priority,created,updated,labels,customfield_10016,customfield_10026,customfield_10020,issuelinks';

function hasNumericStoryPoints(rawIssues: JiraIssueRaw[]): boolean {
  return rawIssues.some(
    (raw) =>
      (typeof raw.fields?.customfield_10016 === 'number' &&
        Number.isFinite(raw.fields.customfield_10016)) ||
      (typeof raw.fields?.customfield_10026 === 'number' &&
        Number.isFinite(raw.fields.customfield_10026))
  );
}

async function queryAllJqlPages(
  jql: string,
  fieldList = JQL_FIELDS
): Promise<{
  ok: boolean;
  status: number;
  issues: JiraIssueRaw[];
  isPartial: boolean;
  errorMessage?: string;
}> {
  const allIssues: JiraIssueRaw[] = [];
  let nextPageToken: string | undefined;

  for (let page = 0; page < MAX_JQL_PAGES; page += 1) {
    const response = await api.asUser().requestJira(
      nextPageToken
        ? route`/rest/api/3/search/jql?jql=${jql}&maxResults=${JQL_PAGE_SIZE}&nextPageToken=${nextPageToken}&fields=${fieldList}`
        : route`/rest/api/3/search/jql?jql=${jql}&maxResults=${JQL_PAGE_SIZE}&fields=${fieldList}`,
      { headers: { Accept: 'application/json' } }
    );

    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        issues: allIssues,
        isPartial: allIssues.length > 0,
        errorMessage: `Jira REST API returned HTTP ${response.status}.`,
      };
    }

    const data = (await response.json()) as {
      issues?: JiraIssueRaw[];
      nextPageToken?: string;
    };
    const batch = data.issues ?? [];
    allIssues.push(...batch);
    nextPageToken = data.nextPageToken;

    if (!nextPageToken || batch.length === 0) {
      return {
        ok: true,
        status: response.status,
        issues: allIssues,
        isPartial: false,
      };
    }
  }

  return {
    ok: true,
    status: 200,
    issues: allIssues,
    isPartial: true,
  };
}

export async function fetchSingleIssue(issueKey: string): Promise<SingleIssueFetchResult> {
  const safeKey = sanitizeIssueKey(issueKey);
  if (!safeKey) {
    return {
      issue: null,
      status: 'error',
      error: {
        code: 'INVALID_ISSUE_KEY',
        message: `Invalid Jira issueKey "${issueKey}".`,
      },
    };
  }

  try {
    const response = await api
      .asUser()
      .requestJira(
        route`/rest/api/3/issue/${safeKey}?fields=summary,status,assignee,priority,created,updated,labels,customfield_10016,customfield_10026,customfield_10020,issuelinks`,
        { headers: { Accept: 'application/json' } }
      );

    if (response.status === 404) {
      return {
        issue: null,
        status: 'not_found',
        error: {
          code: 'ISSUE_NOT_FOUND',
          status: 404,
          message: `Jira issue ${safeKey} was not found or is inaccessible.`,
        },
      };
    }

    if (!response.ok) {
      return {
        issue: null,
        status: 'error',
        error: {
          code: 'JIRA_API_ERROR',
          status: response.status,
          message: `Jira REST API returned HTTP ${response.status} while inspecting ${safeKey}.`,
        },
      };
    }

    const raw = (await response.json()) as JiraIssueRaw;
    return {
      issue: mapJiraIssue(raw),
      status: 'found',
    };
  } catch (err) {
    return {
      issue: null,
      status: 'error',
      error: {
        code: 'JIRA_NETWORK_ERROR',
        message: err instanceof Error ? err.message : `Failed to fetch ${safeKey}.`,
      },
    };
  }
}

/**
 * Fetches paginated active sprint issues (falling back to recent project issues if no open sprint exists).
 * Preserves initial sprint query errors and never masks API errors as demo data.
 */
export async function fetchProjectIssues(
  projectKey: string,
  options: { allowDemoOnEmpty?: boolean } = {}
): Promise<ProjectFetchResult> {
  const safeKey = sanitizeProjectKey(projectKey);
  if (!safeKey) {
    return {
      issues: [],
      isDemoData: false,
      isPartial: false,
      storyPointsAvailable: false,
      cascadeCoverage: 'in_sprint_links_only',
      dataSource: 'jira_error',
      error: {
        code: 'INVALID_PROJECT_KEY',
        message: 'Invalid project key format. Expected alphanumeric Jira key (e.g. PROJ).',
      },
    };
  }

  try {
    const activeSprintRes = await queryAllJqlPages(
      `project = "${safeKey}" AND sprint in openSprints() ORDER BY updated DESC`
    );

    if (activeSprintRes.ok && activeSprintRes.issues.length > 0) {
      const sprintKeysSet = new Set<number | string>();
      const sprintNamesSet = new Set<string>();
      for (const raw of activeSprintRes.issues) {
        for (const s of extractSprints(raw.fields ?? {})) {
          if (s.state === 'active') {
            if (typeof s.id === 'number') sprintKeysSet.add(s.id);
            else if (s.name) sprintKeysSet.add(s.name);
            if (s.name) sprintNamesSet.add(s.name);
          }
        }
      }
      const sprintIds = Array.from(sprintKeysSet);
      const sprintNames = Array.from(sprintNamesSet);
      return {
        issues: activeSprintRes.issues.map((raw) => mapJiraIssue(raw)),
        isDemoData: false,
        isPartial: activeSprintRes.isPartial,
        storyPointsAvailable: hasNumericStoryPoints(activeSprintRes.issues),
        cascadeCoverage: activeSprintRes.isPartial ? 'partial_pagination' : 'in_sprint_links_only',
        dataSource: sprintIds.length > 1 ? 'jira_multi_sprint' : 'jira_active_sprint',
        sprintName: sprintNames[0],
        sprintIds,
        sprintNames,
      };
    }

    if (!activeSprintRes.ok && activeSprintRes.status !== 400) {
      return {
        issues: [],
        isDemoData: false,
        isPartial: false,
        storyPointsAvailable: false,
        cascadeCoverage: 'in_sprint_links_only',
        dataSource: 'jira_error',
        error: {
          code: 'JIRA_API_ERROR',
          status: activeSprintRes.status,
          message: activeSprintRes.errorMessage ?? 'Failed to query Jira active sprint.',
        },
      };
    }

    const fallbackReason = !activeSprintRes.ok
      ? `Active sprint JQL unavailable (HTTP ${activeSprintRes.status}); showing recent project issues.`
      : 'No open sprint issues returned; showing recent project issues.';

    const projectRes = await queryAllJqlPages(`project = "${safeKey}" ORDER BY updated DESC`);
    if (!projectRes.ok) {
      return {
        issues: [],
        isDemoData: false,
        isPartial: false,
        storyPointsAvailable: false,
        cascadeCoverage: 'in_sprint_links_only',
        dataSource: 'jira_error',
        fallbackReason,
        error: {
          code: 'JIRA_API_ERROR',
          status: projectRes.status,
          message: projectRes.errorMessage ?? 'Failed to query Jira project issues.',
        },
      };
    }

    if (projectRes.issues.length === 0) {
      if (options.allowDemoOnEmpty) {
        return {
          issues: buildDemoIssues(safeKey),
          isDemoData: true,
          isPartial: false,
          storyPointsAvailable: true,
          cascadeCoverage: 'in_sprint_links_only',
          dataSource: 'demo_dataset',
        };
      }
      return {
        issues: [],
        isDemoData: false,
        isPartial: false,
        storyPointsAvailable: false,
        cascadeCoverage: 'in_sprint_links_only',
        dataSource: 'jira_empty',
        fallbackReason,
      };
    }

    return {
      issues: projectRes.issues.map((raw) => mapJiraIssue(raw)),
      isDemoData: false,
      isPartial: projectRes.isPartial,
      storyPointsAvailable: hasNumericStoryPoints(projectRes.issues),
      cascadeCoverage: projectRes.isPartial ? 'partial_pagination' : 'in_sprint_links_only',
      dataSource: 'jira_project_fallback',
      fallbackReason,
    };
  } catch (err) {
    return {
      issues: [],
      isDemoData: false,
      isPartial: false,
      storyPointsAvailable: false,
      cascadeCoverage: 'in_sprint_links_only',
      dataSource: 'jira_error',
      error: {
        code: 'JIRA_NETWORK_ERROR',
        message: err instanceof Error ? err.message : 'Unexpected Jira request failure.',
      },
    };
  }
}
