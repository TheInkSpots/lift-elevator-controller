import {
  CarDirection,
  CarSnapshot,
  ControllerTelemetry,
  DoorState,
  FloorWaitStats,
  HallCallState,
  LevelSpec,
  PassengerSnapshot,
  PolicyConfig,
  ShaftSpec,
  SimEventLog,
  SimMetrics,
  SimSnapshot,
  SpaceTimeSample,
} from '../types/game';
import { compilePolicyToCode } from './policyCompiler';
import { generatePassengerSchedule, ScheduledPassenger } from './traffic';

const SUBSTEP_DT = 0.25; // 4 physics substeps per simulated second
const GRAVITY = 9.81;

interface InternalPassenger {
  id: number;
  originFloor: number;
  targetFloor: number;
  finalTargetFloor: number;
  spawnSec: number;
  legSpawnSec: number;
  abandonSec: number;
  weightKg: number;
  direction: 'UP' | 'DOWN';
  isVip: boolean;
  assignedCarId?: number;
}

interface InternalCar {
  spec: ShaftSpec;
  servedSet: Set<number>;
  positionM: number;
  velocityMps: number;
  accelMps2: number;
  direction: CarDirection;
  doorState: DoorState;
  doorTimer: number;
  doorProgress: number;
  doorSensorRetriggers: number;
  passengers: InternalPassenger[];
  stopQueue: number[];
  fullCarBypass: boolean;
  powerKw: number;
  energyKwh: number;
  status: 'NORMAL' | 'CODE_BLUE' | 'MAINTENANCE' | 'POWER_THROTTLED';
  statusNote?: string;
  idleNotified: boolean;
  repositioningTarget: number | null;
  departingFloor: number | null;
}

interface GhostCall {
  floor: number;
  direction: 'UP' | 'DOWN';
  createdSec: number;
  expireSec: number;
}

export interface CompiledController {
  onHallCall?: (call: unknown, building: unknown) => void;
  onCarIdle?: (car: unknown, building: unknown) => void;
  onFloorArrival?: (car: unknown, floor: number, building: unknown) => void;
  onTick?: (building: unknown) => void;
}

/**
 * Compiles user or generated ES-module-like JS code into executable hook functions.
 * Transforms `export function foo(...)` into callable exports inside a sandboxed Function scope.
 */
export function compileUserController(source: string): {
  controller: CompiledController | null;
  error: string | null;
  errorLine: number | null;
} {
  try {
    // Strip `export ` keywords so users can write clean `export function onHallCall(...)` syntax
    const transformed = source
      .replace(/^\s*export\s+default\s+/gm, 'const __default = ')
      .replace(/^\s*export\s+(?=(async\s+)?(function|const|let|var|class)\b)/gm, '');

    const wrapped = `
      "use strict";
      ${transformed}
      return {
        onHallCall: typeof onHallCall === 'function' ? onHallCall : undefined,
        onCarIdle: typeof onCarIdle === 'function' ? onCarIdle : undefined,
        onFloorArrival: typeof onFloorArrival === 'function' ? onFloorArrival : undefined,
        onTick: typeof onTick === 'function' ? onTick : undefined,
      };
    `;

    // Restrict access to globals like fetch/XMLHttpRequest/postMessage inside the worker
    const factory = new Function(
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'importScripts',
      'postMessage',
      'self',
      'globalThis',
      'window',
      wrapped
    );
    const controller = factory(
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    ) as CompiledController;

    if (!controller.onHallCall && !controller.onCarIdle && !controller.onTick) {
      return {
        controller: null,
        error: 'Controller must export at least one hook: onHallCall, onCarIdle, or onTick.',
        errorLine: 1,
      };
    }

    return { controller, error: null, errorLine: null };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    let line: number | null = null;
    if (err instanceof Error && err.stack) {
      const m = err.stack.match(/<anonymous>:(\d+):/);
      if (m) line = Math.max(1, parseInt(m[1], 10) - 3);
    }
    return { controller: null, error: msg, errorLine: line };
  }
}

export class ElevatorSimulator {
  readonly level: LevelSpec;
  readonly seed: number;
  readonly passIndex: number;

  private controller: CompiledController | null = null;
  private userState: Record<string, unknown> = {};
  private schedule: ScheduledPassenger[];
  private scheduleCursor = 0;

  private elapsedSec = 0;
  private cars: InternalCar[] = [];
  private waitingByFloor: Map<number, InternalPassenger[]> = new Map();
  private ghostCalls: GhostCall[] = [];

  private deliveredPax = 0;
  private abandonedPax = 0;
  private totalWaitSum = 0;
  private maxWaitSec = 0;
  private vipMaxWaitSec = 0;
  private slaViolated = false;
  private slaViolationReason: string | null = null;
  private slaViolationSec: number | null = null;

  private floorDelivered: Map<number, number> = new Map();
  private floorWaitSum: Map<number, number> = new Map();
  private floorMaxWait: Map<number, number> = new Map();

  private spaceTimeHistory: SpaceTimeSample[] = [];
  private logs: SimEventLog[] = [];
  private announcedEvents: Set<string> = new Set();

  private telemetry: ControllerTelemetry = {
    lastHook: 'INIT',
    lastExecUs: 0,
    totalCalls: 0,
    error: null,
    errorLine: null,
    watchdogFault: false,
  };

