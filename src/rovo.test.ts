import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockRequestJira = vi.fn();

vi.mock('@forge/api', () => ({
  default: {
    asUser: () => ({
      requestJira: mockRequestJira,
    }),
  },
  route: (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((acc, str, idx) => acc + str + (values[idx] ?? ''), ''),
}));

vi.mock('@forge/resolver', () => ({
  default: class MockResolver {
    private defs: Record<string, unknown> = {};
    define(name: string, fn: unknown) {
      this.defs[name] = fn;
    }
    getDefinitions() {
      return this.defs;
    }
  },
}));

import { fetchProjectIssues, handler, mapJiraIssue, sanitizeIssueKey, sanitizeProjectKey } from './index';
import { getBlockedCascade, getSprintHealth } from './rovo';

describe('Jira sanitization & mapper', () => {
  it('validates and normalizes projectKey and issueKey inputs', () => {
    expect(sanitizeProjectKey(' pay ')).toBe('PAY');
    expect(sanitizeProjectKey('SP_2026')).toBe('SP_2026');
    expect(sanitizeProjectKey('PROJ" OR project != "X')).toBeNull();
    expect(sanitizeIssueKey(' sp-104 ')).toBe('SP-104');
    expect(sanitizeIssueKey('bad/key/../etc')).toBeNull();
  });

  it('maps Jira REST v3 raw issues into SprintIssue with blocks & isBlockedBy links', () => {
    const mapped = mapJiraIssue({
      key: 'PAY-101',
      fields: {
        summary: 'OAuth lock',
        status: { name: 'Blocked', statusCategory: { name: 'In Progress' } },
        assignee: { displayName: 'Alex Rivera' },
        priority: { name: 'Highest' },
        created: '2026-11-20T00:00:00.000Z',
        updated: '2026-11-24T00:00:00.000Z',
        labels: ['sprint-risk'],
        customfield_10016: 5,
        issuelinks: [
          { type: { name: 'Blocks' }, outwardIssue: { key: 'PAY-102' } },
          { type: { name: 'Blocks' }, inwardIssue: { key: 'PAY-99' } },
        ],
      },
    });

    expect(mapped.key).toBe('PAY-101');
    expect(mapped.isBlocked).toBe(true);
    expect(mapped.blocks).toEqual(['PAY-102']);
    expect(mapped.isBlockedBy).toEqual(['PAY-99']);
    expect(mapped.storyPoints).toBe(5);
  });
});

describe('fetchProjectIssues provenance & error honesty', () => {
  beforeEach(() => {
    mockRequestJira.mockReset();
  });

  it('surfaces explicit JIRA_API_ERROR on HTTP 403 instead of silently returning fake demo data', async () => {
    mockRequestJira.mockResolvedValue({
      ok: false,
      status: 403,
      json: async () => ({ errorMessages: ['Forbidden'] }),
    });

    const result = await fetchProjectIssues('PAY');
    expect(result.dataSource).toBe('jira_error');
    expect(result.isDemoData).toBe(false);
    expect(result.issues).toEqual([]);
    expect(result.error?.status).toBe(403);
    expect(result.error?.code).toBe('JIRA_API_ERROR');
  });

  it('falls back from empty openSprints() to project issues when active sprint has 0 issues', async () => {
    mockRequestJira
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ issues: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          issues: [
            {
              key: 'PAY-10',
              fields: {
                summary: 'Backlog ticket',
                status: { name: 'To Do', statusCategory: { name: 'To Do' } },
                created: '2026-11-25T00:00:00.000Z',
                updated: '2026-11-26T00:00:00.000Z',
              },
            },
          ],
        }),
      });

    const result = await fetchProjectIssues('PAY');
    expect(result.dataSource).toBe('jira_project_fallback');
    expect(result.isDemoData).toBe(false);
    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].key).toBe('PAY-10');
  });
});

