export type PlayMode = 'layman' | 'engineer';

export type CoreStrategy = 'FCFS' | 'NEAREST' | 'SCAN' | 'LOOK' | 'CSCAN';

export type IdleParking = 'STAY' | 'LOBBY' | 'SPREAD';

export type DoorState = 'CLOSED' | 'OPENING' | 'OPEN' | 'CLOSING';

export type CarDirection = 'UP' | 'DOWN' | 'IDLE';

export interface ZoneRange {
  carId: number;
  minFloor: number;
  maxFloor: number;
  includeLobby: boolean; // Always allow floor 1 access if true
}

export interface TimeBlockPolicy {
  strategy: CoreStrategy;
  idleParking: IdleParking;
  fullCarBypass: boolean;
  antiStarvationSec: number; // 0 = OFF, else 30..180
  vipPriority: boolean;
}

export interface PolicyConfig {
  morning: TimeBlockPolicy;
  midday: TimeBlockPolicy;
  evening: TimeBlockPolicy;
  useTimeSchedule: boolean;
  zones: ZoneRange[];
}

export interface ShaftSpec {
  id: number;
  name: string;
  servedFloors: number[]; // e.g., [1, 20] for express, or 1..N for local
  maxSpeedMps: number;    // m/s (e.g., 2.5 local, 7.0 express)
  accelMps2: number;      // m/s^2 (default 1.2)
  maxLoadKg: number;      // e.g. 800kg standard, 1200kg freight, 600kg small
  doorOpenSec: number;
  doorDwellSec: number;
  boardingSecPerPax: number;
  startFloor: number;
  isExpress?: boolean;
}

export interface TrafficEventDef {
  type: 'CODE_BLUE' | 'MAINTENANCE' | 'SURGE';
  startSec: number;
  durationSec: number;
  carId?: number;
  floor?: number;
  label: string;
}

export interface CustomTrafficCurve {
  // 12 buckets across the simulation duration (arrivals per minute)
  buckets: number[];
  upPeakRatio: number;    // 0..1 fraction originating from floor 1
  downPeakRatio: number;  // 0..1 fraction heading to floor 1
}

export interface LevelSLA {
  maxWaitSec: number;
  maxAvgWaitSec: number;
  maxAbandoned: number;
  vipFloor?: number;
  vipMaxWaitSec?: number;
}

export interface LevelSpec {
  id: string;           // e.g. '1-1', '4-4', 'custom'
  act: number;          // 1..4 (0 for custom)
  index: number;        // 1..4
  title: string;
  buildingType: string;
  senderName: string;
  senderRole: string;
  emailSubject: string;
  emailBody: string;
  coreConcept: string;
  floors: number;
  floorHeightM: number; // default 3.5m
  startClockSec: number;// e.g. 8 * 3600 (08:00)
  durationSec: number;  // simulated shift length in seconds (e.g. 900 to 1800)
  shafts: ShaftSpec[];
  sla: LevelSLA;
  dcsEnabled: boolean;          // Destination Control System (targetFloor known at hall call)
  powerCapMaxAccelCars?: number;// Brownout limit (e.g., max 2 cars accelerating simultaneously)
  adversarialDoublePress?: boolean; // Passengers press both UP and DOWN
  defaultAbandonSec: number;    // When waiting passengers abandon queue
  cargoMode?: boolean;          // Heavy passengers (350-450kg)
  skyLobbyFloor?: number;       // Transfer floor (e.g. F20 in 3-2)
  trafficProfile: string;       // Named profile identifier
  customCurve?: CustomTrafficCurve;
  specialEvents?: TrafficEventDef[];
  nominalSeed: number;
  stressSeeds: [number, number, number];
  // Baseline metrics for synthetic global histograms
  histogramBaselines: {
    layman: { avgWait: [number, number]; maxWait: [number, number]; energyKwh: [number, number] };
    engineer: { avgWait: [number, number]; maxWait: [number, number]; energyKwh: [number, number] };
  };
}