  constructor(
    level: LevelSpec,
    seed: number,
    passIndex: number,
    modeSource: { mode: 'layman'; policy: PolicyConfig } | { mode: 'engineer'; code: string }
  ) {
    this.level = level;
    this.seed = seed;
    this.passIndex = passIndex;
    this.schedule = generatePassengerSchedule(level, seed, passIndex);

    for (let f = 1; f <= level.floors; f++) {
      this.waitingByFloor.set(f, []);
      this.floorDelivered.set(f, 0);
      this.floorWaitSum.set(f, 0);
      this.floorMaxWait.set(f, 0);
    }

    this.cars = level.shafts.map((spec) => ({
      spec,
      servedSet: new Set(spec.servedFloors),
      positionM: (spec.startFloor - 1) * level.floorHeightM,
      velocityMps: 0,
      accelMps2: 0,
      direction: 'IDLE',
      doorState: 'CLOSED',
      doorTimer: 0,
      doorProgress: 0,
      doorSensorRetriggers: 0,
      passengers: [],
      stopQueue: [],
      fullCarBypass: true,
      powerKw: 0.35,
      energyKwh: 0,
      status: 'NORMAL',
      idleNotified: false,
      repositioningTarget: null,
      departingFloor: null,
    }));

    const source =
      modeSource.mode === 'layman'
        ? compilePolicyToCode(modeSource.policy, level)
        : modeSource.code;

    const compiled = compileUserController(source);
    if (compiled.error) {
      this.telemetry.error = compiled.error;
      this.telemetry.errorLine = compiled.errorLine;
      this.pushLog('ERROR', `COMPILE FAULT: ${compiled.error}`);
    } else {
      this.controller = compiled.controller;
      this.pushLog('INFO', `CONTROLLER ONLINE // SEED #${seed} (PASS ${passIndex + 1}/4)`);
    }

    this.recordSpaceTimeSample();
  }

  private pushLog(
    severity: SimEventLog['severity'],
    message: string,
    carId?: number,
    floor?: number
  ) {
    this.logs.push({ t: Math.floor(this.elapsedSec), severity, message, carId, floor });
    if (this.logs.length > 200) {
      this.logs.shift();
    }
  }

  isCompleted(): boolean {
    if (this.telemetry.error) return true;
    const allSpawned = this.scheduleCursor >= this.schedule.length;
    const waitingCount = this.getWaitingCount();
    const inTransit = this.cars.reduce((s, c) => s + c.passengers.length, 0);
    if (this.elapsedSec >= this.level.durationSec) {
      return true;
    }
    return allSpawned && waitingCount === 0 && inTransit === 0 && this.elapsedSec >= this.level.durationSec - 45;
  }

  private getWaitingCount(): number {
    let total = 0;
    for (const q of this.waitingByFloor.values()) total += q.length;
    return total;
  }

  private getFloorFromPos(posM: number): number {
    return Math.max(1, Math.min(this.level.floors, Math.round(posM / this.level.floorHeightM) + 1));
  }

  private getFloorFloat(posM: number): number {
    return posM / this.level.floorHeightM + 1;
  }

  private getActiveEvents() {
    const evs = this.level.specialEvents ?? [];
    return evs.filter(
      (e) => this.elapsedSec >= e.startSec && this.elapsedSec < e.startSec + e.durationSec
    );
  }

  private buildCarHandle(car: InternalCar) {
    const loadKg = car.passengers.reduce((s, p) => s + p.weightKg, 0);
    const currentFloor = this.getFloorFromPos(car.positionM);
    const floorFloat = this.getFloorFloat(car.positionM);
    const minPaxWeight = this.level.cargoMode ? 350 : 75;

    return {
      id: car.spec.id,
      name: car.spec.name,
      currentFloor,
      floorFloat: Number(floorFloat.toFixed(2)),
      velocityMps: Number(car.velocityMps.toFixed(2)),
      direction: car.direction,
      doorState: car.doorState,
      loadKg,
      maxLoadKg: car.spec.maxLoadKg,
      loadRatio: Number((loadKg / car.spec.maxLoadKg).toFixed(3)),
      get passengerCount() {
        return car.passengers.length;
      },
      get passengerTargets() {
        return car.passengers.map((p) => p.targetFloor);
      },
      get stopQueue() {
        return [...car.stopQueue];
      },
      servedFloors: [...car.spec.servedFloors],
      get status() {
        return car.status;
      },
      isExpress: Boolean(car.spec.isExpress),
      get isIdle() {
        return (
          car.stopQueue.length === 0 &&
          car.doorState === 'CLOSED' &&
          Math.abs(car.velocityMps) < 0.01
        );
      },
      get isFull() {
        const curLoad = car.passengers.reduce((s, p) => s + p.weightKg, 0);
        return curLoad + minPaxWeight > car.spec.maxLoadKg;
      },
      energyKwh: Number(car.energyKwh.toFixed(4)),
      canServe: (floor: number) => car.servedSet.has(floor),
      queueStop: (floor: number, priority = false) => {
        if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return;
        const f = Math.round(floor);
        if (!car.servedSet.has(f)) return;
        const curF = this.getFloorFromPos(car.positionM);
        // Do not re-queue the floor we are currently servicing or just closed doors to depart from
        if (f === curF && (car.doorState !== 'CLOSED' || car.departingFloor === f)) return;
        car.repositioningTarget = null;
        if (priority) {
          car.stopQueue = [f, ...car.stopQueue.filter((x) => x !== f)];
        } else if (!car.stopQueue.includes(f)) {
          car.stopQueue.push(f);
        }
      },
      setQueue: (floors: number[]) => {
        if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return;
        if (!Array.isArray(floors)) return;
        const next: number[] = [];
        const passengerStops = new Set(car.passengers.map((p) => p.targetFloor));
        for (const raw of floors) {
          const f = Math.round(raw);
          if (car.servedSet.has(f) && !next.includes(f)) next.push(f);
        }
        // Always guarantee boarded passengers' destination buttons remain in queue!
        for (const pf of passengerStops) {
          if (car.servedSet.has(pf) && !next.includes(pf)) next.push(pf);
        }
        car.stopQueue = next;
      },
      moveTo: (floor: number) => {
        if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return;
        const f = Math.round(floor);
        if (!car.servedSet.has(f)) return;
        if (car.stopQueue.length === 0 && currentFloor !== f) {
          car.stopQueue.push(f);
          car.repositioningTarget = f;
        }
      },
      setBypass: (enabled: boolean) => {
        car.fullCarBypass = Boolean(enabled);
      },
      assignCall: (floor: number, targetFloor?: number) => {
        const q = this.waitingByFloor.get(Math.round(floor));
        if (!q) return;
        for (const p of q) {
          if (p.assignedCarId === undefined && (targetFloor === undefined || p.targetFloor === targetFloor)) {
            if (car.servedSet.has(p.originFloor) && car.servedSet.has(p.targetFloor)) {
              p.assignedCarId = car.spec.id;
              break;
            }
          }
        }
      },
    };
  }