describe('Rovo action handlers', () => {
  beforeEach(() => {
    mockRequestJira.mockReset();
  });

  it('returns structured MISSING_PROJECT_KEY error when projectKey is missing or invalid', async () => {
    const res = await getSprintHealth({});
    expect(res).toEqual({
      error: 'MISSING_PROJECT_KEY',
      message: 'Please provide a valid Jira projectKey (e.g. PROJ).',
    });
  });

  it('returns structured JIRA_API_ERROR from getSprintHealth when Jira API fails', async () => {
    mockRequestJira.mockResolvedValue({
      ok: false,
      status: 429,
      json: async () => ({}),
    });

    const res = await getSprintHealth({ projectKey: 'PAY' });
    expect(res).toMatchObject({
      error: 'JIRA_API_ERROR',
      status: 429,
    });
  });

  it('computes sprint health and blocked cascade from live Jira issues', async () => {
    mockRequestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        issues: [
          {
            key: 'PAY-1',
            fields: {
              summary: 'Auth race condition',
              status: { name: 'Blocked', statusCategory: { name: 'In Progress' } },
              assignee: { displayName: 'Alex' },
              priority: { name: 'Highest' },
              created: '2026-11-20T00:00:00.000Z',
              updated: '2026-11-22T00:00:00.000Z',
              issuelinks: [{ type: { name: 'Blocks' }, outwardIssue: { key: 'PAY-2' } }],
            },
          },
          {
            key: 'PAY-2',
            fields: {
              summary: 'Checkout button',
              status: { name: 'To Do', statusCategory: { name: 'To Do' } },
              assignee: { displayName: 'Samira' },
              priority: { name: 'Medium' },
              created: '2026-11-24T00:00:00.000Z',
              updated: '2026-11-25T00:00:00.000Z',
              issuelinks: [{ type: { name: 'Blocks' }, inwardIssue: { key: 'PAY-1' } }],
            },
          },
        ],
      }),
    });

    const health = await getSprintHealth({ projectKey: 'PAY' });
    expect(health).toHaveProperty('healthScore');
    expect(health).toHaveProperty('isDemoData', false);
    expect(health).toHaveProperty('dataSource', 'jira_active_sprint');

    const cascade = await getBlockedCascade({ issueKey: 'PAY-1' });
    expect(cascade).toMatchObject({
      issueKey: 'PAY-1',
      directBlockedCount: 1,
      transitiveBlockedCount: 1,
      maxDepth: 1,
      downstreamIssues: ['PAY-2'],
      isDemoData: false,
    });
  });

  it('follows nextPageToken pagination across Jira search pages', async () => {
    mockRequestJira
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          issues: [
            {
              key: 'PAY-1',
              fields: {
                summary: 'Page 1 ticket',
                status: { name: 'In Progress', statusCategory: { name: 'In Progress' } },
                created: '2026-11-20T00:00:00.000Z',
                updated: '2026-11-25T00:00:00.000Z',
              },
            },
          ],
          nextPageToken: 'page2-tok',
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          issues: [
            {
              key: 'PAY-2',
              fields: {
                summary: 'Page 2 root blocker',
                status: { name: 'Blocked', statusCategory: { name: 'In Progress' } },
                created: '2026-11-18T00:00:00.000Z',
                updated: '2026-11-20T00:00:00.000Z',
                issuelinks: [{ type: { name: 'Blocks' }, outwardIssue: { key: 'PAY-1' } }],
              },
            },
          ],
        }),
      });

    const result = await fetchProjectIssues('PAY');
    expect(result.issues.map((i) => i.key)).toEqual(['PAY-1', 'PAY-2']);
    expect(result.isPartial).toBe(false);
    expect(result.dataSource).toBe('jira_active_sprint');
  });

  it('reports NO_ACTIVE_ISSUES instead of 100/Healthy when sprint is empty', async () => {
    mockRequestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ issues: [] }),
    });

    const health = await getSprintHealth({ projectKey: 'PAY' });
    expect(health).toMatchObject({
      projectKey: 'PAY',
      dataSource: 'jira_empty',
      status: 'NO_ACTIVE_ISSUES',
      healthScore: null,
    });
  });

  it('returns ISSUE_NOT_FOUND from getBlockedCascade when root issue is absent from sprint and Jira 404s', async () => {
    mockRequestJira
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          issues: [
            {
              key: 'PAY-1',
              fields: {
                summary: 'Existing ticket',
                status: { name: 'To Do', statusCategory: { name: 'To Do' } },
                created: '2026-11-24T00:00:00.000Z',
                updated: '2026-11-25T00:00:00.000Z',
              },
            },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        json: async () => ({ errorMessages: ['Issue Does Not Exist'] }),
      });

    const cascade = await getBlockedCascade({ issueKey: 'PAY-999' });
    expect(cascade).toMatchObject({
      error: 'ISSUE_NOT_FOUND',
      issueKey: 'PAY-999',
    });
  });

  it('rejects cross-project write-back destinations and missing project context with zero Jira calls', async () => {
    const postComment = (
      handler as unknown as Record<string, (args: unknown) => Promise<unknown>>
    ).postStandupComment;
    const flagIssue = (
      handler as unknown as Record<string, (args: unknown) => Promise<unknown>>
    ).flagHighRiskIssue;

    mockRequestJira.mockClear();
    const res = await postComment({
      context: { extension: { project: { key: 'PAY' } } },
      payload: { issueKey: 'OTHER-101', brief: 'Standup note' },
    });
    expect(res).toMatchObject({
      ok: false,
      message: expect.stringContaining('does not belong to project PAY'),
    });
    expect(mockRequestJira).not.toHaveBeenCalled();

    const missingCtxRes = await flagIssue({
      context: { extension: {} },
      payload: { issueKey: 'PAY-101' },
    });
    expect(missingCtxRes).toMatchObject({
      ok: false,
      message: expect.stringContaining('Missing Jira project context'),
    });
    expect(mockRequestJira).not.toHaveBeenCalled();

    const missingCtxComment = await postComment({
      context: { extension: {} },
      payload: { issueKey: 'PAY-101', brief: 'Standup note' },
    });
    expect(missingCtxComment).toMatchObject({
      ok: false,
      message: expect.stringContaining('Missing Jira project context'),
    });
    expect(mockRequestJira).not.toHaveBeenCalled();

    const crossProjectFlag = await flagIssue({
      context: { extension: { project: { key: 'PAY' } } },
      payload: { issueKey: 'OTHER-101' },
    });
    expect(crossProjectFlag).toMatchObject({
      ok: false,
      message: expect.stringContaining('does not belong to project PAY'),
    });
    expect(mockRequestJira).not.toHaveBeenCalled();
  });

  it('labels demo get-blocked-cascade diagnostics with snapshotScope: demo_baseline and rootInInitialSlice', async () => {
    const runDiag = (
      handler as unknown as Record<string, (args: unknown) => Promise<Record<string, unknown>>>
    ).runRovoDiagnostic;
    const res = await runDiag({
      context: { extension: { project: { key: 'PAY' } } },
      payload: { action: 'get-blocked-cascade', issueKey: 'PAY-101', forceDemo: true },
    });
    expect(res.snapshotScope).toBe('demo_baseline');
    expect((res.result as Record<string, unknown>).rootInInitialSlice).toBe(true);
  });

  it('separates weighted penalty points from 0-100 dimension scores in Rovo getSprintHealth', async () => {
    mockRequestJira.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        issues: [
          {
            key: 'PAY-1',
            fields: {
              summary: 'Blocked API',
              status: { name: 'Blocked', statusCategory: { name: 'In Progress' } },
              assignee: { displayName: 'Alex' },
              priority: { name: 'Highest' },
              created: '2026-11-20T00:00:00.000Z',
              updated: '2026-11-22T00:00:00.000Z',
              customfield_10026: 5,
            },
          },
        ],
      }),
    });

    const health = (await getSprintHealth({ projectKey: 'PAY' })) as Record<string, unknown>;
    expect(health).toHaveProperty('dimensionScores');
    expect(health).toHaveProperty('weightedPenalties');
    expect(health).toHaveProperty('storyPointsAvailable', true);
  });
});
