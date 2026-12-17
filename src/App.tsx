import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Sliders, Terminal, Activity, BarChart3, BookOpen, Check } from 'lucide-react';
import { CAMPAIGN_LEVELS, createDefaultPolicy, getLevelById } from './engine/levels';
import { createStarterEngineerCode } from './engine/policyCompiler';
import {
  LevelSpec,
  PlayMode,
  PolicyConfig,
  SimSnapshot,
  SolutionSlot,
  VerificationSummary,
} from './types/game';
import { SimHost } from './worker/simHost';
import { getCompletedLevelIds, getLevelSlots, saveLevelSlot } from './utils/storage';
import { buildShareUrl, decodeShareHash } from './utils/share';
import { PlaySpeed, TopBar } from './components/TopBar';
import { ShaftCanvas } from './components/ShaftCanvas';
import { Mode1Console } from './components/Mode1Console';
import { Mode2Editor } from './components/Mode2Editor';
import { SpaceTimeChart } from './components/SpaceTimeChart';
import { HeatmapView } from './components/HeatmapView';
import { ManualView } from './components/ManualView';
import { ContractsModal } from './components/ContractsModal';
import { VerifyModal } from './components/VerifyModal';
import { LevelBuilderModal } from './components/LevelBuilderModal';
import { SolitaireModal } from './components/SolitaireModal';

type RightTab = 'controller' | 'spacetime' | 'heatmap' | 'manual';

