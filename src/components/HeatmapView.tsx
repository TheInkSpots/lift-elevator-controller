import React from 'react';
import { LevelSpec, SimSnapshot } from '../types/game';

interface HeatmapViewProps {
  level: LevelSpec;
  snapshot: SimSnapshot | null;
}

export const HeatmapView: React.FC<HeatmapViewProps> = ({ level, snapshot }) => {
  const stats = snapshot?.floorStats ?? [];
  const logs = snapshot?.logs ?? [];
  const slaMax = level.sla.maxWaitSec;
  const scaleMax = Math.max(slaMax * 1.15, ...stats.map((s) => s.maxWaitSec), 30);

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateRows: '1.35fr 1fr',
        gap: 10,
        height: '100%',
        padding: 10,
        minHeight: 0,
      }}
    >
      {/* Top: Floor-by-Floor Wait-Time Heatmap */}
      <div className="console-section" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div className="console-label">
          <span>FLOOR-BY-FLOOR WAIT-TIME HEATMAP (AVG vs PEAK)</span>
          <span style={{ color: 'var(--amber)' }}>SLA MAX LIMIT: {slaMax}s</span>
        </div>

        <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 3, paddingRight: 4 }}>
          {[...stats].reverse().map((st) => {
            const avgPct = Math.min(100, (st.avgWaitSec / scaleMax) * 100);
            const maxPct = Math.min(100, (st.maxWaitSec / scaleMax) * 100);
            const slaPct = Math.min(100, (slaMax / scaleMax) * 100);
            const isVip = level.sla.vipFloor === st.floor;
            const limit = isVip && level.sla.vipMaxWaitSec ? level.sla.vipMaxWaitSec : slaMax;
            const danger = st.maxWaitSec > limit;
            const warn = st.maxWaitSec > limit * 0.72;

            return (
              <div
                key={st.floor}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '46px 1fr 125px',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 10,
                }}
              >
                <span
                  style={{
                    color: isVip ? 'var(--amber)' : danger ? 'var(--red)' : 'var(--text-dim)',
                    fontWeight: 700,
                    textAlign: 'right',
                  }}
                >
                  {isVip ? `VIP ${st.floor}` : `F${st.floor}`}
                </span>

                <div
                  style={{
                    position: 'relative',
                    height: 12,
                    background: '#0f161f',
                    border: '1px solid #1d2835',
                  }}
                >
                  {/* Max wait bar */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${maxPct}%`,
                      background: danger
                        ? 'rgba(255, 71, 87, 0.45)'
                        : warn
                          ? 'rgba(255, 176, 0, 0.35)'
                          : 'rgba(60, 198, 232, 0.28)',
                    }}
                  />
                  {/* Avg wait bar */}
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 2,
                      bottom: 2,
                      width: `${avgPct}%`,
                      background: danger ? 'var(--red)' : warn ? 'var(--amber)' : 'var(--green)',
                    }}
                  />
                  {/* SLA vertical threshold line */}
                  <div
                    style={{
                      position: 'absolute',
                      left: `${slaPct}%`,
                      top: 0,
                      bottom: 0,
                      width: 1,
                      background: 'rgba(255, 71, 87, 0.75)',
                    }}
                  />
                </div>

                <div style={{ fontSize: 10, color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
                  <span style={{ color: 'var(--green)' }}>{st.avgWaitSec.toFixed(0)}s</span>
                  {' / '}
                  <span style={{ color: danger ? 'var(--red)' : 'var(--amber)' }}>
                    {st.maxWaitSec.toFixed(0)}s
                  </span>
                  <span style={{ color: 'var(--text-muted)' }}> ({st.delivered})</span>
                </div>
              </div>
            );
          })}
          {stats.length === 0 && (
            <div style={{ color: 'var(--text-muted)', padding: 12 }}>Run simulation to populate floor statistics.</div>
          )}
        </div>
      </div>

      {/* Bottom: Live Verification Table / Event Oscilloscope Log */}
      <div className="console-section" style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
        <div className="console-label">
          <span>LIVE SLA VERIFICATION & EVENT LOG</span>
          <span>
            {snapshot?.metrics.slaViolated ? (
              <span style={{ color: 'var(--red)' }}>FAULT @ +{snapshot.metrics.slaViolationSec}s</span>
            ) : (
              <span style={{ color: 'var(--green)' }}>NOMINAL // WITHIN SLA</span>
            )}
          </span>
        </div>

        {/* Expected vs Actual SLA Table */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            gap: 6,
            marginBottom: 8,
            paddingBottom: 8,
            borderBottom: '1px solid var(--border-mid)',
            fontSize: 10,
          }}
        >
          <div style={{ background: '#111821', padding: '5px 7px', border: '1px solid #1e2a38' }}>
            <div style={{ color: 'var(--text-muted)' }}>AVG WAIT SLA</div>
            <div>
              <strong
                style={{
                  color:
                    (snapshot?.metrics.avgWaitSec ?? 0) > level.sla.maxAvgWaitSec
                      ? 'var(--red)'
                      : 'var(--green)',
                }}
              >
                {(snapshot?.metrics.avgWaitSec ?? 0).toFixed(1)}s
              </strong>
              <span style={{ color: 'var(--text-dim)' }}> / {level.sla.maxAvgWaitSec}s</span>
            </div>
          </div>
          <div style={{ background: '#111821', padding: '5px 7px', border: '1px solid #1e2a38' }}>
            <div style={{ color: 'var(--text-muted)' }}>MAX WAIT SLA</div>
            <div>
              <strong
                style={{
                  color:
                    (snapshot?.metrics.maxWaitSec ?? 0) > level.sla.maxWaitSec
                      ? 'var(--red)'
                      : 'var(--amber)',
                }}
              >
                {(snapshot?.metrics.maxWaitSec ?? 0).toFixed(1)}s
              </strong>
              <span style={{ color: 'var(--text-dim)' }}> / {level.sla.maxWaitSec}s</span>
            </div>
          </div>
          <div style={{ background: '#111821', padding: '5px 7px', border: '1px solid #1e2a38' }}>
            <div style={{ color: 'var(--text-muted)' }}>ABANDONED</div>
            <div>
              <strong
                style={{
                  color:
                    (snapshot?.metrics.abandonedPax ?? 0) > level.sla.maxAbandoned
                      ? 'var(--red)'
                      : 'var(--green)',
                }}
              >
                {snapshot?.metrics.abandonedPax ?? 0}
              </strong>
              <span style={{ color: 'var(--text-dim)' }}> / {level.sla.maxAbandoned}</span>
            </div>
          </div>
          <div style={{ background: '#111821', padding: '5px 7px', border: '1px solid #1e2a38' }}>
            <div style={{ color: 'var(--text-muted)' }}>
              {level.sla.vipFloor ? `VIP F${level.sla.vipFloor} SLA` : 'POWER CAP'}
            </div>
            <div>
              {level.sla.vipFloor ? (
                <>
                  <strong
                    style={{
                      color:
                        (snapshot?.metrics.vipMaxWaitSec ?? 0) > (level.sla.vipMaxWaitSec ?? 999)
                          ? 'var(--red)'
                          : 'var(--amber)',
                    }}
                  >
                    {(snapshot?.metrics.vipMaxWaitSec ?? 0).toFixed(1)}s
                  </strong>
                  <span style={{ color: 'var(--text-dim)' }}> / {level.sla.vipMaxWaitSec}s</span>
                </>
              ) : level.powerCapMaxAccelCars ? (
                <span style={{ color: 'var(--cyan)' }}>
                  {snapshot?.metrics.acceleratingCars ?? 0} / {level.powerCapMaxAccelCars} ACCEL
                </span>
              ) : (
                <span style={{ color: 'var(--text-dim)' }}>UNLIMITED</span>
              )}
            </div>
          </div>
        </div>

        {/* Scrolling terminal event log */}
        <div style={{ flex: 1, overflowY: 'auto', fontSize: 10, display: 'flex', flexDirection: 'column', gap: 3 }}>
          {[...logs].reverse().map((log, idx) => (
            <div
              key={`${log.t}-${idx}`}
              style={{
                display: 'flex',
                gap: 8,
                color:
                  log.severity === 'ERROR'
                    ? 'var(--red)'
                    : log.severity === 'WARN'
                      ? 'var(--amber)'
                      : log.severity === 'EVENT'
                        ? 'var(--cyan)'
                        : 'var(--text-dim)',
              }}
            >
              <span style={{ color: 'var(--text-muted)', minWidth: 44 }}>T+{log.t}s</span>
              <span style={{ minWidth: 44, fontWeight: 700 }}>[{log.severity}]</span>
              <span>{log.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
