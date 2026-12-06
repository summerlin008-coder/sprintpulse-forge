import React from 'react';
import type { CycleTimeStats, ScopeStats } from '@engine/analytics';

interface CycleHistogramSvgProps {
  cycleTimeStats: CycleTimeStats;
  scopeStats: ScopeStats;
}

export const CycleHistogramSvg: React.FC<CycleHistogramSvgProps> = ({
  cycleTimeStats,
  scopeStats,
}) => {
  const buckets = [
    { label: '0-2d Fresh', count: cycleTimeStats.agingBuckets.fresh0to2d, color: '#1F845A' },
    { label: '3-4d Active', count: cycleTimeStats.agingBuckets.active3to4d, color: '#0C66E4' },
    { label: '5-7d Aging', count: cycleTimeStats.agingBuckets.aging5to7d, color: '#B65C02' },
    { label: '8d+ Critical', count: cycleTimeStats.agingBuckets.critical8PlusDays, color: '#C9372C' },
  ];

  const maxCount = Math.max(1, ...buckets.map((b) => b.count));

  const plannedNonMid = Math.max(0, scopeStats.totalPoints - scopeStats.midSprintPoints);
  const donePlanned = Math.min(plannedNonMid, scopeStats.donePoints);
  const remainingPlanned = Math.max(0, plannedNonMid - donePlanned);
  const totalPts = Math.max(1, scopeStats.totalPoints);

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '14px' }}>
      <div className="sp-card" style={{ padding: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '12px' }}>
          <h3 className="sp-card-title">In-Progress Age Distribution</h3>
          <span className="tabular" style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
            Median {cycleTimeStats.medianAgeDays}d | P90 {cycleTimeStats.p90AgeDays}d
          </span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          {buckets.map((bucket) => {
            const pct = Math.round((bucket.count / maxCount) * 100);
            return (
              <div key={bucket.label} style={{ display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr) 36px', alignItems: 'center', gap: '10px' }}>
                <span style={{ fontSize: '12px', color: 'var(--ink-secondary)' }}>{bucket.label}</span>
                <div style={{ height: '10px', background: 'var(--bg-well)', borderRadius: '4px', overflow: 'hidden' }}>
                  <div
                    style={{
                      width: `${bucket.count === 0 ? 0 : Math.max(8, pct)}%`,
                      height: '100%',
                      background: bucket.color,
                      borderRadius: '4px',
                      transition: 'width 180ms ease',
                    }}
                  />
                </div>
                <span className="tabular" style={{ fontSize: '12px', fontWeight: 600, textAlign: 'right' }}>
                  {bucket.count}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="sp-card" style={{ padding: '14px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '12px' }}>
          <h3 className="sp-card-title">Story Point Scope Accounting</h3>
          <span className="tabular" style={{ fontSize: '11.5px', color: 'var(--ink-secondary)' }}>
            {scopeStats.totalPoints} pts total
          </span>
        </div>

        <div className="sp-penalty-track" style={{ height: '12px', marginBottom: '12px' }}>
          <div
            className="sp-penalty-seg"
            style={{ width: `${(donePlanned / totalPts) * 100}%`, background: '#1F845A' }}
            title={`Completed planned points: ${donePlanned}`}
          />
          <div
            className="sp-penalty-seg"
            style={{ width: `${(remainingPlanned / totalPts) * 100}%`, background: '#0C66E4' }}
            title={`Planned remaining points: ${remainingPlanned}`}
          />
          <div
            className="sp-penalty-seg"
            style={{ width: `${(scopeStats.midSprintPoints / totalPts) * 100}%`, background: '#B65C02' }}
            title={`Mid-sprint scope creep: ${scopeStats.midSprintPoints}`}
          />
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '12px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>Completed story points</span>
            <span className="tabular" style={{ fontWeight: 600, color: '#1F845A' }}>
              {scopeStats.donePoints} pts
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>Active in-progress points</span>
            <span className="tabular" style={{ fontWeight: 600, color: '#0C66E4' }}>
              {scopeStats.inProgressPoints} pts
            </span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between' }}>
            <span style={{ color: 'var(--ink-secondary)' }}>Mid-sprint additions ({scopeStats.midSprintCount} issues)</span>
            <span className="tabular" style={{ fontWeight: 600, color: '#B65C02' }}>
              {scopeStats.midSprintPoints} pts ({scopeStats.scopeCreepPointsPct}%)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
