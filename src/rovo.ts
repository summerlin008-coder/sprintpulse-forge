import { analyzeSprint, computeBlockedCascade } from './analytics';
import {
  fetchProjectIssues,
  fetchSingleIssue,
  sanitizeIssueKey,
  sanitizeProjectKey,
} from './jira';
import { formatBlockedCascadeResponse, formatSprintHealthResponse } from './rovoFormat';

export interface RovoActionPayload {
  projectKey?: unknown;
  issueKey?: unknown;
  context?: {
    jira?: {
      projectKey?: unknown;
      issueKey?: unknown;
    };
  };
}

function readStringField(primary: unknown, secondary: unknown): string {
  if (typeof primary === 'string') return primary.trim();
  if (typeof secondary === 'string') return secondary.trim();
  return '';
}

/**
 * Rovo action handler: `get-sprint-health`
 * Returns deterministic 0-100 Sprint Health Score and penalty breakdown for a Jira project.
 */
export async function getSprintHealth(payload: RovoActionPayload = {}) {
  const rawProjectKey = readStringField(payload?.projectKey, payload?.context?.jira?.projectKey);

  if (!rawProjectKey) {
    return {
      error: 'MISSING_PROJECT_KEY',
      message: 'Please provide a valid Jira projectKey (e.g. PROJ).',
    };
  }

  const projectKey = sanitizeProjectKey(rawProjectKey);
  if (!projectKey) {
    return {
      error: 'INVALID_PROJECT_KEY',
      message: `Invalid Jira projectKey "${rawProjectKey}". Expected alphanumeric key such as PROJ.`,
    };
  }

  const fetched = await fetchProjectIssues(projectKey);
  if (fetched.dataSource === 'jira_error' && fetched.error) {
    return {
      error: fetched.error.code,
      status: fetched.error.status,
      message: fetched.error.message,
      projectKey,
    };
  }

  const report = analyzeSprint(fetched.issues, {}, fetched.isDemoData);
  return formatSprintHealthResponse({
    projectKey,
    dataSource: fetched.dataSource,
    isPartial: fetched.isPartial,
    storyPointsAvailable: fetched.storyPointsAvailable,
    cascadeCoverage: fetched.cascadeCoverage,
    sprintName: fetched.sprintName,
    sprintIds: fetched.sprintIds,
    sprintNames: fetched.sprintNames,
    fallbackReason: fetched.fallbackReason,
    report,
  });
}

/**
 * Rovo action handler: `get-blocked-cascade`
 * Traverses Jira issue links to compute downstream blocked-issue blast radius.
 * Verifies root issue existence directly if absent from the loaded sprint slice.
 */
export async function getBlockedCascade(payload: RovoActionPayload = {}) {
  const rawIssueKey = readStringField(payload?.issueKey, payload?.context?.jira?.issueKey);

  if (!rawIssueKey) {
    return {
      error: 'MISSING_ISSUE_KEY',
      message: 'Please provide a valid Jira issueKey (e.g. PROJ-104).',
    };
  }

  const issueKey = sanitizeIssueKey(rawIssueKey);
  if (!issueKey) {
    return {
      error: 'INVALID_ISSUE_KEY',
      message: `Invalid Jira issueKey "${rawIssueKey}". Expected format such as PROJ-104.`,
    };
  }

  const projectKey = issueKey.split('-')[0];
  const fetched = await fetchProjectIssues(projectKey);
  if (fetched.dataSource === 'jira_error' && fetched.error) {
    return {
      error: fetched.error.code,
      status: fetched.error.status,
      message: fetched.error.message,
      issueKey,
    };
  }

  const issues = [...fetched.issues];
  const rootInInitialSlice = issues.some((i) => i.key === issueKey);
  let rootInAnalyzedScope = rootInInitialSlice;

  if (!rootInAnalyzedScope) {
    const direct = await fetchSingleIssue(issueKey);
    if (direct.status !== 'found' || !direct.issue) {
      return {
        error: direct.error?.code ?? 'ISSUE_NOT_FOUND',
        status: direct.error?.status,
        message:
          direct.error?.message ??
          `Issue ${issueKey} was not found in the active sprint or via direct Jira lookup.`,
        issueKey,
      };
    }
    issues.push(direct.issue);
    rootInAnalyzedScope = true;
  }

  const cascade = computeBlockedCascade(issueKey, issues);
  return formatBlockedCascadeResponse({
    cascade,
    dataSource: fetched.dataSource,
    isDemoData: fetched.isDemoData,
    rootInAnalyzedScope,
    rootInInitialSlice,
    isPartial: fetched.isPartial,
    cascadeCoverage: fetched.cascadeCoverage,
  });
}

export const getSprintHealthHandler = getSprintHealth;
export const getBlockedCascadeHandler = getBlockedCascade;
