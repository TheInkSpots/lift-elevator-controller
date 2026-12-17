import React, { useState } from 'react';
import { Code2, Clock, Layers, ShieldAlert, ArrowRight } from 'lucide-react';
import { compilePolicyToCode } from '../engine/policyCompiler';
import { CoreStrategy, IdleParking, LevelSpec, PolicyConfig, TimeBlockPolicy } from '../types/game';
import { CAR_COLORS } from './ShaftCanvas';

interface Mode1ConsoleProps {
  level: LevelSpec;
  policy: PolicyConfig;
  onChangePolicy: (next: PolicyConfig) => void;
  onForkToEngineer: (generatedCode: string) => void;
  elapsedSec: number;
}

const STRATEGIES: { id: CoreStrategy; label: string; hint: string }[] = [
  { id: 'FCFS', label: 'FCFS', hint: 'First-Come, First-Served queue order' },
  { id: 'NEAREST', label: 'NEAREST', hint: 'Greedy closest floor next' },
  { id: 'SCAN', label: 'SCAN', hint: 'Elevator sweep end-to-end' },
  { id: 'LOOK', label: 'LOOK', hint: 'Sweep & reverse when no calls ahead' },
  { id: 'CSCAN', label: 'C-SCAN', hint: 'Circular upward sweep wrap-around' },
];

const PARKING_OPTS: { id: IdleParking; label: string; desc: string }[] = [
  { id: 'STAY', label: 'STAY PUT', desc: 'Lowest energy; hold last floor' },
  { id: 'LOBBY', label: 'RETURN LOBBY', desc: 'Best for morning up-peak surges' },
  { id: 'SPREAD', label: 'SPREAD EVEN', desc: 'Balanced coverage across zones' },
];

