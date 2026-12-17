import { ElevatorSimulator } from '../engine/simulator';
import {
  LevelSpec,
  PassVerificationResult,
  PlayMode,
  PolicyConfig,
  SimSnapshot,
  VerificationSummary,
} from '../types/game';

export type WorkerRequest =
  | {
      type: 'INIT';
      reqId: number;
      level: LevelSpec;
      seed: number;
      passIndex: number;
      mode: PlayMode;
      policy: PolicyConfig;
      code: string;
    }
  | {
      type: 'STEP';
      reqId: number;
      seconds: number;
      stopOnViolation?: boolean;
    }
  | {
      type: 'VERIFY_ALL';
      reqId: number;
      level: LevelSpec;
      mode: PlayMode;
      policy: PolicyConfig;
      code: string;
    };

export type WorkerResponse =
  | { type: 'SNAPSHOT'; reqId: number; snapshot: SimSnapshot }
  | { type: 'VERIFY_RESULT'; reqId: number; summary: VerificationSummary };

let sim: ElevatorSimulator | null = null;

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'INIT') {
    const modeSource =
      msg.mode === 'layman'
        ? ({ mode: 'layman', policy: msg.policy } as const)
        : ({ mode: 'engineer', code: msg.code } as const);

    sim = new ElevatorSimulator(msg.level, msg.seed, msg.passIndex, modeSource);
    const resp: WorkerResponse = {
      type: 'SNAPSHOT',
      reqId: msg.reqId,
      snapshot: sim.getSnapshot(),
    };
    self.postMessage(resp);
    return;
  }

  if (msg.type === 'STEP') {
    if (!sim) return;
    const count = Math.max(1, Math.min(2000, msg.seconds));
    for (let i = 0; i < count; i++) {
      if (sim.isCompleted()) break;
      sim.stepSecond();
      if (msg.stopOnViolation && sim.getMetrics().slaViolated) break;
    }
    const resp: WorkerResponse = {
      type: 'SNAPSHOT',
      reqId: msg.reqId,
      snapshot: sim.getSnapshot(),
    };
    self.postMessage(resp);
    return;
  }

  if (msg.type === 'VERIFY_ALL') {
    const modeSource =
      msg.mode === 'layman'
        ? ({ mode: 'layman', policy: msg.policy } as const)
        : ({ mode: 'engineer', code: msg.code } as const);

    const seeds = [msg.level.nominalSeed, ...msg.level.stressSeeds];
    const labels = [
      'PASS 1 // NOMINAL SCHEDULE',
      'PASS 2 // STRESS SEED A',
      'PASS 3 // STRESS SEED B',
      'PASS 4 // STRESS SEED C',
    ];

    const passes: PassVerificationResult[] = [];
    let compileOrRuntimeErr: string | undefined;

    for (let i = 0; i < seeds.length; i++) {
      const verifierSim = new ElevatorSimulator(msg.level, seeds[i], i, modeSource);
      let safetySteps = msg.level.durationSec + 60;
      while (!verifierSim.isCompleted() && safetySteps-- > 0) {
        verifierSim.stepSecond();
      }
      const snap = verifierSim.getSnapshot();
      const metrics = snap.metrics;

      let passed = !metrics.slaViolated && !snap.telemetry.error;
      let failureReason = snap.telemetry.error ?? metrics.slaViolationReason;

      if (passed && metrics.avgWaitSec > msg.level.sla.maxAvgWaitSec) {
        passed = false;
        failureReason = `AVG WAIT ${metrics.avgWaitSec.toFixed(1)}s > ${msg.level.sla.maxAvgWaitSec}s`;
      }
      if (snap.telemetry.error && !compileOrRuntimeErr) {
        compileOrRuntimeErr = snap.telemetry.error;
      }

      passes.push({
        passIndex: i,
        label: labels[i],
        seed: seeds[i],
        passed,
        failureReason,
        metrics,
      });
    }

    const allPassed = passes.every((p) => p.passed);
    const avgWaitSec = Number(
      (passes.reduce((s, p) => s + p.metrics.avgWaitSec, 0) / passes.length).toFixed(1)
    );
    const peakMaxWaitSec = Number(
      Math.max(...passes.map((p) => p.metrics.maxWaitSec)).toFixed(1)
    );
    const avgEnergyKwh = Number(
      (passes.reduce((s, p) => s + p.metrics.totalEnergyKwh, 0) / passes.length).toFixed(3)
    );

    const summary: VerificationSummary = {
      levelId: msg.level.id,
      mode: msg.mode,
      allPassed,
      passes,
      avgWaitSec,
      peakMaxWaitSec,
      avgEnergyKwh,
      error: compileOrRuntimeErr,
    };

    const resp: WorkerResponse = {
      type: 'VERIFY_RESULT',
      reqId: msg.reqId,
      summary,
    };
    self.postMessage(resp);
  }
};
