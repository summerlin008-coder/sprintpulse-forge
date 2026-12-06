import React, { useCallback, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import type { IssueRiskReport, SprintAnalyticsReport } from '../analytics';

interface IssueRiskResponse {
  issueKey: string | null;
  dataSource?: string;
  error?: { code: string; status?: number; message: string };
  issueRisk: IssueRiskReport | null;
  report: SprintAnalyticsReport;
}

function levelAppearance(level: 'Low' | 'Moderate' | 'High'): 'success' | 'inprogress' | 'removed' {
  if (level === 'Low') return 'success';
  if (level === 'Moderate') return 'inprogress';
  return 'removed';
}

export const IssueRiskPanel: React.FC = () => {
  const [data, setData] = useState<IssueRiskResponse | null>(null);
  const [invokeError, setInvokeError] = useState<string | null>(null);
  const [forceDemo, setForceDemo] = useState<boolean>(false);
  const [reloadNonce, setReloadNonce] = useState<number>(0);

  const retryLoad = useCallback(() => {
    setReloadNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let mounted = true;
    setInvokeError(null);
    invoke<IssueRiskResponse>('getIssueRisk', { forceDemo })
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((err: unknown) => {
        if (mounted) {
          setInvokeError(err instanceof Error ? err.message : 'Failed to load issue risk.');
        }
      });
    return () => {
      mounted = false;
    };
  }, [forceDemo, reloadNonce]);

  if (invokeError) {
    return (
      <SectionMessage appearance="error" title="Unable to load Issue Risk">
        <Stack space="space.100">
          <Text>{invokeError}</Text>
          <Button appearance="default" onClick={retryLoad}>
            Retry
          </Button>
        </Stack>
      </SectionMessage>
    );
  }

  if (!data) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="small" />
          <Text>Computing issue blast radius...</Text>
        </Inline>
      </Box>
    );
  }

  if (data.dataSource === 'jira_error' && data.error) {
    return (
      <SectionMessage appearance="error" title={`Jira API Error (${data.error.code})`}>
        <Stack space="space.100">
          <Text>{data.error.message}</Text>
          <Inline space="space.100">
            <Button appearance="default" onClick={retryLoad}>
              Retry Jira Sync
            </Button>
            <Button appearance="subtle" onClick={() => setForceDemo(true)}>
              Load Demo Scenario
            </Button>
          </Inline>
        </Stack>
      </SectionMessage>
    );
  }

  const issueRisk = data.issueRisk;

  if (!issueRisk) {
    return (
      <SectionMessage appearance="information" title="No issue-specific risk data">
        <Text>
          Issue {data.issueKey ?? 'unknown'} was not found in the active sprint sample. Overall
          sprint health is {data.report.overallHealth}/100 ({data.report.healthStatus}).
        </Text>
      </SectionMessage>
    );
  }

  const downstreamRows = issueRisk.cascade.transitiveBlocked.map((key) => ({
    key,
    cells: [
      { key: `${key}-key`, content: key },
      {
        key: `${key}-type`,
        content: issueRisk.cascade.directBlocked.includes(key) ? (
          <Lozenge appearance="removed">Direct</Lozenge>
        ) : (
          <Lozenge appearance="inprogress">Transitive</Lozenge>
        ),
      },
    ],
  }));

  return (
    <Box padding="space.150">
      <Stack space="space.200">
        <Inline space="space.150" alignBlock="center" spread="space-between">
          <Heading as="h3">SprintPulse Issue Risk</Heading>
          <Lozenge appearance={levelAppearance(issueRisk.riskLevel)}>
            {issueRisk.riskLevel} ({issueRisk.riskScore}/100)
          </Lozenge>
        </Inline>

        <Inline space="space.200" alignBlock="center">
          <Text>
            Blast Radius: <Badge appearance="important">{issueRisk.cascade.blastRadiusScore}</Badge>
          </Text>
          <Text>
            Max Depth: <Badge>{issueRisk.cascade.maxDepth}</Badge>
          </Text>
        </Inline>

        <SectionMessage
          appearance={issueRisk.riskLevel === 'High' ? 'warning' : 'information'}
          title="Risk Drivers"
        >
          <Text>{issueRisk.reasons.join(' | ')}</Text>
        </SectionMessage>

        <Stack space="space.100">
          <Heading as="h4">Downstream Blocked Issues</Heading>
          {downstreamRows.length > 0 ? (
            <DynamicTable
              head={{
                cells: [
                  { key: 'issue', content: 'Issue Key' },
                  { key: 'hop', content: 'Cascade Hop' },
                ],
              }}
              rows={downstreamRows}
            />
          ) : (
            <Text>No downstream issues are blocked by this ticket.</Text>
          )}
        </Stack>
      </Stack>
    </Box>
  );
};
