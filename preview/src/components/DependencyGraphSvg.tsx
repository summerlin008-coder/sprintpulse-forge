import React from 'react';
import type { DependencyGraph } from '@engine/analytics';

interface DependencyGraphSvgProps {
  graph: DependencyGraph;
  selectedKey: string | null;
  resolvedKeys: string[];
  onSelectIssue: (key: string) => void;
  onToggleResolve: (key: string) => void;
}

export const DependencyGraphSvg: React.FC<DependencyGraphSvgProps> = ({
  graph,
  selectedKey,
  resolvedKeys,
  onSelectIssue,
  onToggleResolve,
}) => {
  const connectedKeys = new Set<string>();
  for (const edge of graph.edges) {
    connectedKeys.add(edge.from);
    connectedKeys.add(edge.to);
  }

  const visibleNodes = graph.nodes.filter((n) => connectedKeys.has(n.key));
  if (visibleNodes.length === 0) {
    return (
      <div style={{ padding: '18px', color: 'var(--ink-secondary)', fontSize: '12.5px' }}>
        No active blocking dependencies in this sprint view. All dependencies are cleared or unlinked.
      </div>
    );
  }

  // Assign columns via longest-path depth from root blockers (inDegree === 0)
  const colMap = new Map<string, number>();
  for (const n of visibleNodes) colMap.set(n.key, 0);

  for (let pass = 0; pass < visibleNodes.length; pass += 1) {
    for (const edge of graph.edges) {
      const fromCol = colMap.get(edge.from) ?? 0;
      const toCol = colMap.get(edge.to) ?? 0;
      if (toCol <= fromCol && fromCol + 1 < visibleNodes.length) {
        colMap.set(edge.to, fromCol + 1);
      }
    }
  }

  const columns = new Map<number, typeof visibleNodes>();
  for (const node of visibleNodes) {
    const col = colMap.get(node.key) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }

  const maxCol = Math.max(...Array.from(columns.keys()));
  const maxRows = Math.max(...Array.from(columns.values()).map((c) => c.length));

  const nodeW = 164;
  const nodeH = 68;
  const colGap = 56;
  const rowGap = 22;
  const padX = 24;
  const padY = 24;

  const width = Math.max(620, padX * 2 + (maxCol + 1) * nodeW + maxCol * colGap);
  const height = Math.max(190, padY * 2 + maxRows * nodeH + Math.max(0, maxRows - 1) * rowGap);

  const coords = new Map<string, { x: number; y: number }>();
  for (const [col, list] of columns.entries()) {
    const colHeight = list.length * nodeH + Math.max(0, list.length - 1) * rowGap;
    const startY = (height - colHeight) / 2;
    list.forEach((node, idx) => {
      coords.set(node.key, {
        x: padX + col * (nodeW + colGap),
        y: startY + idx * (nodeH + rowGap),
      });
    });
  }

  const buildElbowPath = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    offsetIndex: number
  ): string => {
    if (Math.abs(y1 - y2) < 1) {
      return `M ${x1} ${y1} L ${x2} ${y2}`;
    }
    const midX = x1 + (x2 - x1) * 0.5 + (offsetIndex % 2 === 0 ? -6 : 6);
    const r = 8;
    const dirY = y2 > y1 ? 1 : -1;
    return [
      `M ${x1} ${y1}`,
      `L ${midX - r} ${y1}`,
      `Q ${midX} ${y1} ${midX} ${y1 + dirY * r}`,
      `L ${midX} ${y2 - dirY * r}`,
      `Q ${midX} ${y2} ${midX + r} ${y2}`,
      `L ${x2} ${y2}`,
    ].join(' ');
  };

  return (
    <div style={{ width: '100%', overflowX: 'auto', background: '#fafbfc' }}>
      <svg
        role="img"
        aria-label="Blocked-issue dependency cascade graph"
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: '100%', minWidth: `${width}px`, height: `${height}px`, display: 'block' }}
      >
        <defs>
          <marker
            id="sp-arrow-muted"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 Z" fill="#626F86" />
          </marker>
          <marker
            id="sp-arrow-critical"
            markerWidth="8"
            markerHeight="8"
            refX="7"
            refY="4"
            orient="auto"
          >
            <path d="M 0 1 L 7 4 L 0 7 Z" fill="#C9372C" />
          </marker>
        </defs>

        {/* Draw edges behind nodes */}
        {graph.edges.map((edge, idx) => {
          const fromPos = coords.get(edge.from);
          const toPos = coords.get(edge.to);
          if (!fromPos || !toPos) return null;

          const fromNode = visibleNodes.find((n) => n.key === edge.from);
          const isCritical = Boolean(fromNode?.isBlocked && !resolvedKeys.includes(edge.from));
          const x1 = fromPos.x + nodeW;
          const y1 = fromPos.y + nodeH / 2;
          const x2 = toPos.x - 2;
          const y2 = toPos.y + nodeH / 2;

          return (
            <path
              key={`${edge.from}->${edge.to}`}
              d={buildElbowPath(x1, y1, x2, y2, idx)}
              fill="none"
              stroke={isCritical ? '#C9372C' : '#8590A2'}
              strokeWidth={isCritical ? 1.8 : 1.4}
              markerEnd={isCritical ? 'url(#sp-arrow-critical)' : 'url(#sp-arrow-muted)'}
            />
          );
        })}

        {/* Draw issue nodes */}
        {visibleNodes.map((node) => {
          const pos = coords.get(node.key);
          if (!pos) return null;
          const isSelected = selectedKey === node.key;
          const isResolved = resolvedKeys.includes(node.key);
          const isFocalRoot = node.inDegree === 0 && node.blastRadiusCount > 0 && !isResolved;

          const border = isSelected
            ? '#0C66E4'
            : isFocalRoot || node.inCycle
            ? '#C9372C'
            : isResolved
            ? '#1F845A'
            : '#C1C7D0';

          const fill = isResolved ? '#DCFFF1' : isFocalRoot ? '#FFECEB' : '#FFFFFF';
          const shortSummary =
            node.summary.length > 23 ? `${node.summary.slice(0, 22)}...` : node.summary;

          return (
            <g
              key={node.key}
              transform={`translate(${pos.x}, ${pos.y})`}
              style={{ cursor: 'pointer' }}
              onClick={() => onSelectIssue(node.key)}
            >
              <rect
                width={nodeW}
                height={nodeH}
                rx={6}
                fill={fill}
                stroke={border}
                strokeWidth={isSelected || isFocalRoot ? 1.8 : 1}
              />
              <text
                x={10}
                y={20}
                fontFamily="IBM Plex Mono, monospace"
                fontSize={11.5}
                fontWeight={600}
                fill={isFocalRoot ? '#C9372C' : '#0C66E4'}
              >
                {node.key}
              </text>
              <text
                x={nodeW - 10}
                y={20}
                textAnchor="end"
                fontFamily="IBM Plex Mono, monospace"
                fontSize={10.5}
                fontWeight={500}
                fill="#44546F"
              >
                {node.blastRadiusCount > 0 ? `blocks ${node.blastRadiusCount}` : node.status}
              </text>
              <text
                x={10}
                y={38}
                fontFamily="Inter, sans-serif"
                fontSize={11.5}
                fontWeight={500}
                fill="#172B4D"
              >
                {shortSummary}
              </text>
              <g
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleResolve(node.key);
                }}
              >
                <text
                  x={10}
                  y={56}
                  fontFamily="Inter, sans-serif"
                  fontSize={10.5}
                  fontWeight={600}
                  fill={isResolved ? '#1F845A' : '#44546F'}
                >
                  {isResolved ? 'Simulated Done (click undo)' : 'Click node or simulate fix'}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