  private buildBuildingHandle() {
    const activeCalls: {
      floor: number;
      direction: 'UP' | 'DOWN';
      waitSec: number;
      waitingCount: number;
      targetFloor?: number;
      isVip: boolean;
      isGhost?: boolean;
      canServeCarIds: number[];
    }[] = [];

    for (let f = 1; f <= this.level.floors; f++) {
      const q = this.waitingByFloor.get(f)!;
      if (q.length > 0) {
        for (const dir of ['UP', 'DOWN'] as const) {
          const matching = q.filter((p) => p.direction === dir);
          if (matching.length > 0) {
            const oldest = matching[0];
            const waitSec = Math.max(0, this.elapsedSec - oldest.legSpawnSec);
            const targetFloor = this.level.dcsEnabled ? oldest.targetFloor : undefined;
            activeCalls.push({
              floor: f,
              direction: dir,
              waitSec: Number(waitSec.toFixed(1)),
              waitingCount: matching.length,
              targetFloor,
              isVip: matching.some((p) => p.isVip),
              canServeCarIds: this.cars
                .filter(
                  (c) =>
                    c.status !== 'CODE_BLUE' &&
                    c.status !== 'MAINTENANCE' &&
                    c.servedSet.has(f) &&
                    (dir === 'UP'
                      ? c.spec.servedFloors[c.spec.servedFloors.length - 1] > f
                      : c.spec.servedFloors[0] < f) &&
                    (!targetFloor || c.servedSet.has(targetFloor))
                )
                .map((c) => c.spec.id),
            });
          }
        }
      }
    }

    // Include active adversarial ghost calls (indistinguishable from real hall calls unless analyzed!)
    for (const g of this.ghostCalls) {
      const alreadyReal = activeCalls.some((c) => c.floor === g.floor && c.direction === g.direction);
      if (!alreadyReal) {
        activeCalls.push({
          floor: g.floor,
          direction: g.direction,
          waitSec: Number(Math.max(0, this.elapsedSec - g.createdSec).toFixed(1)),
          waitingCount: 1,
          isVip: false,
          canServeCarIds: this.cars
            .filter((c) => c.status !== 'CODE_BLUE' && c.status !== 'MAINTENANCE' && c.servedSet.has(g.floor))
            .map((c) => c.spec.id),
        });
      }
    }

    const acceleratingCars = this.cars.filter(
      (c) => c.status === 'NORMAL' && Math.abs(c.accelMps2) > 0.1 && Math.abs(c.velocityMps) < c.spec.maxSpeedMps - 0.05
    ).length;

    return {
      floors: this.level.floors,
      elapsedSec: Math.floor(this.elapsedSec),
      clockSec: Math.floor(this.level.startClockSec + this.elapsedSec),
      durationSec: this.level.durationSec,
      dcsEnabled: this.level.dcsEnabled,
      powerCapMaxAccelCars: this.level.powerCapMaxAccelCars ?? null,
      acceleratingCars,
      skyLobbyFloor: this.level.skyLobbyFloor ?? null,
      vipFloor: this.level.sla.vipFloor ?? null,
      cars: this.cars.map((c) => this.buildCarHandle(c)),
      calls: activeCalls,
      activeEvents: this.getActiveEvents().map((e) => ({
        type: e.type,
        carId: e.carId,
        floor: e.floor,
        label: e.label,
      })),
      state: this.userState,
    };
  }

  private invokeHook(name: keyof CompiledController, ...args: unknown[]) {
    if (!this.controller || this.telemetry.error) return;
    const fn = this.controller[name];
    if (!fn) return;
    const t0 = performance.now();
    try {
      (fn as (...a: unknown[]) => void)(...args);
      const dtUs = Math.round((performance.now() - t0) * 1000);
      this.telemetry.lastHook = name;
      this.telemetry.lastExecUs = dtUs;
      this.telemetry.totalCalls++;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      let line: number | null = null;
      if (err instanceof Error && err.stack) {
        const m = err.stack.match(/<anonymous>:(\d+):/);
        if (m) line = Math.max(1, parseInt(m[1], 10) - 3);
      }
      this.telemetry.error = `RUNTIME FAULT in ${name}: ${msg}`;
      this.telemetry.errorLine = line;
      this.pushLog('ERROR', this.telemetry.error);
    }
  }

  /**
   * Advances simulation by exactly 1 simulated second (4 physics substeps).
   */
  stepSecond(): void {
    if (this.isCompleted()) return;

    const targetEndSec = Math.floor(this.elapsedSec) + 1;

    // 1. Apply special events (CODE_BLUE / MAINTENANCE / SURGE)
    this.updateSpecialEvents();

    // 2. Spawn scheduled passengers for this second
    while (
      this.scheduleCursor < this.schedule.length &&
      this.schedule[this.scheduleCursor].spawnSec <= targetEndSec
    ) {
      const sp = this.schedule[this.scheduleCursor++];
      this.spawnPassenger(sp);
    }

    // 3. Expire stale ghost calls
    this.ghostCalls = this.ghostCalls.filter((g) => this.elapsedSec < g.expireSec);

    // 4. Advance 4 physics substeps (0.25s each)
    for (let step = 0; step < 4; step++) {
      this.elapsedSec += SUBSTEP_DT;
      this.stepPhysics(SUBSTEP_DT);
    }
    this.elapsedSec = targetEndSec;

    // 5. Check passenger wait times & abandonments
    this.checkWaitAndAbandonments();

    // 6. Invoke per-second controller hooks (onTick + onCarIdle)
    const building = this.buildBuildingHandle();
    this.invokeHook('onTick', building);

    for (const car of this.cars) {
      const isIdle =
        car.status === 'NORMAL' &&
        car.stopQueue.length === 0 &&
        car.doorState === 'CLOSED' &&
        Math.abs(car.velocityMps) < 0.01;
      if (isIdle && !car.idleNotified) {
        car.idleNotified = true;
        const freshBuilding = this.buildBuildingHandle();
        const carHandle = freshBuilding.cars[car.spec.id];
        this.invokeHook('onCarIdle', carHandle, freshBuilding);
      } else if (!isIdle) {
        car.idleNotified = false;
      }
    }

    // 7. Record space-time trajectory sample every 2s (or every 1s for short runs)
    if (this.elapsedSec % 2 === 0 || this.elapsedSec <= 5) {
      this.recordSpaceTimeSample();
    }

    // 8. Check live SLA status
    this.evaluateSLA();
  }

