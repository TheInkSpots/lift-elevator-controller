import React, { useState } from 'react';
import { Check, Mail, ArrowRight } from 'lucide-react';
import { CAMPAIGN_LEVELS } from '../engine/levels';
import { LevelSpec } from '../types/game';

interface ContractsModalProps {
  currentLevelId: string;
  completedMap: Record<string, { layman: boolean; engineer: boolean }>;
  onSelectLevel: (level: LevelSpec) => void;
  onClose: () => void;
}

const ACT_TITLES: Record<number, string> = {
  1: 'ACT I // FUNDAMENTALS & PEAK BURSTS',
  2: 'ACT II // ZONING, PRIORITY & CAPACITY',
  3: 'ACT III // REAL-WORLD CONSTRAINTS & DCS',
  4: 'ACT IV // FAULT TOLERANCE & CAPSTONE',
};

export const ContractsModal: React.FC<ContractsModalProps> = ({
  currentLevelId,
  completedMap,
  onSelectLevel,
  onClose,
}) => {
  const [selectedId, setSelectedId] = useState(
    CAMPAIGN_LEVELS.some((l) => l.id === currentLevelId) ? currentLevelId : '1-1'
  );
  const selected = CAMPAIGN_LEVELS.find((l) => l.id === selectedId) ?? CAMPAIGN_LEVELS[0];

  const acts = [1, 2, 3, 4];

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-window"
        style={{ width: 'min(980px, 94vw)', height: '82vh' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-titlebar">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Mail size={14} /> VERTI-MAIL // CONTRACT DISPATCH INBOX (16 CONTRACTS)
          </span>
          <button className="btn" onClick={onClose}>
            CLOSE
          </button>
        </div>

        <div style={{ flex: 1, minHeight: 0, display: 'grid', gridTemplateColumns: '340px 1fr' }}>
          {/* Left: Contract List grouped by Act */}
          <div style={{ borderRight: '1px solid var(--border-mid)', overflowY: 'auto', background: 'var(--bg-inset)', padding: 8 }}>
            {acts.map((act) => (
              <div key={act} style={{ marginBottom: 12 }}>
                <div
                  style={{
                    fontSize: 10,
                    fontFamily: 'var(--font-display)',
                    color: 'var(--amber)',
                    letterSpacing: '0.08em',
                    padding: '4px 6px',
                    borderBottom: '1px solid var(--border-mid)',
                    marginBottom: 4,
                  }}
                >
                  {ACT_TITLES[act]}
                </div>
                {CAMPAIGN_LEVELS.filter((l) => l.act === act).map((lvl) => {
                  const active = lvl.id === selected.id;
                  const status = completedMap[lvl.id];
                  return (
                    <button
                      key={lvl.id}
                      onClick={() => setSelectedId(lvl.id)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '6px 8px',
                        marginBottom: 3,
                        background: active ? 'rgba(255, 176, 0, 0.14)' : 'transparent',
                        border: `1px solid ${active ? 'var(--amber)' : 'transparent'}`,
                        color: active ? '#fff' : 'var(--text-main)',
                        cursor: 'pointer',
                        fontFamily: 'var(--font-mono)',
                        fontSize: 11,
                      }}
                    >
                      <div>
                        <span style={{ color: 'var(--amber)', fontWeight: 700, marginRight: 6 }}>{lvl.id}</span>
                        <span>{lvl.title}</span>
                        <div style={{ fontSize: 9, color: 'var(--text-dim)' }}>
                          {lvl.buildingType} · {lvl.floors}F / {lvl.shafts.length}C
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 3 }}>
                        {status?.layman && (
                          <span
                            title="Cleared in Mode 1 (Console)"
                            style={{
                              fontSize: 9,
                              padding: '1px 4px',
                              background: 'var(--green-dim)',
                              color: '#fff',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                            }}
                          >
                            <Check size={9} /> M1
                          </span>
                        )}
                        {status?.engineer && (
                          <span
                            title="Cleared in Mode 2 (Engineer IDE)"
                            style={{
                              fontSize: 9,
                              padding: '1px 4px',
                              background: '#174f63',
                              color: 'var(--cyan)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 2,
                            }}
                          >
                            <Check size={9} /> M2
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {/* Right: Diegetic Email Spec Viewer */}
          <div style={{ display: 'flex', flexDirection: 'column', padding: 16, overflowY: 'auto', gap: 14 }}>
            <div style={{ borderBottom: '1px solid var(--border-mid)', paddingBottom: 10 }}>
              <div style={{ fontSize: 10, color: 'var(--text-dim)' }}>
                FROM: <strong style={{ color: 'var(--text-main)' }}>{selected.senderName}</strong> ({selected.senderRole})
              </div>
              <div style={{ fontSize: 10, color: 'var(--text-dim)', marginTop: 2 }}>
                SUBJ: <strong style={{ color: 'var(--amber)' }}>{selected.emailSubject}</strong>
              </div>
              <div style={{ fontSize: 10, color: 'var(--cyan)', marginTop: 4 }}>
                PEDAGOGICAL FOCUS: {selected.coreConcept}
              </div>
            </div>

            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                fontFamily: 'var(--font-mono)',
                fontSize: 12,
                lineHeight: 1.6,
                color: '#dbe6f2',
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-mid)',
                padding: 14,
              }}
            >
              {selected.emailBody}
            </pre>

            {/* Engineering Spec Sheet */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <div className="console-section">
                <div className="console-label" style={{ marginBottom: 4 }}>BUILDING TOPOLOGY</div>
                <div>Floors: <strong>{selected.floors}</strong> ({selected.floorHeightM}m/flr)</div>
                <div>Shafts: <strong>{selected.shafts.length}</strong></div>
                <div>DCS Keypads: <strong style={{ color: selected.dcsEnabled ? 'var(--green)' : 'var(--text-dim)' }}>{selected.dcsEnabled ? 'ENABLED' : 'HALL ONLY'}</strong></div>
              </div>
              <div className="console-section">
                <div className="console-label" style={{ marginBottom: 4 }}>CONTRACT SLA</div>
                <div>Max Wait: <strong style={{ color: 'var(--amber)' }}>≤ {selected.sla.maxWaitSec}s</strong></div>
                <div>Avg Wait: <strong style={{ color: 'var(--green)' }}>≤ {selected.sla.maxAvgWaitSec}s</strong></div>
                <div>Abandoned: <strong>≤ {selected.sla.maxAbandoned}</strong></div>
                {selected.sla.vipFloor && (
                  <div style={{ color: 'var(--amber)' }}>VIP F{selected.sla.vipFloor}: ≤ {selected.sla.vipMaxWaitSec}s</div>
                )}
              </div>
              <div className="console-section">
                <div className="console-label" style={{ marginBottom: 4 }}>SPECIAL CONSTRAINTS</div>
                <div>Shift Length: <strong>{Math.round(selected.durationSec / 60)} min</strong></div>
                <div>Power Cap: <strong>{selected.powerCapMaxAccelCars ? `${selected.powerCapMaxAccelCars} cars accel` : 'None'}</strong></div>
                <div>Hazards: <strong style={{ color: 'var(--cyan)' }}>
                  {selected.specialEvents?.length
                    ? selected.specialEvents.map((e) => e.type).join(', ')
                    : selected.adversarialDoublePress
                      ? 'GHOST CALLS'
                      : selected.cargoMode
                        ? 'HEAVY FREIGHT'
                        : selected.skyLobbyFloor
                          ? `SKY LOBBY F${selected.skyLobbyFloor}`
                          : 'NOMINAL'}
                </strong></div>
              </div>
            </div>

            <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                className="btn btn-amber"
                style={{ padding: '8px 18px', fontSize: 12 }}
                onClick={() => {
                  onSelectLevel(selected);
                  onClose();
                }}
              >
                LOAD CONTRACT {selected.id} <ArrowRight size={14} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
