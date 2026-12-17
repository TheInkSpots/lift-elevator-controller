import React from 'react';
import { CheckCircle2, XCircle, Share2, ArrowRight } from 'lucide-react';
import { CAMPAIGN_LEVELS } from '../engine/levels';
import { LevelSpec, VerificationSummary } from '../types/game';
import { buildParetoHistogram, HistogramData } from '../utils/histograms';

interface VerifyModalProps {
  level: LevelSpec;
  summary: VerificationSummary | null;
  running: boolean;
  onClose: () => void;
  onCopyShare: () => void;
  onNextLevel: (next: LevelSpec) => void;
}

const HistogramCard: React.FC<{ data: HistogramData; color: string }> = ({ data, color }) => {
  const maxCount = Math.max(1, ...data.bins.map((b) => b.count));

  return (
    <div className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <span style={{ fontFamily: 'var(--font-display)', fontSize: 11, color: 'var(--text-dim)', letterSpacing: '0.08em' }}>
          {data.title}
        </span>
        <strong style={{ color, fontSize: 14 }}>
          {data.playerValue} {data.unit}
        </strong>
      </div>

      {/* Bars */}
      <div
        style={{
          height: 110,
          display: 'flex',
          alignItems: 'flex-end',
          gap: 3,
          padding: '6px 4px 2px 4px',
          background: '#080c11',
          border: '1px solid #1d2836',
        }}
      >
        {data.bins.map((bin, idx) => {
          const hPct = Math.max(4, (bin.count / maxCount) * 100);
          return (
            <div
              key={idx}
              title={`${bin.minVal.toFixed(1)}–${bin.maxVal.toFixed(1)} ${data.unit}: ${bin.count} global solutions`}
              style={{
                flex: 1,
                height: `${hPct}%`,
                background: bin.isPlayerBin ? color : '#273545',
                border: bin.isPlayerBin ? '1px solid #fff' : '1px solid #1a2430',
                boxShadow: bin.isPlayerBin ? `0 0 10px ${color}` : 'none',
                position: 'relative',
              }}
            />
          );
        })}
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)' }}>
        <span>{data.bins[0]?.label}{data.unit} (BEST)</span>
        <span style={{ color: 'var(--green)' }}>FASTER / LOWER THAN {data.percentileBetterThan}%</span>
        <span>{data.bins[data.bins.length - 1]?.label}{data.unit}</span>
      </div>
    </div>
  );
};