export interface PassengerSnapshot {
  id: number;
  originFloor: number;
  targetFloor: number;
  finalTargetFloor: number; // Used for sky-lobby multi-leg journeys
  spawnSec: number;
  waitSec: number;
  abandonSec: number;
  weightKg: number;
  direction: 'UP' | 'DOWN';
  isVip: boolean;
  assignedCarId?: number;
  isGhostCall?: boolean;
}

export interface CarSnapshot {
  id: number;
  name: string;
  positionM: number;
  floorFloat: number;
  currentFloor: number;
  velocityMps: number;
  accelMps2: number;
  direction: CarDirection;
  doorState: DoorState;
  doorProgress: number; // 0 = closed, 1 = open
  doorSensorRetriggers: number;
  loadKg: number;
  maxLoadKg: number;
  passengerCount: number;
  passengerTargets: number[];
  stopQueue: number[];
  servedFloors: number[];
  powerKw: number;
  energyKwh: number;
  status: 'NORMAL' | 'CODE_BLUE' | 'MAINTENANCE' | 'POWER_THROTTLED';
  statusNote?: string;
  isExpress?: boolean;
}

export interface HallCallState {
  floor: number;
  upActive: boolean;
  downActive: boolean;
  upWaitSec: number;
  downWaitSec: number;
  waitingCount: number;
  maxWaitSec: number;
  hasVip: boolean;
  waiting: PassengerSnapshot[];
}

export interface SpaceTimeSample {
  t: number; // elapsed seconds
  cars: { id: number; floor: number; empty: boolean; doorOpen: boolean }[];
}

export interface SimEventLog {
  t: number;
  severity: 'INFO' | 'WARN' | 'ERROR' | 'EVENT';
  message: string;
  carId?: number;
  floor?: number;
}

export interface FloorWaitStats {
  floor: number;
  delivered: number;
  avgWaitSec: number;
  maxWaitSec: number;
  currentWaiting: number;
}

export interface SimMetrics {
  elapsedSec: number;
  clockSec: number;
  deliveredPax: number;
  waitingPax: number;
  inTransitPax: number;
  abandonedPax: number;
  avgWaitSec: number;
  maxWaitSec: number;
  vipMaxWaitSec: number;
  totalEnergyKwh: number;
  currentPowerKw: number;
  acceleratingCars: number;
  slaViolated: boolean;
  slaViolationReason: string | null;
  slaViolationSec: number | null;
  completed: boolean;
}

export interface ControllerTelemetry {
  lastHook: string;
  lastExecUs: number;
  totalCalls: number;
  error: string | null;
  errorLine: number | null;
  watchdogFault: boolean;
}

export interface SimSnapshot {
  levelId: string;
  seed: number;
  passIndex: number; // 0 = nominal, 1..3 = stress
  metrics: SimMetrics;
  cars: CarSnapshot[];
  floors: HallCallState[];
  floorStats: FloorWaitStats[];
  spaceTimeHistory: SpaceTimeSample[];
  logs: SimEventLog[];
  telemetry: ControllerTelemetry;
  activeEventBanner: string | null;
}

export interface PassVerificationResult {
  passIndex: number;
  label: string;
  seed: number;
  passed: boolean;
  failureReason: string | null;
  metrics: SimMetrics;
}

export interface VerificationSummary {
  levelId: string;
  mode: PlayMode;
  allPassed: boolean;
  passes: PassVerificationResult[];
  // Averaged across all 4 passes for Pareto scoring
  avgWaitSec: number;
  peakMaxWaitSec: number;
  avgEnergyKwh: number;
  watchdogFault?: boolean;
  error?: string;
}

export interface SolutionSlot {
  slotIndex: number; // 0..3
  name: string;
  mode: PlayMode;
  policy: PolicyConfig;
  code: string;
  notes: string;
  verified: boolean;
  bestMetrics?: {
    avgWaitSec: number;
    maxWaitSec: number;
    energyKwh: number;
  };
  updatedAt: number;
}
