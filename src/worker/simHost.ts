import {
  LevelSpec,
  PlayMode,
  PolicyConfig,
  SimSnapshot,
  VerificationSummary,
} from '../types/game';
import type { WorkerRequest, WorkerResponse } from './simWorker';

/**
 * Main-thread host for the Web Worker simulation sandbox.
 * Enforces a hard watchdog timeout so infinite loops (`while(true){}`) in Mode 2
 * cleanly terminate the worker and surface a "CONTROLLER WATCHDOG FAULT" without freezing UI.
 */
export class SimHost {
  private worker: Worker | null = null;
  private reqId = 0;
  private pending = new Map<
    number,
    {
      resolve: (val: unknown) => void;
      reject: (err: Error) => void;
      timer: number;
    }
  >();

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./simWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => {
        const msg = ev.data;
        const entry = this.pending.get(msg.reqId);
        if (!entry) return;
        window.clearTimeout(entry.timer);
        this.pending.delete(msg.reqId);
        if (msg.type === 'SNAPSHOT') entry.resolve(msg.snapshot);
        else if (msg.type === 'VERIFY_RESULT') entry.resolve(msg.summary);
      };
      this.worker.onerror = (ev) => {
        this.abortAll(new Error(`WORKER CRASH: ${ev.message}`));
        this.disposeWorker();
      };
    }
    return this.worker;
  }

  private disposeWorker() {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }

  private abortAll(err: Error) {
    for (const [id, entry] of this.pending.entries()) {
      window.clearTimeout(entry.timer);
      entry.reject(err);
      this.pending.delete(id);
    }
  }

  private send<T>(req: WorkerRequest, timeoutMs: number): Promise<T> {
    const worker = this.ensureWorker();
    return new Promise<T>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        this.pending.delete(req.reqId);
        this.disposeWorker();
        reject(new Error('CONTROLLER WATCHDOG FAULT'));
      }, timeoutMs);

      this.pending.set(req.reqId, {
        resolve: resolve as (v: unknown) => void,
        reject,
        timer,
      });
      worker.postMessage(req);
    });
  }

  async init(
    level: LevelSpec,
    seed: number,
    passIndex: number,
    mode: PlayMode,
    policy: PolicyConfig,
    code: string
  ): Promise<SimSnapshot> {
    const reqId = ++this.reqId;
    return this.send<SimSnapshot>(
      { type: 'INIT', reqId, level, seed, passIndex, mode, policy, code },
      1800
    );
  }

  async step(
    seconds: number,
    stopOnViolation = false,
    timeoutMs = 2500
  ): Promise<SimSnapshot> {
    const reqId = ++this.reqId;
    return this.send<SimSnapshot>(
      { type: 'STEP', reqId, seconds, stopOnViolation },
      timeoutMs
    );
  }

  async verifyAll(
    level: LevelSpec,
    mode: PlayMode,
    policy: PolicyConfig,
    code: string
  ): Promise<VerificationSummary> {
    const reqId = ++this.reqId;
    try {
      return await this.send<VerificationSummary>(
        { type: 'VERIFY_ALL', reqId, level, mode, policy, code },
        9000
      );
    } catch (err) {
      const isWatchdog = err instanceof Error && err.message.includes('WATCHDOG');
      return {
        levelId: level.id,
        mode,
        allPassed: false,
        passes: [],
        avgWaitSec: 0,
        peakMaxWaitSec: 0,
        avgEnergyKwh: 0,
        watchdogFault: isWatchdog,
        error: isWatchdog
          ? 'CONTROLLER WATCHDOG FAULT: Execution exceeded CPU budget (possible infinite loop).'
          : err instanceof Error
            ? err.message
            : String(err),
      };
    }
  }

  destroy() {
    this.abortAll(new Error('HOST_DISPOSED'));
    this.disposeWorker();
  }
}