export const App: React.FC = () => {
  // Boot state (check shareable URL hash first)
  const initialBoot = useRef<{
    level: LevelSpec;
    slots: SolutionSlot[];
    activeSlot: number;
    sharedToast: string | null;
  } | null>(null);

  if (!initialBoot.current) {
    const shared = decodeShareHash(window.location.hash);
    if (shared) {
      const level = shared.customLevel ?? getLevelById(shared.levelId);
      const slots = getLevelSlots(level);
      slots[0] = {
        ...slots[0],
        mode: shared.mode,
        policy: shared.policy ?? createDefaultPolicy(level),
        code: shared.code ?? createStarterEngineerCode(level),
        name: 'SLOT 1 // SHARED',
      };
      initialBoot.current = {
        level,
        slots,
        activeSlot: 0,
        sharedToast: `LOADED SHARED ${shared.customLevel ? 'CUSTOM CHALLENGE' : `CONTRACT ${level.id}`} (${shared.mode.toUpperCase()})`,
      };
    } else {
      const level = CAMPAIGN_LEVELS[0];
      initialBoot.current = {
        level,
        slots: getLevelSlots(level),
        activeSlot: 0,
        sharedToast: null,
      };
    }
  }

  const [level, setLevel] = useState<LevelSpec>(initialBoot.current.level);
  const [slots, setSlots] = useState<SolutionSlot[]>(initialBoot.current.slots);
  const [activeSlotIdx, setActiveSlotIdx] = useState<number>(initialBoot.current.activeSlot);
  const [rightTab, setRightTab] = useState<RightTab>('controller');
  const [speed, setSpeed] = useState<PlaySpeed>(0);
  const [busy, setBusy] = useState(false);
  const [snapshot, setSnapshot] = useState<SimSnapshot | null>(null);
  const [crtEnabled, setCrtEnabled] = useState(true);
  const [toast, setToast] = useState<string | null>(initialBoot.current.sharedToast);

  // Modals
  const [contractsOpen, setContractsOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [solitaireOpen, setSolitaireOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [verifyRunning, setVerifyRunning] = useState(false);
  const [verifySummary, setVerifySummary] = useState<VerificationSummary | null>(null);
  const [completedMap, setCompletedMap] = useState<Record<string, { layman: boolean; engineer: boolean }>>(() =>
    getCompletedLevelIds()
  );

  const hostRef = useRef<SimHost | null>(null);
  const inFlightStepRef = useRef(false);
  const codeDirtyRef = useRef(false);

  const currentSlot = slots[activeSlotIdx] ?? slots[0];

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Initialize SimHost lifecycle
  useEffect(() => {
    const host = new SimHost();
    hostRef.current = host;
    return () => {
      host.destroy();
      hostRef.current = null;
    };
  }, []);

  const handleWatchdogOrError = useCallback((err: unknown) => {
    setSpeed(0);
    const msg = err instanceof Error ? err.message : String(err);
    const isWatchdog = msg.includes('WATCHDOG');
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            telemetry: {
              ...prev.telemetry,
              watchdogFault: isWatchdog,
              error: isWatchdog
                ? 'Execution exceeded per-tick CPU watchdog budget (infinite loop halted safely).'
                : msg,
            },
          }
        : prev
    );
    showToast(isWatchdog ? 'CONTROLLER WATCHDOG FAULT — WORKER RESET' : `SIM ERROR: ${msg}`);
  }, [showToast]);

  const initSimulation = useCallback(
    async (targetLevel: LevelSpec, slot: SolutionSlot) => {
      const host = hostRef.current;
      if (!host) return;
      codeDirtyRef.current = false;
      try {
        const snap = await host.init(
          targetLevel,
          targetLevel.nominalSeed,
          0,
          slot.mode,
          slot.policy,
          slot.code
        );
        setSnapshot(snap);
      } catch (err) {
        handleWatchdogOrError(err);
      }
    },
    [handleWatchdogOrError]
  );

  // Re-init whenever level, active slot index, mode, or Mode 1 policy changes
  useEffect(() => {
    setSpeed(0);
    void initSimulation(level, currentSlot);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, activeSlotIdx, currentSlot.mode, currentSlot.policy]);

  // Deterministic playback loop for 1x, 10x, 100x
  useEffect(() => {
    if (speed === 0) return;

    const intervalMs = speed === 1 ? 250 : speed === 10 ? 100 : 80;
    const stepsPerTick = speed === 1 ? 1 : speed === 10 ? 1 : 8;
    // Note: at 1x we advance 1 simulated second every 1000ms? Let's make 1x crisp at 1s per 450ms (feels lively & readable!)
    const actualInterval = speed === 1 ? 450 : intervalMs;

    const timer = window.setInterval(async () => {
      if (inFlightStepRef.current || !hostRef.current) return;
      inFlightStepRef.current = true;
      try {
        if (codeDirtyRef.current && currentSlot.mode === 'engineer') {
          await initSimulation(level, currentSlot);
        }
        const snap = await hostRef.current.step(stepsPerTick, false, 2000);
        setSnapshot(snap);
        if (snap.metrics.completed || snap.telemetry.error) {
          setSpeed(0);
        }
      } catch (err) {
        handleWatchdogOrError(err);
      } finally {
        inFlightStepRef.current = false;
      }
    }, actualInterval);

    return () => window.clearInterval(timer);
  }, [speed, level, currentSlot, initSimulation, handleWatchdogOrError]);

  const updateCurrentSlot = (patch: Partial<SolutionSlot>) => {
    setSlots((prev) => {
      const nextSlot = { ...prev[activeSlotIdx], ...patch };
      const next = [...prev];
      next[activeSlotIdx] = nextSlot;
      saveLevelSlot(level.id, nextSlot, next);
      return next;
    });
  };

  const handleSelectLevel = (nextLevel: LevelSpec) => {
    setSpeed(0);
    setLevel(nextLevel);
    setSlots(getLevelSlots(nextLevel));
    setActiveSlotIdx(0);
    setVerifySummary(null);
    showToast(`CONTRACT ${nextLevel.id}: ${nextLevel.title.toUpperCase()} LOADED`);
  };

  const handlePolicyChange = (nextPolicy: PolicyConfig) => {
    updateCurrentSlot({ policy: nextPolicy });
  };

  const handleCodeChange = (nextCode: string) => {
    codeDirtyRef.current = true;
    updateCurrentSlot({ code: nextCode });
  };

  const handleModeChange = (nextMode: PlayMode) => {
    setSpeed(0);
    updateCurrentSlot({ mode: nextMode });
  };

  const handleForkToEngineer = (generatedCode: string) => {
    setSpeed(0);
    codeDirtyRef.current = false;
    const updated: SolutionSlot = {
      ...currentSlot,
      mode: 'engineer',
      code: generatedCode,
    };
    setSlots((prev) => {
      const next = [...prev];
      next[activeSlotIdx] = updated;
      saveLevelSlot(level.id, updated, next);
      return next;
    });
    setRightTab('controller');
    void initSimulation(level, updated);
    showToast('FORKED DISPATCH CONSOLE LOGIC INTO MODE 2 IDE');
  };

  const handleReset = async () => {
    setSpeed(0);
    await initSimulation(level, currentSlot);
  };

  const handleStep = async () => {
    if (!hostRef.current || inFlightStepRef.current) return;
    inFlightStepRef.current = true;
    try {
      if (codeDirtyRef.current && currentSlot.mode === 'engineer') {
        await initSimulation(level, currentSlot);
      }
      const snap = await hostRef.current.step(1, false, 2000);
      setSnapshot(snap);
    } catch (err) {
      handleWatchdogOrError(err);
    } finally {
      inFlightStepRef.current = false;
    }
  };

  const handleSkipToViolation = async () => {
    if (!hostRef.current) return;
    setSpeed(0);
    setBusy(true);
    try {
      if (codeDirtyRef.current && currentSlot.mode === 'engineer') {
        await initSimulation(level, currentSlot);
      }
      const snap = await hostRef.current.step(level.durationSec + 20, true, 4000);
      setSnapshot(snap);
      if (snap.metrics.slaViolated) {
        showToast(`STOPPED AT SLA BREACH: T+${snap.metrics.slaViolationSec}s`);
      } else {
        showToast('NOMINAL PASS COMPLETE — ZERO SLA VIOLATIONS!');
      }
    } catch (err) {
      handleWatchdogOrError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAll = async () => {
    if (!hostRef.current) return;
    setSpeed(0);
    setVerifyOpen(true);
    setVerifyRunning(true);
    setVerifySummary(null);

    const summary = await hostRef.current.verifyAll(
      level,
      currentSlot.mode,
      currentSlot.policy,
      currentSlot.code
    );
    setVerifySummary(summary);
    setVerifyRunning(false);

    if (summary.allPassed) {
      updateCurrentSlot({
        verified: true,
        bestMetrics: {
          avgWaitSec: summary.avgWaitSec,
          maxWaitSec: summary.peakMaxWaitSec,
          energyKwh: summary.avgEnergyKwh,
        },
      });
      setCompletedMap(getCompletedLevelIds());
    }
  };

  const handleCopyShareLink = async (customLvl?: LevelSpec) => {
    const targetLevel = customLvl ?? level;
    const url = buildShareUrl({
      v: 1,
      levelId: targetLevel.id,
      mode: currentSlot.mode,
      policy: currentSlot.mode === 'layman' ? currentSlot.policy : undefined,
      code: currentSlot.mode === 'engineer' ? currentSlot.code : undefined,
      customLevel: targetLevel.id === 'custom' ? targetLevel : undefined,
    });
    try {
      await navigator.clipboard.writeText(url);
      showToast('SHAREABLE URL COPIED TO CLIPBOARD!');
    } catch {
      window.prompt('Copy this shareable SHAFT-90 URL:', url);
    }
  };

  return (
    <div className="app-shell">
      {crtEnabled && <div className="crt-overlay no-print" />}

      {/* Top Workstation & Transport Bar */}
      <TopBar
        level={level}
        snapshot={snapshot}
        speed={speed}
        busy={busy}
        crtEnabled={crtEnabled}
        onReset={handleReset}
        onStep={handleStep}
        onSetSpeed={(s) => {
          if (s !== 0 && snapshot?.metrics.completed) {
            void initSimulation(level, currentSlot).then(() => setSpeed(s));
          } else {
            setSpeed(s);
          }
        }}
        onSkipToViolation={handleSkipToViolation}
        onVerifyAll={handleVerifyAll}
        onOpenContracts={() => setContractsOpen(true)}
        onOpenBuilder={() => setBuilderOpen(true)}
        onCopyShareLink={() => handleCopyShareLink()}
        onOpenSolitaire={() => setSolitaireOpen(true)}
        onToggleCrt={() => setCrtEnabled((v) => !v)}
      />

      {/* Main 16:9 Split Viewport: Left 40% Live Shaft Cross-Section | Right 60% Control & Analysis */}
      <main className="main-workspace">
        {/* Left Panel (40%) */}
        <ShaftCanvas
          level={level}
          snapshot={snapshot}
          mode={currentSlot.mode}
          policy={currentSlot.policy}
          speed={speed}
          notes={currentSlot.notes}
          onChangeNotes={(val) => updateCurrentSlot({ notes: val })}
        />

        {/* Right Panel (60%) */}
        <section className="panel" style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
          {/* Solution Slot Tabs + Play Mode Switch */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '5px 8px',
              background: '#11171f',
              borderBottom: '1px solid var(--border-mid)',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            {/* 4 Solution Slots */}
            <div style={{ display: 'flex', gap: 4 }}>
              {slots.map((sl, idx) => {
                const active = idx === activeSlotIdx;
                return (
                  <button
                    key={idx}
                    className={`btn ${active ? 'btn-active' : ''}`}
                    style={{ padding: '3px 8px', fontSize: 10 }}
                    onClick={() => setActiveSlotIdx(idx)}
                  >
                    {sl.verified && <Check size={10} color="var(--green)" />}
                    SLOT {idx + 1}
                    <span style={{ color: 'var(--text-dim)', fontSize: 9 }}>
                      [{sl.mode === 'layman' ? 'M1' : 'M2'}]
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Dual-Mode Toggle: Mode 1 (Layman Console) vs Mode 2 (Engineer IDE) */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <span style={{ fontSize: 9, color: 'var(--text-muted)', marginRight: 2 }}>MODE:</span>
              <button
                className={`btn ${currentSlot.mode === 'layman' ? 'btn-amber' : ''}`}
                style={{ padding: '3px 9px', fontSize: 10 }}
                onClick={() => handleModeChange('layman')}
              >
                <Sliders size={11} /> 1: DISPATCH CONSOLE
              </button>
              <button
                className={`btn ${currentSlot.mode === 'engineer' ? 'btn-amber' : ''}`}
                style={{ padding: '3px 9px', fontSize: 10 }}
                onClick={() => handleModeChange('engineer')}
              >
                <Terminal size={11} /> 2: ENGINEER IDE
              </button>
            </div>
          </div>

          {/* 4 Workspace Tabs */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: '#171f29',
              borderBottom: '1px solid var(--border-mid)',
              padding: '0 8px',
              gap: 2,
            }}
          >
            {(
              [
                { id: 'controller', label: currentSlot.mode === 'layman' ? '1. DISPATCH CONSOLE' : '1. CONTROLLER IDE', icon: currentSlot.mode === 'layman' ? Sliders : Terminal },
                { id: 'spacetime', label: '2. SPACE-TIME DIAGRAM', icon: Activity },
                { id: 'heatmap', label: '3. WAIT-TIME HEATMAP', icon: BarChart3 },
                { id: 'manual', label: '4. TECHNICAL MANUAL', icon: BookOpen },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = rightTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setRightTab(tab.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '7px 12px',
                    background: active ? 'var(--bg-panel)' : 'transparent',
                    border: 0,
                    borderBottom: `2px solid ${active ? 'var(--amber)' : 'transparent'}`,
                    color: active ? 'var(--amber)' : 'var(--text-dim)',
                    fontFamily: 'var(--font-display)',
                    fontSize: 11,
                    letterSpacing: '0.07em',
                    cursor: 'pointer',
                  }}
                >
                  <Icon size={12} /> {tab.label}
                </button>
              );
            })}
          </div>

          {/* Active Tab Content */}
          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
            {rightTab === 'controller' &&
              (currentSlot.mode === 'layman' ? (
                <Mode1Console
                  level={level}
                  policy={currentSlot.policy}
                  onChangePolicy={handlePolicyChange}
                  onForkToEngineer={handleForkToEngineer}
                  elapsedSec={snapshot?.metrics.elapsedSec ?? 0}
                />
              ) : (
                <Mode2Editor
                  level={level}
                  code={currentSlot.code}
                  policy={currentSlot.policy}
                  telemetry={snapshot?.telemetry}
                  onChangeCode={handleCodeChange}
                  onApplyAndRestart={handleReset}
                />
              ))}

            {rightTab === 'spacetime' && <SpaceTimeChart level={level} snapshot={snapshot} />}
            {rightTab === 'heatmap' && <HeatmapView level={level} snapshot={snapshot} />}
            {rightTab === 'manual' && <ManualView />}
          </div>
        </section>
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 16,
            right: 16,
            zIndex: 2000,
            padding: '8px 14px',
            background: '#1c170b',
            border: '1px solid var(--amber)',
            color: 'var(--amber)',
            fontFamily: 'var(--font-display)',
            fontSize: 12,
            letterSpacing: '0.06em',
            boxShadow: '0 8px 24px rgba(0,0,0,0.65)',
          }}
        >
          &gt; {toast}
        </div>
      )}

      {/* Modals */}
      {contractsOpen && (
        <ContractsModal
          currentLevelId={level.id}
          completedMap={completedMap}
          onSelectLevel={handleSelectLevel}
          onClose={() => setContractsOpen(false)}
        />
      )}

      {verifyOpen && (
        <VerifyModal
          level={level}
          summary={verifySummary}
          running={verifyRunning}
          onClose={() => setVerifyOpen(false)}
          onCopyShare={() => handleCopyShareLink()}
          onNextLevel={handleSelectLevel}
        />
      )}

      {builderOpen && (
        <LevelBuilderModal
          onLoadCustomLevel={(customLvl) => {
            handleSelectLevel(customLvl);
            setBuilderOpen(false);
          }}
          onShareCustomLevel={(customLvl) => handleCopyShareLink(customLvl)}
          onClose={() => setBuilderOpen(false)}
        />
      )}

      {solitaireOpen && <SolitaireModal onClose={() => setSolitaireOpen(false)} />}
    </div>
  );
};

export default App;
