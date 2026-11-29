import React, { useEffect, useState } from 'react';
import {
  Badge,
  Box,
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
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    invoke<IssueRiskResponse>('getIssueRisk')
      .then((res) => {
        if (mounted) setData(res);
      })
      .catch((err: unknown) => {
        if (mounted) {
          setError(err instanceof Error ? err.message : 'Failed to load issue risk.');
        }
      });
    return () => {
      mounted = false;
    };
  }, []);

  if (error) {
    return (
      <SectionMessage appearance="error" title="Unable to load Issue Risk">
        <Text>{error}</Text>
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

  const issueRisk = data.issueRisk;

  if (!issueRisk) {
    return (
      <SectionMessage appearance="information" title="No issue-specific risk data">
        <Text>
          Issue {data.issueKey ?? 'unknown'} was not found in the active sprint sample.
          Overall sprint health is {data.report.overallHealth}/100 ({data.report.healthStatus}).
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
          <Text>{issueRisk.reasons.join(' • ')}</Text>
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