export const VerifyModal: React.FC<VerifyModalProps> = ({
  level,
  summary,
  running,
  onClose,
  onCopyShare,
  onNextLevel,
}) => {
  const currentIdx = CAMPAIGN_LEVELS.findIndex((l) => l.id === level.id);
  const nextLevel = currentIdx >= 0 && currentIdx + 1 < CAMPAIGN_LEVELS.length ? CAMPAIGN_LEVELS[currentIdx + 1] : null;

  const baselines =
    summary?.mode === 'engineer'
      ? level.histogramBaselines.engineer
      : level.histogramBaselines.layman;

  const histAvg =
    summary?.allPassed
      ? buildParetoHistogram({
          title: 'AVERAGE WAIT TIME',
          unit: 's',
          range: baselines.avgWait,
          playerValue: summary.avgWaitSec,
          seed: level.nominalSeed * 13 + (summary.mode === 'engineer' ? 2 : 1),
          decimals: 1,
        })
      : null;

  const histMax =
    summary?.allPassed
      ? buildParetoHistogram({
          title: 'PEAK / MAX WAIT TIME',
          unit: 's',
          range: baselines.maxWait,
          playerValue: summary.peakMaxWaitSec,
          seed: level.nominalSeed * 29 + (summary.mode === 'engineer' ? 2 : 1),
          decimals: 0,
        })
      : null;

  const histEnergy =
    summary?.allPassed
      ? buildParetoHistogram({
          title: 'TOTAL ENERGY CONSUMED',
          unit: 'kWh',
          range: baselines.energyKwh,
          playerValue: summary.avgEnergyKwh,
          seed: level.nominalSeed * 47 + (summary.mode === 'engineer' ? 2 : 1),
          decimals: 2,
        })
      : null;

  return (
    <div className="modal-backdrop" onClick={running ? undefined : onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(900px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-titlebar">
          <span>
            DETERMINISTIC 4-PASS VERIFICATION // CONTRACT {level.id} ({summary?.mode.toUpperCase() ?? 'VERIFYING'})
          </span>
          {!running && (
            <button className="btn" onClick={onClose}>
              CLOSE
            </button>
          )}
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
          {running && (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--amber)', fontFamily: 'var(--font-display)', fontSize: 15 }}>
              EXECUTING 4 DETERMINISTIC STRESS SEEDS IN SANDBOXED WORKER...
            </div>
          )}

          {!running && summary && (
            <>
              {/* Pass / Fail Banner */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 14px',
                  background: summary.allPassed ? 'rgba(56, 217, 124, 0.14)' : 'rgba(255, 71, 87, 0.14)',
                  border: `1px solid ${summary.allPassed ? 'var(--green)' : 'var(--red)'}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {summary.allPassed ? (
                    <CheckCircle2 size={22} color="var(--green)" />
                  ) : (
                    <XCircle size={22} color="var(--red)" />
                  )}
                  <div>
                    <div
                      style={{
                        fontFamily: 'var(--font-display)',
                        fontSize: 15,
                        color: summary.allPassed ? 'var(--green)' : 'var(--red)',
                      }}
                    >
                      {summary.allPassed
                        ? 'CONTRACT CERTIFIED — ALL 4 VERIFICATION PASSES CLEARED!'
                        : summary.watchdogFault
                          ? 'CONTROLLER WATCHDOG FAULT'
                          : 'VERIFICATION FAILED — SLA VIOLATION DETECTED'}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                      {summary.allPassed
                        ? `Tier: ${summary.mode === 'layman' ? 'MODE 1 (DISPATCH CONSOLE)' : 'MODE 2 (ENGINEER IDE)'} · Compare your Pareto tradeoffs below.`
                        : summary.error ?? 'Inspect the failed seed below and adjust your dispatch strategy.'}
                    </div>
                  </div>
                </div>
              </div>

              {/* 4-Pass Table */}
              {summary.passes.length > 0 && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
                  {summary.passes.map((p) => (
                    <div
                      key={p.passIndex}
                      className="console-section"
                      style={{
                        borderColor: p.passed ? 'var(--green-dim)' : 'var(--red-dim)',
                        fontSize: 10,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                        <strong style={{ color: p.passed ? 'var(--green)' : 'var(--red)' }}>
                          PASS {p.passIndex + 1}
                        </strong>
                        <span style={{ color: 'var(--text-muted)' }}>SEED #{p.seed}</span>
                      </div>
                      <div>Delivered: <strong>{p.metrics.deliveredPax}</strong></div>
                      <div>Avg Wait: <strong>{p.metrics.avgWaitSec.toFixed(1)}s</strong></div>
                      <div>Max Wait: <strong>{p.metrics.maxWaitSec.toFixed(1)}s</strong></div>
                      <div>Energy: <strong>{p.metrics.totalEnergyKwh.toFixed(2)} kWh</strong></div>
                      {!p.passed && p.failureReason && (
                        <div style={{ marginTop: 5, color: 'var(--red)', fontWeight: 700 }}>
                          {p.failureReason}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* 3-Axis Pareto Histograms */}
              {summary.allPassed && histAvg && histMax && histEnergy && (
                <div>
                  <div
                    style={{
                      fontSize: 11,
                      color: 'var(--amber)',
                      fontFamily: 'var(--font-display)',
                      letterSpacing: '0.1em',
                      marginBottom: 8,
                    }}
                  >
                    GLOBAL PARETO DISTRIBUTION HISTOGRAMS ({summary.mode === 'layman' ? 'MODE 1 TIER' : 'MODE 2 TIER'})
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10 }}>
                    <HistogramCard data={histAvg} color="#38d97c" />
                    <HistogramCard data={histMax} color="#ffb000" />
                    <HistogramCard data={histEnergy} color="#3cc6e8" />
                  </div>
                </div>
              )}

              {/* Footer Actions */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <button className="btn" onClick={onCopyShare}>
                  <Share2 size={12} /> COPY SHAREABLE SOLUTION URL
                </button>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn" onClick={onClose}>
                    RETURN TO WORKSPACE
                  </button>
                  {summary.allPassed && nextLevel && (
                    <button
                      className="btn btn-amber"
                      onClick={() => {
                        onNextLevel(nextLevel);
                        onClose();
                      }}
                    >
                      NEXT CONTRACT ({nextLevel.id}) <ArrowRight size={13} />
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
