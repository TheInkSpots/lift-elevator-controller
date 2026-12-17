import React, { useState } from 'react';
import { Wrench, Play, Share2 } from 'lucide-react';
import { createCustomLevel } from '../engine/levels';
import { LevelSpec } from '../types/game';

interface LevelBuilderModalProps {
  onLoadCustomLevel: (level: LevelSpec) => void;
  onShareCustomLevel: (level: LevelSpec) => void;
  onClose: () => void;
}

export const LevelBuilderModal: React.FC<LevelBuilderModalProps> = ({
  onLoadCustomLevel,
  onShareCustomLevel,
  onClose,
}) => {
  const [title, setTitle] = useState('Midnight Tower Challenge');
  const [floors, setFloors] = useState(18);
  const [cars, setCars] = useState(4);
  const [durationSec, setDurationSec] = useState(900);
  const [maxWaitSec, setMaxWaitSec] = useState(90);
  const [dcsEnabled, setDcsEnabled] = useState(false);
  const [upPeakRatio, setUpPeakRatio] = useState(0.5);
  const [downPeakRatio, setDownPeakRatio] = useState(0.3);
  const [buckets, setBuckets] = useState<number[]>([3, 5, 12, 16, 10, 6, 4, 8, 14, 15, 7, 3]);

  const buildSpec = () =>
    createCustomLevel({
      title,
      floors,
      cars,
      dcsEnabled,
      durationSec,
      maxWaitSec,
      buckets,
      upPeakRatio,
      downPeakRatio,
    });

  const updateBucket = (idx: number, val: number) => {
    const next = [...buckets];
    next[idx] = Math.max(0, Math.min(30, val));
    setBuckets(next);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(760px, 94vw)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-titlebar">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Wrench size={14} /> BUILDER.EXE // CUSTOM BUILDING & TRAFFIC CURVE ARCHITECT
          </span>
          <button className="btn" onClick={onClose}>
            CLOSE
          </button>
        </div>

        <div style={{ padding: 16, display: 'flex', flexDirection: 'column', gap: 14, overflowY: 'auto' }}>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr', gap: 10 }}>
            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>CONTRACT TITLE</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                style={{
                  background: '#0f161f',
                  border: '1px solid var(--border-mid)',
                  color: '#fff',
                  padding: '5px 8px',
                  fontFamily: 'var(--font-mono)',
                }}
              />
            </label>

            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>FLOORS: {floors}</span>
              <input type="range" min={4} max={60} value={floors} onChange={(e) => setFloors(Number(e.target.value))} />
            </label>

            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>SHAFTS: {cars}</span>
              <input type="range" min={1} max={10} value={cars} onChange={(e) => setCars(Number(e.target.value))} />
            </label>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>SHIFT: {Math.round(durationSec / 60)}m</span>
              <input type="range" min={300} max={1800} step={60} value={durationSec} onChange={(e) => setDurationSec(Number(e.target.value))} />
            </label>
            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>MAX WAIT SLA: {maxWaitSec}s</span>
              <input type="range" min={40} max={160} step={5} value={maxWaitSec} onChange={(e) => setMaxWaitSec(Number(e.target.value))} />
            </label>
            <label className="console-section" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="console-label" style={{ marginBottom: 0 }}>UP-PEAK %: {Math.round(upPeakRatio * 100)}%</span>
              <input
                type="range"
                min={0}
                max={0.95}
                step={0.05}
                value={upPeakRatio}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setUpPeakRatio(v);
                  if (v + downPeakRatio > 1) setDownPeakRatio(Number((1 - v).toFixed(2)));
                }}
              />
            </label>
            <label className="console-section" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, cursor: 'pointer' }}>
              <input type="checkbox" checked={dcsEnabled} onChange={(e) => setDcsEnabled(e.target.checked)} />
              <span>DCS KEYPADS</span>
            </label>
          </div>

          {/* Interactive 12-Bucket Passenger Arrival Curve Editor */}
          <div className="console-section">
            <div className="console-label">
              <span>PASSENGER ARRIVAL RATE TIMELINE (PAX / MIN — DRAG SLIDERS TO SHAPE SURGES)</span>
              <span style={{ color: 'var(--amber)' }}>PEAK: {Math.max(...buckets)} pax/min</span>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, 1fr)', gap: 6, alignItems: 'end', height: 150, paddingTop: 10 }}>
              {buckets.map((val, idx) => (
                <div key={idx} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: 4 }}>
                  <span style={{ fontSize: 9, color: 'var(--amber)' }}>{val}</span>
                  <div
                    onClick={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const relY = 1 - (e.clientY - rect.top) / rect.height;
                      updateBucket(idx, Math.round(relY * 30));
                    }}
                    style={{
                      width: '100%',
                      height: 105,
                      background: '#0a1017',
                      border: '1px solid #223040',
                      display: 'flex',
                      alignItems: 'flex-end',
                      cursor: 'ns-resize',
                    }}
                    title="Click bar height to set arrivals/min"
                  >
                    <div
                      style={{
                        width: '100%',
                        height: `${(val / 30) * 100}%`,
                        background: val > 18 ? 'var(--red)' : val > 10 ? 'var(--amber)' : 'var(--green)',
                        transition: 'height 0.08s',
                      }}
                    />
                  </div>
                  <span style={{ fontSize: 9, color: 'var(--text-muted)' }}>T{idx + 1}</span>
                </div>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <button
              className="btn"
              onClick={() => onShareCustomLevel(buildSpec())}
            >
              <Share2 size={12} /> EXPORT PLAYABLE CHALLENGE URL
            </button>
            <button
              className="btn btn-amber"
              onClick={() => {
                onLoadCustomLevel(buildSpec());
                onClose();
              }}
            >
              <Play size={12} /> LAUNCH CUSTOM SIMULATION
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
