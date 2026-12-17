import React from 'react';
import {
  RotateCcw,
  StepForward,
  Play,
  Pause,
  FastForward,
  Zap,
  AlertOctagon,
  CheckCircle2,
  Mail,
  Wrench,
  Share2,
  Spade,
  Monitor,
} from 'lucide-react';
import { LevelSpec, SimSnapshot } from '../types/game';

export type PlaySpeed = 0 | 1 | 10 | 100;

interface TopBarProps {
  level: LevelSpec;
  snapshot: SimSnapshot | null;
  speed: PlaySpeed;
  busy: boolean;
  crtEnabled: boolean;
  onReset: () => void;
  onStep: () => void;
  onSetSpeed: (s: PlaySpeed) => void;
  onSkipToViolation: () => void;
  onVerifyAll: () => void;
  onOpenContracts: () => void;
  onOpenBuilder: () => void;
  onCopyShareLink: () => void;
  onOpenSolitaire: () => void;
  onToggleCrt: () => void;
}

function formatClock(totalSec: number): string {
  const s = Math.floor(totalSec) % 86400;
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = s % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

export const TopBar: React.FC<TopBarProps> = ({
  level,
  snapshot,
  speed,
  busy,
  crtEnabled,
  onReset,
  onStep,
  onSetSpeed,
  onSkipToViolation,
  onVerifyAll,
  onOpenContracts,
  onOpenBuilder,
  onCopyShareLink,
  onOpenSolitaire,
  onToggleCrt,
}) => {
  const m = snapshot?.metrics;
  const progressPct = m ? Math.min(100, (m.elapsedSec / Math.max(1, level.durationSec)) * 100) : 0;

  return (
    <header style={{ display: 'flex', flexDirection: 'column', borderBottom: '1px solid var(--border-mid)', background: 'var(--bg-panel)' }}>
      {/* Row 1: Diegetic VERTI-OS Titlebar & Desktop Apps */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '4px 10px',
          background: 'linear-gradient(90deg, #1f190b 0%, #141c25 45%, #11171f 100%)',
          borderBottom: '1px solid var(--border-mid)',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 15,
              color: 'var(--amber)',
              letterSpacing: '0.14em',
              fontWeight: 700,
            }}
          >
            SHAFT-90
          </span>
          <span style={{ color: 'var(--border-hi)' }}>|</span>
          <button
            className="btn"
            style={{ padding: '2px 8px', fontSize: 10, borderColor: 'var(--amber-dim)', color: 'var(--amber)' }}
            onClick={onOpenContracts}
          >
            <Mail size={11} />
            CONTRACT {level.id}: {level.title.toUpperCase()} ({level.buildingType.toUpperCase()})
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn" style={{ padding: '2px 8px', fontSize: 10 }} onClick={onOpenBuilder}>
            <Wrench size={11} /> BUILDER.EXE
          </button>
          <button className="btn" style={{ padding: '2px 8px', fontSize: 10 }} onClick={onCopyShareLink}>
            <Share2 size={11} /> SHARE URL
          </button>
          <button className="btn" style={{ padding: '2px 8px', fontSize: 10 }} onClick={onOpenSolitaire} title="Launch SHAFT-SOL Patience Mini-Game">
            <Spade size={11} /> SHAFTSOL.EXE
          </button>
          <button
            className={`btn ${crtEnabled ? 'btn-active' : ''}`}
            style={{ padding: '2px 7px', fontSize: 10 }}
            onClick={onToggleCrt}
            title="Toggle subtle CRT scanlines"
          >
            <Monitor size={11} /> CRT
          </button>
        </div>
      </div>

      {/* Row 2: Deterministic Transport Bar + Live KPI Strip */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '6px 10px',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        {/* VCR Transport Controls */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button className="btn" onClick={onReset} disabled={busy} title="Reset to T=0">
            <RotateCcw size={12} /> RESET
          </button>
          <button className="btn" onClick={onStep} disabled={busy || speed !== 0} title="Step exactly +1 second">
            <StepForward size={12} /> STEP +1s
          </button>
          <button
            className={`btn ${speed === 1 ? 'btn-amber' : ''}`}
            onClick={() => onSetSpeed(speed === 1 ? 0 : 1)}
            disabled={busy}
            title="Play 1x Real-Time"
          >
            {speed === 1 ? <Pause size={12} /> : <Play size={12} />} 1×
          </button>
          <button
            className={`btn ${speed === 10 ? 'btn-amber' : ''}`}
            onClick={() => onSetSpeed(speed === 10 ? 0 : 10)}
            disabled={busy}
            title="Fast 10x"
          >
            <FastForward size={12} /> 10×
          </button>
          <button
            className={`btn ${speed === 100 ? 'btn-amber' : ''}`}
            onClick={() => onSetSpeed(speed === 100 ? 0 : 100)}
            disabled={busy}
            title="Warp 100x"
          >
            <Zap size={12} /> 100×
          </button>
          <button
            className="btn"
            onClick={onSkipToViolation}
            disabled={busy}
            title="Fast-forward until first SLA violation or shift end"
            style={{ color: '#ff8a96' }}
          >
            <AlertOctagon size={12} /> SKIP TO VIOLATION
          </button>
          <button
            className="btn btn-green"
            onClick={onVerifyAll}
            disabled={busy}
            title="Run all 4 deterministic verification passes (Nominal + 3 Stress Seeds)"
            style={{ marginLeft: 4 }}
          >
            <CheckCircle2 size={12} /> VERIFY (4 PASSES)
          </button>
        </div>

        {/* Live KPI Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-mid)',
            padding: '4px 12px',
            fontSize: 11,
          }}
        >
          <div>
            <span style={{ color: 'var(--text-muted)', fontSize: 9, display: 'block' }}>CLOCK ({progressPct.toFixed(0)}%)</span>
            <strong style={{ color: 'var(--amber)', fontFamily: 'var(--font-display)', fontSize: 13 }}>
              {formatClock(m?.clockSec ?? level.startClockSec)}
            </strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', fontSize: 9, display: 'block' }}>DELIVERED / WAIT</span>
            <strong>
              <span style={{ color: 'var(--green)' }}>{m?.deliveredPax ?? 0}</span>
              <span style={{ color: 'var(--text-dim)' }}> / {m?.waitingPax ?? 0}</span>
            </strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', fontSize: 9, display: 'block' }}>AVG WAIT (≤{level.sla.maxAvgWaitSec}s)</span>
            <strong style={{ color: (m?.avgWaitSec ?? 0) > level.sla.maxAvgWaitSec ? 'var(--red)' : 'var(--text-main)' }}>
              {(m?.avgWaitSec ?? 0).toFixed(1)}s
            </strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', fontSize: 9, display: 'block' }}>MAX WAIT (≤{level.sla.maxWaitSec}s)</span>
            <strong
              className={(m?.maxWaitSec ?? 0) > level.sla.maxWaitSec ? 'blink-red' : ''}
              style={{ color: (m?.maxWaitSec ?? 0) > level.sla.maxWaitSec ? 'var(--red)' : 'var(--amber)' }}
            >
              {(m?.maxWaitSec ?? 0).toFixed(1)}s
            </strong>
          </div>
          <div>
            <span style={{ color: 'var(--text-muted)', fontSize: 9, display: 'block' }}>ENERGY / DRAW</span>
            <strong>
              <span style={{ color: 'var(--cyan)' }}>{(m?.totalEnergyKwh ?? 0).toFixed(2)} kWh</span>
              <span style={{ color: 'var(--text-dim)', fontSize: 10 }}> ({(m?.currentPowerKw ?? 0).toFixed(0)}kW)</span>
            </strong>
          </div>
        </div>
      </div>
    </header>
  );
};