export const Mode1Console: React.FC<Mode1ConsoleProps> = ({
  level,
  policy,
  onChangePolicy,
  onForkToEngineer,
  elapsedSec,
}) => {
  const [activeBlock, setActiveBlock] = useState<'morning' | 'midday' | 'evening'>('morning');
  const [inspectOpen, setInspectOpen] = useState(false);

  const currentLiveBlock: 'morning' | 'midday' | 'evening' = !policy.useTimeSchedule
    ? 'morning'
    : elapsedSec / Math.max(1, level.durationSec) < 0.33
      ? 'morning'
      : elapsedSec / Math.max(1, level.durationSec) < 0.66
        ? 'midday'
        : 'evening';

  const editedBlockKey = policy.useTimeSchedule ? activeBlock : 'morning';
  const blockPolicy = policy[editedBlockKey];

  const updateBlock = (patch: Partial<TimeBlockPolicy>) => {
    if (!policy.useTimeSchedule) {
      const nextBlock = { ...policy.morning, ...patch };
      onChangePolicy({
        ...policy,
        morning: nextBlock,
        midday: nextBlock,
        evening: nextBlock,
      });
    } else {
      onChangePolicy({
        ...policy,
        [activeBlock]: { ...policy[activeBlock], ...patch },
      });
    }
  };

  const updateZone = (carId: number, patch: Partial<{ minFloor: number; maxFloor: number; includeLobby: boolean }>) => {
    const nextZones = policy.zones.map((z) => {
      if (z.carId !== carId) return z;
      const spec = level.shafts.find((s) => s.id === carId)!;
      const hardMin = spec.servedFloors[0];
      const hardMax = spec.servedFloors[spec.servedFloors.length - 1];
      let minFloor = patch.minFloor ?? z.minFloor;
      let maxFloor = patch.maxFloor ?? z.maxFloor;
      minFloor = Math.max(hardMin, Math.min(hardMax, minFloor));
      maxFloor = Math.max(hardMin, Math.min(hardMax, maxFloor));
      if (minFloor > maxFloor) {
        if (patch.minFloor !== undefined) maxFloor = minFloor;
        else minFloor = maxFloor;
      }
      return {
        ...z,
        minFloor,
        maxFloor,
        includeLobby: patch.includeLobby ?? z.includeLobby,
      };
    });
    onChangePolicy({ ...policy, zones: nextZones });
  };

  const applyZonePreset = (preset: 'FULL' | 'SPLIT_BANDS') => {
    if (preset === 'FULL') {
      onChangePolicy({
        ...policy,
        zones: level.shafts.map((s) => ({
          carId: s.id,
          minFloor: s.servedFloors[0],
          maxFloor: s.servedFloors[s.servedFloors.length - 1],
          includeLobby: s.servedFloors.includes(1),
        })),
      });
      return;
    }

    // Evenly partition full-shaft cars into non-overlapping bands with lobby access
    const fullShafts = level.shafts.filter(
      (s) => s.servedFloors.length > Math.floor(level.floors * 0.5)
    );
    const bandCount = Math.max(1, fullShafts.length);
    const span = level.floors - 1;
    const nextZones = level.shafts.map((s) => {
      const idx = fullShafts.findIndex((fs) => fs.id === s.id);
      if (idx === -1) {
        return {
          carId: s.id,
          minFloor: s.servedFloors[0],
          maxFloor: s.servedFloors[s.servedFloors.length - 1],
          includeLobby: s.servedFloors.includes(1),
        };
      }
      const minF = idx === 0 ? 1 : Math.floor(1 + (idx / bandCount) * span) + 1;
      const maxF = idx === bandCount - 1 ? level.floors : Math.floor(1 + ((idx + 1) / bandCount) * span);
      return {
        carId: s.id,
        minFloor: Math.max(s.servedFloors[0], minF),
        maxFloor: Math.min(s.servedFloors[s.servedFloors.length - 1], Math.max(minF, maxF)),
        includeLobby: s.servedFloors.includes(1),
      };
    });
    onChangePolicy({ ...policy, zones: nextZones });
  };

  const generatedCode = inspectOpen ? compilePolicyToCode(policy, level) : '';

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
        padding: 10,
        height: '100%',
        overflowY: 'auto',
      }}
    >
      {/* Time-of-Day Scheduler Strip */}
      <div className="console-section">
        <div className="console-label" style={{ marginBottom: policy.useTimeSchedule ? 8 : 0 }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Clock size={12} color="var(--amber)" />
            TIME-OF-DAY POLICY SCHEDULER
          </span>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: policy.useTimeSchedule ? 'var(--amber)' : 'var(--text-dim)' }}>
            <input
              type="checkbox"
              checked={policy.useTimeSchedule}
              onChange={(e) => onChangePolicy({ ...policy, useTimeSchedule: e.target.checked })}
            />
            {policy.useTimeSchedule ? '3-PHASE SCHEDULE ACTIVE' : 'SINGLE STATIC POLICY'}
          </label>
        </div>

        {policy.useTimeSchedule && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6 }}>
            {(['morning', 'midday', 'evening'] as const).map((blk, i) => {
              const isEditing = activeBlock === blk;
              const isLive = currentLiveBlock === blk;
              const labels = ['PHASE 1 // MORNING (0-33%)', 'PHASE 2 // MIDDAY (33-66%)', 'PHASE 3 // EVENING (66-100%)'];
              return (
                <button
                  key={blk}
                  className={`btn ${isEditing ? 'btn-active' : ''}`}
                  style={{ flexDirection: 'column', alignItems: 'flex-start', padding: '6px 8px', gap: 2 }}
                  onClick={() => setActiveBlock(blk)}
                >
                  <div style={{ display: 'flex', width: '100%', justifyContent: 'space-between', fontSize: 10 }}>
                    <span>{labels[i]}</span>
                    {isLive && <span className="led-dot green" title="Currently Active Phase" />}
                  </div>
                  <div style={{ fontSize: 10, color: 'var(--text-dim)', fontWeight: 400 }}>
                    {policy[blk].strategy} · {policy[blk].idleParking}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Core Dispatch Strategy Selector */}
      <div className="console-section">
        <div className="console-label">
          <span>CORE DISPATCH ALGORITHM {policy.useTimeSchedule ? `(${activeBlock.toUpperCase()})` : ''}</span>
          <span style={{ color: 'var(--amber)' }}>
            {STRATEGIES.find((s) => s.id === blockPolicy.strategy)?.hint}
          </span>
        </div>

        <div className="rocker-grid">
          {STRATEGIES.map((s) => {
            const selected = blockPolicy.strategy === s.id;
            return (
              <button
                key={s.id}
                className={`rocker-btn ${selected ? 'selected' : ''}`}
                onClick={() => updateBlock({ strategy: s.id })}
              >
                <span className={`led-dot ${selected ? 'on' : ''}`} />
                <span style={{ fontSize: 12, fontWeight: 700 }}>{s.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Behavioral Modifiers */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        {/* Idle Parking */}
        <div className="console-section">
          <div className="console-label">
            <span>IDLE CAR PARKING</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            {PARKING_OPTS.map((opt) => {
              const sel = blockPolicy.idleParking === opt.id;
              return (
                <button
                  key={opt.id}
                  className={`btn ${sel ? 'btn-active' : ''}`}
                  style={{ justifyContent: 'space-between', padding: '6px 8px' }}
                  onClick={() => updateBlock({ idleParking: opt.id })}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span className={`led-dot ${sel ? 'on' : ''}`} />
                    {opt.label}
                  </span>
                  <span style={{ fontSize: 9, color: 'var(--text-dim)', fontWeight: 400, textTransform: 'none' }}>
                    {opt.desc}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Toggles & Anti-Starvation Slider */}
        <div className="console-section" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 8 }}>
          <div className="console-label" style={{ marginBottom: 0 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <ShieldAlert size={12} color="var(--amber)" />
              OVERRIDE SWITCHES
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className={`btn ${blockPolicy.fullCarBypass ? 'btn-active' : ''}`}
              style={{ flexDirection: 'column', padding: '7px 6px', gap: 3 }}
              onClick={() => updateBlock({ fullCarBypass: !blockPolicy.fullCarBypass })}
            >
              <span className={`led-dot ${blockPolicy.fullCarBypass ? 'green' : ''}`} />
              <span>FULL-CAR BYPASS</span>
              <span style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                {blockPolicy.fullCarBypass ? 'ENABLED' : 'DISABLED'}
              </span>
            </button>

            <button
              className={`btn ${blockPolicy.vipPriority ? 'btn-active' : ''}`}
              style={{ flexDirection: 'column', padding: '7px 6px', gap: 3 }}
              onClick={() => updateBlock({ vipPriority: !blockPolicy.vipPriority })}
            >
              <span className={`led-dot ${blockPolicy.vipPriority ? 'on' : ''}`} />
              <span>VIP PRIORITY</span>
              <span style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                {blockPolicy.vipPriority ? 'PREEMPTIVE' : 'STANDARD'}
              </span>
            </button>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, marginBottom: 4 }}>
              <span style={{ color: 'var(--text-dim)' }}>ANTI-STARVATION OVERRIDE</span>
              <strong style={{ color: blockPolicy.antiStarvationSec > 0 ? 'var(--amber)' : 'var(--text-muted)' }}>
                {blockPolicy.antiStarvationSec > 0 ? `> ${blockPolicy.antiStarvationSec}s` : 'OFF'}
              </strong>
            </div>
            <input
              type="range"
              min={0}
              max={180}
              step={15}
              value={blockPolicy.antiStarvationSec}
              onChange={(e) => {
                const v = Number(e.target.value);
                updateBlock({ antiStarvationSec: v === 15 ? 30 : v });
              }}
              style={{ width: '100%' }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9, color: 'var(--text-muted)' }}>
              <span>OFF</span>
              <span>30s</span>
              <span>90s</span>
              <span>180s</span>
            </div>
          </div>
        </div>
      </div>

      {/* Zone Split Brackets */}
      <div className="console-section">
        <div className="console-label">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={12} color="var(--amber)" />
            SPATIAL PARTITIONING // ZONE SPLIT BRACKETS
          </span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button className="btn" style={{ padding: '2px 7px', fontSize: 10 }} onClick={() => applyZonePreset('FULL')}>
              RESET FULL
            </button>
            {level.shafts.length > 1 && (
              <button className="btn" style={{ padding: '2px 7px', fontSize: 10 }} onClick={() => applyZonePreset('SPLIT_BANDS')}>
                AUTO BAND SPLIT
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          {level.shafts.map((shaft, idx) => {
            const z = policy.zones.find((item) => item.carId === shaft.id) ?? {
              carId: shaft.id,
              minFloor: shaft.servedFloors[0],
              maxFloor: shaft.servedFloors[shaft.servedFloors.length - 1],
              includeLobby: shaft.servedFloors.includes(1),
            };
            const hardMin = shaft.servedFloors[0];
            const hardMax = shaft.servedFloors[shaft.servedFloors.length - 1];
            const isExpress = Boolean(shaft.isExpress);

            return (
              <div
                key={shaft.id}
                style={{
                  display: 'grid',
                  gridTemplateColumns: '68px 1fr 1fr 84px',
                  alignItems: 'center',
                  gap: 8,
                  padding: '4px 6px',
                  background: '#10161e',
                  border: '1px solid #1e2a38',
                  fontSize: 10,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontWeight: 700, color: CAR_COLORS[idx % CAR_COLORS.length] }}>
                  <span style={{ width: 6, height: 10, background: CAR_COLORS[idx % CAR_COLORS.length] }} />
                  {shaft.name}
                </span>

                {isExpress ? (
                  <span style={{ gridColumn: 'span 3', color: 'var(--cyan)' }}>
                    EXPRESS SHAFT FIXED STOPS: {shaft.servedFloors.map((f) => `F${f}`).join(' ↔ ')}
                  </span>
                ) : (
                  <>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--text-muted)', minWidth: 38 }}>MIN F{z.minFloor}</span>
                      <input
                        type="range"
                        min={hardMin}
                        max={hardMax}
                        value={z.minFloor}
                        onChange={(e) => updateZone(shaft.id, { minFloor: Number(e.target.value) })}
                        style={{ flex: 1 }}
                      />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ color: 'var(--text-muted)', minWidth: 42 }}>MAX F{z.maxFloor}</span>
                      <input
                        type="range"
                        min={hardMin}
                        max={hardMax}
                        value={z.maxFloor}
                        onChange={(e) => updateZone(shaft.id, { maxFloor: Number(e.target.value) })}
                        style={{ flex: 1 }}
                      />
                    </label>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-dim)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        disabled={!shaft.servedFloors.includes(1)}
                        checked={z.includeLobby && shaft.servedFloors.includes(1)}
                        onChange={(e) => updateZone(shaft.id, { includeLobby: e.target.checked })}
                      />
                      +LOBBY
                    </label>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* The Bridge: Inspect Underlying Logic -> Fork to Mode 2 */}
      <div
        className="console-section"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'linear-gradient(90deg, rgba(255,176,0,0.08) 0%, #0b1016 70%)',
          borderColor: 'var(--amber-dim)',
        }}
      >
        <div>
          <div style={{ color: 'var(--amber)', fontWeight: 700, fontSize: 11 }}>
            THE BRIDGE // INSPECT GENERATED CONTROLLER CODE
          </div>
          <div style={{ color: 'var(--text-dim)', fontSize: 10 }}>
            View the exact JavaScript compiled from your switchboard settings, or fork it into Engineer IDE (Mode 2).
          </div>
        </div>
        <button className="btn btn-amber" onClick={() => setInspectOpen(true)}>
          <Code2 size={13} /> INSPECT LOGIC
        </button>
      </div>

      {/* Inspect Logic Modal */}
      {inspectOpen && (
        <div className="modal-backdrop" onClick={() => setInspectOpen(false)}>
          <div
            className="modal-window"
            style={{ width: 'min(760px, 92vw)', height: '78vh' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-titlebar">
              <span>COMPILED DISPATCH LOGIC // READ-ONLY PREVIEW</span>
              <button className="btn" onClick={() => setInspectOpen(false)}>
                CLOSE
              </button>
            </div>
            <pre
              style={{
                flex: 1,
                margin: 0,
                padding: 14,
                overflow: 'auto',
                background: '#080b0f',
                color: '#cfe0ee',
                fontSize: 11,
                lineHeight: 1.5,
              }}
            >
              {generatedCode}
            </pre>
            <div
              style={{
                padding: '10px 14px',
                borderTop: '1px solid var(--border-mid)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: 'var(--bg-inset)',
              }}
            >
              <span style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                Forking copies this script into Mode 2 (Controller IDE) so you can hand-tune heuristics & edge cases.
              </span>
              <button
                className="btn btn-amber"
                onClick={() => {
                  onForkToEngineer(generatedCode);
                  setInspectOpen(false);
                }}
              >
                FORK TO MODE 2 IDE <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