  private updateSpecialEvents() {
    const active = this.getActiveEvents();
    const codeBlueCarIds = new Map<number, number>();
    const maintCarIds = new Set<number>();

    for (const ev of active) {
      const key = `${ev.type}-${ev.startSec}`;
      if (!this.announcedEvents.has(key)) {
        this.announcedEvents.add(key);
        this.pushLog('EVENT', ev.label, ev.carId, ev.floor);
      }
      if (ev.type === 'CODE_BLUE' && ev.carId !== undefined) {
        codeBlueCarIds.set(ev.carId, ev.floor ?? 1);
      }
      if (ev.type === 'MAINTENANCE' && ev.carId !== undefined) {
        maintCarIds.add(ev.carId);
      }
    }

    for (const car of this.cars) {
      if (codeBlueCarIds.has(car.spec.id)) {
        const emergencyFloor = codeBlueCarIds.get(car.spec.id)!;
        if (car.status !== 'CODE_BLUE') {
          car.status = 'CODE_BLUE';
          car.statusNote = `LOCKED -> F${emergencyFloor}`;
          car.stopQueue = [emergencyFloor];
        }
      } else if (maintCarIds.has(car.spec.id)) {
        if (car.status !== 'MAINTENANCE') {
          car.status = 'MAINTENANCE';
          car.statusNote = 'OFFLINE / INSPECTION';
          // Keep only onboard passenger stops so nobody is trapped, drop hall pickups
          const onboard = Array.from(new Set(car.passengers.map((p) => p.targetFloor)));
          car.stopQueue = onboard;
        }
      } else if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') {
        car.status = 'NORMAL';
        car.statusNote = undefined;
        car.stopQueue = Array.from(new Set(car.passengers.map((p) => p.targetFloor)));
        car.idleNotified = false;
        this.pushLog('INFO', `${car.spec.name} RETURNED TO SERVICE`, car.spec.id);
      }
    }
  }

  private spawnPassenger(sp: ScheduledPassenger) {
    const dir: 'UP' | 'DOWN' = sp.targetFloor > sp.originFloor ? 'UP' : 'DOWN';
    const pax: InternalPassenger = {
      id: sp.id,
      originFloor: sp.originFloor,
      targetFloor: sp.targetFloor,
      finalTargetFloor: sp.finalTargetFloor,
      spawnSec: sp.spawnSec,
      legSpawnSec: this.elapsedSec,
      abandonSec: sp.abandonSec,
      weightKg: sp.weightKg,
      direction: dir,
      isVip: sp.isVip,
    };

    const q = this.waitingByFloor.get(sp.originFloor)!;
    q.push(pax);

    // Infrared door-sensor re-trigger if a compatible car is currently closing doors on this floor
    for (const car of this.cars) {
      if (
        car.status === 'NORMAL' &&
        car.doorState === 'CLOSING' &&
        car.doorSensorRetriggers < 2 &&
        this.getFloorFromPos(car.positionM) === sp.originFloor &&
        car.servedSet.has(sp.targetFloor) &&
        (car.direction === dir || car.direction === 'IDLE' || car.passengers.length === 0)
      ) {
        const loadKg = car.passengers.reduce((s, p) => s + p.weightKg, 0);
        if (loadKg + pax.weightKg <= car.spec.maxLoadKg) {
          car.doorState = 'OPENING';
          car.doorTimer = car.spec.doorOpenSec * (1 - car.doorProgress);
          car.doorSensorRetriggers++;
        }
      }
    }

    // Adversarial ghost call in opposite direction
    if (sp.doublePressGhost && sp.originFloor > 1 && sp.originFloor < this.level.floors) {
      const oppDir: 'UP' | 'DOWN' = dir === 'UP' ? 'DOWN' : 'UP';
      this.ghostCalls.push({
        floor: sp.originFloor,
        direction: oppDir,
        createdSec: this.elapsedSec,
        expireSec: this.elapsedSec + 42,
      });
    }

    // Fire onHallCall hook
    const building = this.buildBuildingHandle();
    const callPayload = {
      floor: sp.originFloor,
      direction: dir,
      timestamp: Math.floor(this.elapsedSec),
      targetFloor: this.level.dcsEnabled ? sp.targetFloor : undefined,
      isVip: sp.isVip,
      waitingCount: q.length,
    };
    this.invokeHook('onHallCall', callPayload, building);

    if (sp.doublePressGhost && sp.originFloor > 1 && sp.originFloor < this.level.floors) {
      const oppDir: 'UP' | 'DOWN' = dir === 'UP' ? 'DOWN' : 'UP';
      this.invokeHook(
        'onHallCall',
        {
          floor: sp.originFloor,
          direction: oppDir,
          timestamp: Math.floor(this.elapsedSec),
          isVip: false,
          waitingCount: 1,
        },
        this.buildBuildingHandle()
      );
    }
  }

  private stepPhysics(dt: number) {
    // Count how many cars are actively accelerating for Brownout Power Cap
    let accelSlotsUsed = 0;
    const powerCap = this.level.powerCapMaxAccelCars ?? 999;

    // Prioritize loaded cars when brownout power cap is active
    const orderedCars = [...this.cars].sort((a, b) => {
      if (a.status === 'CODE_BLUE') return -1;
      if (b.status === 'CODE_BLUE') return 1;
      return b.passengers.length - a.passengers.length;
    });

    for (const car of orderedCars) {
      const loadKg = car.passengers.reduce((s, p) => s + p.weightKg, 0);
      const currentFloor = this.getFloorFromPos(car.positionM);

      // Door State Machine
      if (car.doorState === 'OPENING') {
        car.velocityMps = 0;
        car.accelMps2 = 0;
        car.doorTimer -= dt;
        car.doorProgress = Math.min(1, 1 - Math.max(0, car.doorTimer) / car.spec.doorOpenSec);
        car.powerKw = 0.65;
        car.energyKwh += (car.powerKw * dt) / 3600;
        if (car.doorTimer <= 0) {
          car.doorState = 'OPEN';
          car.doorProgress = 1;
          const paxMoved = this.exchangePassengers(car, currentFloor);
          car.doorTimer =
            car.spec.doorDwellSec + paxMoved * car.spec.boardingSecPerPax;
        }
        continue;
      }

      if (car.doorState === 'OPEN') {
        car.velocityMps = 0;
        car.accelMps2 = 0;
        // Opportunistically board any late arrivals while doors are open
        const extraBoarded = this.boardWaitingPassengers(car, currentFloor);
        if (extraBoarded > 0) {
          car.doorTimer += extraBoarded * car.spec.boardingSecPerPax;
        }
        car.doorTimer -= dt;
        car.powerKw = 0.45;
        car.energyKwh += (car.powerKw * dt) / 3600;
        if (car.doorTimer <= 0) {
          car.doorState = 'CLOSING';
          car.doorTimer = car.spec.doorOpenSec;
        }
        continue;
      }

      if (car.doorState === 'CLOSING') {
        car.velocityMps = 0;
        car.accelMps2 = 0;
        car.doorTimer -= dt;
        car.doorProgress = Math.max(0, car.doorTimer / car.spec.doorOpenSec);
        car.powerKw = 0.65;
        car.energyKwh += (car.powerKw * dt) / 3600;
        if (car.doorTimer <= 0) {
          car.doorState = 'CLOSED';
          car.doorProgress = 0;
          car.doorSensorRetriggers = 0;
          car.departingFloor = car.stopQueue.length > 0 ? currentFloor : null;
        }
        continue;
      }

      // Maintenance car parked with no passengers stays completely idle
      if (car.status === 'MAINTENANCE' && car.stopQueue.length === 0) {
        car.velocityMps = 0;
        car.accelMps2 = 0;
        car.direction = 'IDLE';
        car.powerKw = 0.1;
        car.energyKwh += (car.powerKw * dt) / 3600;
        continue;
      }

      // Check if we have a target floor in stopQueue
      if (car.stopQueue.length === 0) {
        car.departingFloor = null;
        car.velocityMps = 0;
        car.accelMps2 = 0;
        car.direction = 'IDLE';
        car.powerKw = 0.35;
        car.energyKwh += (car.powerKw * dt) / 3600;

        // If waiting passengers exist on our exact current floor and we're idle & normal, open doors!
        if (car.status === 'NORMAL') {
          const q = this.waitingByFloor.get(currentFloor)!;
          const canPickup = q.some(
            (p) =>
              car.servedSet.has(p.targetFloor) &&
              (p.assignedCarId === undefined || p.assignedCarId === car.spec.id)
          );
          if (canPickup) {
            car.doorState = 'OPENING';
            car.doorTimer = car.spec.doorOpenSec;
            car.doorSensorRetriggers = 0;
          }
        }
        continue;
      }

      // Target next stop in queue
      const targetFloor = car.stopQueue[0];
      const targetPosM = (targetFloor - 1) * this.level.floorHeightM;
      const distM = targetPosM - car.positionM;
      const absDist = Math.abs(distM);
      const desiredSign = distM >= 0 ? 1 : -1;

      // Arrived at target floor
      if (absDist < 0.08 && Math.abs(car.velocityMps) < 0.45) {
        car.positionM = targetPosM;
        car.velocityMps = 0;
        car.accelMps2 = 0;
        car.stopQueue.shift();

        // Determine if we actually need to open doors (repositioning idle cars skip door cycle if nobody waiting)
        const hasAlighting = car.passengers.some((p) => p.targetFloor === targetFloor);
        const q = this.waitingByFloor.get(targetFloor)!;
        const hasWaiting = q.some(
          (p) =>
            car.servedSet.has(p.targetFloor) &&
            (p.assignedCarId === undefined || p.assignedCarId === car.spec.id)
        );
        const wasRepositionOnly = car.repositioningTarget === targetFloor && !hasAlighting && !hasWaiting;
        car.repositioningTarget = null;

        // Clear matching ghost calls when arriving
        this.ghostCalls = this.ghostCalls.filter((g) => g.floor !== targetFloor);

        if (car.status === 'CODE_BLUE') {
          // Hold at emergency floor without boarding public
          car.direction = 'IDLE';
        } else if (!wasRepositionOnly) {
          car.doorState = 'OPENING';
          car.doorTimer = car.spec.doorOpenSec;
          car.doorSensorRetriggers = 0;
        }

        if (this.controller?.onFloorArrival) {
          const b = this.buildBuildingHandle();
          this.invokeHook('onFloorArrival', b.cars[car.spec.id], targetFloor, b);
        }
        continue;
      }

      // Kinematics: calculate stopping distance and target acceleration
      const v = car.velocityMps;
      const aMax = car.spec.accelMps2;
      const vMax = car.spec.maxSpeedMps;
      const stoppingDist = (v * v) / (2 * aMax);

      let desiredAccel = 0;
      const movingWrongWay = v !== 0 && Math.sign(v) !== desiredSign;

      if (movingWrongWay || absDist <= stoppingDist + 0.12) {
        // Decelerate smoothly to stop
        const decelSign = v !== 0 ? -Math.sign(v) : desiredSign;
        desiredAccel = decelSign * Math.min(aMax, Math.max(0.4, (v * v) / Math.max(0.1, 2 * absDist)));
      } else if (Math.abs(v) < vMax) {
        // Accelerate toward target
        const wantsAccel = true;
        if (wantsAccel && car.status !== 'CODE_BLUE' && accelSlotsUsed >= powerCap) {
          // Brownout throttle! Hold acceleration
          if (Math.abs(v) < 0.05) {
            car.status = 'POWER_THROTTLED';
            car.statusNote = 'BROWNOUT WAIT';
            car.accelMps2 = 0;
            car.powerKw = 0.35;
            car.energyKwh += (car.powerKw * dt) / 3600;
            continue;
          } else {
            // Already cruising: just coast at current velocity
            desiredAccel = 0;
          }
        } else {
          if (car.status === 'POWER_THROTTLED') {
            car.status = 'NORMAL';
            car.statusNote = undefined;
          }
          accelSlotsUsed++;
          desiredAccel = desiredSign * aMax;
        }
      } else {
        if (car.status === 'POWER_THROTTLED') {
          car.status = 'NORMAL';
          car.statusNote = undefined;
        }
        desiredAccel = 0;
      }

      // Integrate velocity & position
      let nextV = v + desiredAccel * dt;
      if (Math.abs(nextV) > vMax) nextV = Math.sign(nextV) * vMax;

      let nextPos = car.positionM + 0.5 * (v + nextV) * dt;

      // Clamp to target floor if we crossed it during deceleration
      if ((distM > 0 && nextPos > targetPosM) || (distM < 0 && nextPos < targetPosM)) {
        nextPos = targetPosM;
        nextV = 0;
      }

      car.positionM = Math.max(0, Math.min((this.level.floors - 1) * this.level.floorHeightM, nextPos));
      if (
        car.departingFloor !== null &&
        Math.abs(car.positionM - (car.departingFloor - 1) * this.level.floorHeightM) > 0.6
      ) {
        car.departingFloor = null;
      }
      car.velocityMps = nextV;
      car.accelMps2 = desiredAccel;
      car.direction =
        Math.abs(nextV) > 0.01 ? (nextV > 0 ? 'UP' : 'DOWN') : desiredSign > 0 ? 'UP' : 'DOWN';

      // Real-world counterweight + traction motor power model (kW)
      const counterweightKg = car.spec.maxLoadKg * 0.5;
      const netMassKg = loadKg - counterweightKg;
      const deadMassKg = 1100 + loadKg;
      const mechEfficiency = 0.82;

      // Potential power (positive when lifting unbalanced load, regen ~30% when assisted by gravity)
      const rawGravKw = (netMassKg * GRAVITY * nextV) / 1000;
      const gravKw = rawGravKw >= 0 ? rawGravKw / mechEfficiency : rawGravKw * 0.3;

      // Inertial acceleration + friction losses
      const accelKw = (deadMassKg * Math.abs(desiredAccel) * Math.max(0.5, Math.abs(nextV))) / 1000 / mechEfficiency;
      const frictionKw = 0.45 + 0.32 * Math.abs(nextV);

      car.powerKw = Math.max(0.35, gravKw + accelKw + frictionKw);
      car.energyKwh += (car.powerKw * dt) / 3600;

      // Check opportunistic intermediate hall pickup (when not bypassing and car passes a floor with waiting call)
      if (car.status === 'NORMAL' && !car.fullCarBypass && !car.repositioningTarget) {
        const passFloor = this.getFloorFromPos(car.positionM);
        if (
          passFloor !== targetFloor &&
          car.servedSet.has(passFloor) &&
          Math.abs(car.positionM - (passFloor - 1) * this.level.floorHeightM) < 0.25 &&
          !car.stopQueue.includes(passFloor)
        ) {
          const q = this.waitingByFloor.get(passFloor)!;
          const matchingDir = q.some((p) => p.direction === car.direction && car.servedSet.has(p.targetFloor));
          if (matchingDir && loadKg + 75 <= car.spec.maxLoadKg) {
            car.stopQueue.unshift(passFloor);
          }
        }
      }
    }
  }

  private exchangePassengers(car: InternalCar, floor: number): number {
    let moved = 0;

    // 1. Alight passengers whose leg target is this floor
    const remaining: InternalPassenger[] = [];
    for (const p of car.passengers) {
      if (p.targetFloor === floor) {
        moved++;
        if (p.finalTargetFloor !== floor) {
          // Sky-lobby transfer! Re-enter waiting queue on transfer floor for leg 2
          const transferDir: 'UP' | 'DOWN' = p.finalTargetFloor > floor ? 'UP' : 'DOWN';
          const leg2: InternalPassenger = {
            ...p,
            originFloor: floor,
            targetFloor: p.finalTargetFloor,
            legSpawnSec: this.elapsedSec,
            direction: transferDir,
            assignedCarId: undefined,
          };
          this.waitingByFloor.get(floor)!.push(leg2);
          // Notify controller of transfer hall call
          this.invokeHook(
            'onHallCall',
            {
              floor,
              direction: transferDir,
              timestamp: Math.floor(this.elapsedSec),
              targetFloor: this.level.dcsEnabled ? leg2.targetFloor : undefined,
              isVip: leg2.isVip,
              waitingCount: this.waitingByFloor.get(floor)!.length,
            },
            this.buildBuildingHandle()
          );
        } else {
          // Journey complete!
          this.deliveredPax++;
        }
      } else {
        remaining.push(p);
      }
    }
    car.passengers = remaining;

    // 2. Board waiting passengers
    moved += this.boardWaitingPassengers(car, floor);
    return moved;
  }

  private boardWaitingPassengers(car: InternalCar, floor: number): number {
    if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return 0;

    const q = this.waitingByFloor.get(floor)!;
    if (q.length === 0) return 0;

    let boarded = 0;
    let currentLoad = car.passengers.reduce((s, p) => s + p.weightKg, 0);

    // Determine intended boarding direction (ignoring any stop equal to current floor)
    const nextOtherStop = car.stopQueue.find((f) => f !== floor);
    let intendedDir: CarDirection = 'IDLE';
    if (car.passengers.length === 0) {
      // An empty car prefers continuing toward its next stop if compatible pax exist here,
      // otherwise serves whoever is waiting on this floor!
      const nextStopDir: CarDirection =
        nextOtherStop !== undefined ? (nextOtherStop > floor ? 'UP' : 'DOWN') : 'IDLE';
      const hasMatchingNext =
        nextStopDir !== 'IDLE' &&
        q.some(
          (p) =>
            p.direction === nextStopDir &&
            car.servedSet.has(p.targetFloor) &&
            (p.assignedCarId === undefined || p.assignedCarId === car.spec.id)
        );
      intendedDir = hasMatchingNext ? nextStopDir : 'IDLE';
    } else if (nextOtherStop !== undefined) {
      intendedDir = nextOtherStop > floor ? 'UP' : 'DOWN';
    } else {
      const hasUp = car.passengers.some((p) => p.targetFloor > floor);
      const hasDown = car.passengers.some((p) => p.targetFloor < floor);
      intendedDir = hasUp && !hasDown ? 'UP' : hasDown && !hasUp ? 'DOWN' : car.direction;
    }

    const stillWaiting: InternalPassenger[] = [];
    for (const p of q) {
      const carCanReachTarget = car.servedSet.has(p.targetFloor);
      const assignedMatch = p.assignedCarId === undefined || p.assignedCarId === car.spec.id;
      const dirMatch = intendedDir === 'IDLE' || p.direction === intendedDir;
      const fitsWeight = currentLoad + p.weightKg <= car.spec.maxLoadKg;

      if (carCanReachTarget && assignedMatch && dirMatch && fitsWeight) {
        if (intendedDir === 'IDLE') intendedDir = p.direction;
        car.passengers.push(p);
        currentLoad += p.weightKg;
        boarded++;

        // Record wait-time metrics at boarding
        const waitSec = Math.max(0, this.elapsedSec - p.legSpawnSec);
        this.totalWaitSum += waitSec;
        if (waitSec > this.maxWaitSec) this.maxWaitSec = waitSec;
        if (p.isVip && waitSec > this.vipMaxWaitSec) this.vipMaxWaitSec = waitSec;

        this.floorDelivered.set(floor, (this.floorDelivered.get(floor) ?? 0) + 1);
        this.floorWaitSum.set(floor, (this.floorWaitSum.get(floor) ?? 0) + waitSec);
        this.floorMaxWait.set(floor, Math.max(this.floorMaxWait.get(floor) ?? 0, waitSec));

        // Add passenger destination to stop queue if not already present
        if (!car.stopQueue.includes(p.targetFloor)) {
          car.stopQueue.push(p.targetFloor);
        }
      } else {
        stillWaiting.push(p);
      }
    }

    this.waitingByFloor.set(floor, stillWaiting);

    // Keep car's onboard destinations ordered neatly in travel direction
    if (boarded > 0 && car.stopQueue.length > 1) {
      const cur = floor;
      const dir = intendedDir === 'DOWN' ? -1 : 1;
      const ahead = car.stopQueue
        .filter((f) => (dir > 0 ? f > cur : f < cur))
        .sort((a, b) => (dir > 0 ? a - b : b - a));
      const behind = car.stopQueue
        .filter((f) => (dir > 0 ? f < cur : f > cur))
        .sort((a, b) => (dir > 0 ? b - a : a - b));
      car.stopQueue = [...ahead, ...behind];
    }

    return boarded;
  }

  private checkWaitAndAbandonments() {
    for (let f = 1; f <= this.level.floors; f++) {
      const q = this.waitingByFloor.get(f)!;
      if (q.length === 0) continue;

      const kept: InternalPassenger[] = [];
      for (const p of q) {
        const waitSec = this.elapsedSec - p.legSpawnSec;
        if (waitSec > this.maxWaitSec) this.maxWaitSec = waitSec;
        if (p.isVip && waitSec > this.vipMaxWaitSec) this.vipMaxWaitSec = waitSec;
        this.floorMaxWait.set(f, Math.max(this.floorMaxWait.get(f) ?? 0, waitSec));

        if (waitSec >= p.abandonSec) {
          this.abandonedPax++;
          this.pushLog(
            'WARN',
            `PAX ABANDONED QUEUE on F${f} after ${Math.round(waitSec)}s`,
            undefined,
            f
          );
        } else {
          kept.push(p);
        }
      }
      this.waitingByFloor.set(f, kept);
    }
  }

  private evaluateSLA() {
    if (this.slaViolated) return;
    const sla = this.level.sla;
    const totalCount = this.deliveredPax + this.abandonedPax;
    const avgWait = totalCount > 0 ? this.totalWaitSum / Math.max(1, this.deliveredPax) : 0;

    if (this.abandonedPax > sla.maxAbandoned) {
      this.slaViolated = true;
      this.slaViolationReason = `ABANDONED PAX (${this.abandonedPax} > ${sla.maxAbandoned})`;
      this.slaViolationSec = Math.floor(this.elapsedSec);
      this.pushLog('ERROR', `SLA BREACH: ${this.slaViolationReason}`);
    } else if (this.maxWaitSec > sla.maxWaitSec) {
      this.slaViolated = true;
      this.slaViolationReason = `MAX WAIT EXCEEDED (${Math.round(this.maxWaitSec)}s > ${sla.maxWaitSec}s)`;
      this.slaViolationSec = Math.floor(this.elapsedSec);
      this.pushLog('ERROR', `SLA BREACH: ${this.slaViolationReason}`);
    } else if (
      sla.vipMaxWaitSec !== undefined &&
      this.vipMaxWaitSec > sla.vipMaxWaitSec
    ) {
      this.slaViolated = true;
      this.slaViolationReason = `VIP F${sla.vipFloor} SLA BREACH (${Math.round(this.vipMaxWaitSec)}s > ${sla.vipMaxWaitSec}s)`;
      this.slaViolationSec = Math.floor(this.elapsedSec);
      this.pushLog('ERROR', `SLA BREACH: ${this.slaViolationReason}`);
    } else if (this.isCompleted() && avgWait > sla.maxAvgWaitSec) {
      this.slaViolated = true;
      this.slaViolationReason = `AVG WAIT EXCEEDED (${avgWait.toFixed(1)}s > ${sla.maxAvgWaitSec}s)`;
      this.slaViolationSec = Math.floor(this.elapsedSec);
      this.pushLog('ERROR', `SLA BREACH: ${this.slaViolationReason}`);
    }
  }

  private recordSpaceTimeSample() {
    this.spaceTimeHistory.push({
      t: Math.floor(this.elapsedSec),
      cars: this.cars.map((c) => ({
        id: c.spec.id,
        floor: Number(this.getFloorFloat(c.positionM).toFixed(2)),
        empty: c.passengers.length === 0,
        doorOpen: c.doorState !== 'CLOSED',
      })),
    });
    if (this.spaceTimeHistory.length > 750) {
      this.spaceTimeHistory.shift();
    }
  }

  getMetrics(): SimMetrics {
    let waitingPax = 0;
    for (const q of this.waitingByFloor.values()) waitingPax += q.length;
    const inTransitPax = this.cars.reduce((s, c) => s + c.passengers.length, 0);
    const totalEnergyKwh = this.cars.reduce((s, c) => s + c.energyKwh, 0);
    const currentPowerKw = this.cars.reduce((s, c) => s + c.powerKw, 0);
    const acceleratingCars = this.cars.filter(
      (c) => c.status === 'NORMAL' && Math.abs(c.accelMps2) > 0.1
    ).length;

    const avgWaitSec =
      this.deliveredPax > 0 ? this.totalWaitSum / this.deliveredPax : 0;

    return {
      elapsedSec: Math.floor(this.elapsedSec),
      clockSec: Math.floor(this.level.startClockSec + this.elapsedSec),
      deliveredPax: this.deliveredPax,
      waitingPax,
      inTransitPax,
      abandonedPax: this.abandonedPax,
      avgWaitSec: Number(avgWaitSec.toFixed(1)),
      maxWaitSec: Number(this.maxWaitSec.toFixed(1)),
      vipMaxWaitSec: Number(this.vipMaxWaitSec.toFixed(1)),
      totalEnergyKwh: Number(totalEnergyKwh.toFixed(3)),
      currentPowerKw: Number(currentPowerKw.toFixed(1)),
      acceleratingCars,
      slaViolated: this.slaViolated,
      slaViolationReason: this.slaViolationReason,
      slaViolationSec: this.slaViolationSec,
      completed: this.isCompleted(),
    };
  }

  getSnapshot(): SimSnapshot {
    const cars: CarSnapshot[] = this.cars.map((c) => ({
      id: c.spec.id,
      name: c.spec.name,
      positionM: c.positionM,
      floorFloat: this.getFloorFloat(c.positionM),
      currentFloor: this.getFloorFromPos(c.positionM),
      velocityMps: Number(c.velocityMps.toFixed(2)),
      accelMps2: Number(c.accelMps2.toFixed(2)),
      direction: c.direction,
      doorState: c.doorState,
      doorProgress: c.doorProgress,
      doorSensorRetriggers: c.doorSensorRetriggers,
      loadKg: c.passengers.reduce((s, p) => s + p.weightKg, 0),
      maxLoadKg: c.spec.maxLoadKg,
      passengerCount: c.passengers.length,
      passengerTargets: c.passengers.map((p) => p.targetFloor),
      stopQueue: [...c.stopQueue],
      servedFloors: c.spec.servedFloors,
      powerKw: Number(c.powerKw.toFixed(1)),
      energyKwh: Number(c.energyKwh.toFixed(3)),
      status: c.status,
      statusNote: c.statusNote,
      isExpress: c.spec.isExpress,
    }));

    const floors: HallCallState[] = [];
    const floorStats: FloorWaitStats[] = [];

    for (let f = 1; f <= this.level.floors; f++) {
      const q = this.waitingByFloor.get(f)!;
      const ghosts = this.ghostCalls.filter((g) => g.floor === f);
      let upActive = ghosts.some((g) => g.direction === 'UP');
      let downActive = ghosts.some((g) => g.direction === 'DOWN');
      let upWait = 0;
      let downWait = 0;
      let maxWait = 0;
      let hasVip = false;

      const waitingSnaps: PassengerSnapshot[] = q.map((p) => {
        const w = Math.max(0, this.elapsedSec - p.legSpawnSec);
        if (w > maxWait) maxWait = w;
        if (p.isVip) hasVip = true;
        if (p.direction === 'UP') {
          upActive = true;
          if (w > upWait) upWait = w;
        } else {
          downActive = true;
          if (w > downWait) downWait = w;
        }
        return {
          id: p.id,
          originFloor: p.originFloor,
          targetFloor: p.targetFloor,
          finalTargetFloor: p.finalTargetFloor,
          spawnSec: p.spawnSec,
          waitSec: Number(w.toFixed(1)),
          abandonSec: p.abandonSec,
          weightKg: p.weightKg,
          direction: p.direction,
          isVip: p.isVip,
          assignedCarId: p.assignedCarId,
        };
      });

      floors.push({
        floor: f,
        upActive,
        downActive,
        upWaitSec: Number(upWait.toFixed(1)),
        downWaitSec: Number(downWait.toFixed(1)),
        waitingCount: q.length,
        maxWaitSec: Number(maxWait.toFixed(1)),
        hasVip,
        waiting: waitingSnaps,
      });

      const del = this.floorDelivered.get(f) ?? 0;
      const sum = this.floorWaitSum.get(f) ?? 0;
      const fMax = this.floorMaxWait.get(f) ?? 0;
      floorStats.push({
        floor: f,
        delivered: del,
        avgWaitSec: del > 0 ? Number((sum / del).toFixed(1)) : 0,
        maxWaitSec: Number(fMax.toFixed(1)),
        currentWaiting: q.length,
      });
    }

    const activeEvs = this.getActiveEvents();
    const activeEventBanner =
      activeEvs.length > 0 ? activeEvs.map((e) => e.label).join('  //  ') : null;

    return {
      levelId: this.level.id,
      seed: this.seed,
      passIndex: this.passIndex,
      metrics: this.getMetrics(),
      cars,
      floors,
      floorStats,
      spaceTimeHistory: [...this.spaceTimeHistory],
      logs: [...this.logs],
      telemetry: { ...this.telemetry },
      activeEventBanner,
    };
  }
}
