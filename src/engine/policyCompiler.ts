import { LevelSpec, PolicyConfig } from '../types/game';

/**
 * Compiles Mode 1 (Layman Switchboard) PolicyConfig into clean, idiomatic
 * Mode 2 JavaScript controller code. Powers both live Mode 1 execution and
 * the "Inspect Underlying Logic" -> "Fork to Mode 2" bridge!
 */
export function compilePolicyToCode(policy: PolicyConfig, level: LevelSpec): string {
  const zonesJson = JSON.stringify(
    policy.zones.map((z) => ({
      carId: z.carId,
      min: z.minFloor,
      max: z.maxFloor,
      lobby: z.includeLobby,
    })),
    null,
    2
  );

  const cfgJson = JSON.stringify(
    {
      useTimeSchedule: policy.useTimeSchedule,
      morning: policy.morning,
      midday: policy.midday,
      evening: policy.evening,
    },
    null,
    2
  );

  return `// ============================================================================
// SHAFT-90 // GENERATED CONTROLLER LOGIC (FROM DISPATCH CONSOLE)
// Contract: ${level.id} — ${level.title} (${level.floors}F / ${level.shafts.length} Cars)
// You can edit & hand-tune this script directly in Mode 2 (Engineer IDE).
// ============================================================================

const CONFIG = ${cfgJson};

const ZONES = ${zonesJson};

function getActivePolicy(building) {
  if (!CONFIG.useTimeSchedule) return CONFIG.morning;
  const pct = building.elapsedSec / Math.max(1, building.durationSec);
  if (pct < 0.33) return CONFIG.morning;
  if (pct < 0.66) return CONFIG.midday;
  return CONFIG.evening;
}

function inZone(car, floor, ignoreZones) {
  if (!car.canServe(floor)) return false;
  if (ignoreZones) return true;
  const z = ZONES.find(item => item.carId === car.id);
  if (!z) return true;
  if (floor === 1 && z.lobby) return true;
  return floor >= z.min && floor <= z.max;
}

function sortQueueForStrategy(car, strategy) {
  const unique = Array.from(new Set(car.stopQueue));
  if (unique.length <= 1 || strategy === 'FCFS') return unique;

  const cur = car.floorFloat;
  const dir = car.direction === 'DOWN' ? -1 : 1;

  if (strategy === 'NEAREST') {
    return unique.sort((a, b) => Math.abs(a - cur) - Math.abs(b - cur));
  }

  if (strategy === 'CSCAN') {
    const up = unique.filter(f => f >= cur - 0.1).sort((a, b) => a - b);
    const wrap = unique.filter(f => f < cur - 0.1).sort((a, b) => a - b);
    return [...up, ...wrap];
  }

  // SCAN / LOOK sweep ordering
  if (dir >= 0) {
    const ahead = unique.filter(f => f >= cur - 0.1).sort((a, b) => a - b);
    const behind = unique.filter(f => f < cur - 0.1).sort((a, b) => b - a);
    return [...ahead, ...behind];
  } else {
    const ahead = unique.filter(f => f <= cur + 0.1).sort((a, b) => b - a);
    const behind = unique.filter(f => f > cur + 0.1).sort((a, b) => a - b);
    return [...ahead, ...behind];
  }
}

function canServeCall(car, call) {
  if (!car.canServe(call.floor)) return false;
  if (call.direction === 'UP' && car.servedFloors[car.servedFloors.length - 1] <= call.floor) return false;
  if (call.direction === 'DOWN' && car.servedFloors[0] >= call.floor) return false;
  if (call.targetFloor && !car.canServe(call.targetFloor)) return false;
  return true;
}

function scoreCar(car, call, policy, building) {
  if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return 1e9;
  if (!canServeCall(car, call)) return 1e9;

  // Full-car bypass penalty
  if (policy.fullCarBypass && car.isFull) return 1e8;

  const dist = Math.abs(car.floorFloat - call.floor);
  let score = dist * 2.2 + car.stopQueue.length * 4.5;

  // Prefer cars already heading toward this floor in matching direction
  if (car.direction === 'UP' && call.floor >= car.floorFloat && call.direction === 'UP') {
    score -= 6;
  } else if (car.direction === 'DOWN' && call.floor <= car.floorFloat && call.direction === 'DOWN') {
    score -= 6;
  } else if (car.direction !== 'IDLE' && (
    (car.direction === 'UP' && call.floor < car.floorFloat) ||
    (car.direction === 'DOWN' && call.floor > car.floorFloat)
  )) {
    score += 18;
  }

  // DCS destination grouping bonus: reward cars already stopping near targetFloor
  if (building.dcsEnabled && call.targetFloor) {
    if (car.stopQueue.includes(call.targetFloor) || car.passengerTargets.includes(call.targetFloor)) {
      score -= 10;
    } else if (car.passengerTargets.length > 0) {
      const avgTarget = car.passengerTargets.reduce((s, f) => s + f, 0) / car.passengerTargets.length;
      score += Math.abs(avgTarget - call.targetFloor) * 0.45;
    }
  }

  // Slight load balancing bias
  score += car.loadRatio * 10;
  return score;
}

function dispatchCall(call, building, urgent, excludedCarIds) {
  const policy = getActivePolicy(building);
  const activeCars = building.cars.filter(
    c =>
      c.status !== 'CODE_BLUE' &&
      c.status !== 'MAINTENANCE' &&
      canServeCall(c, call) &&
      (!excludedCarIds || !excludedCarIds.has(c.id))
  );
  if (activeCars.length === 0) return null;

  // Prevent duplicate dispatch (do not let an express-only shuttle suppress local cars at hub floors!)
  const alreadyAtFront = activeCars.find(
    c =>
      c.stopQueue[0] === call.floor &&
      !c.isFull &&
      (!c.isExpress || call.targetFloor) &&
      (!call.targetFloor || c.canServe(call.targetFloor))
  );
  if (alreadyAtFront) return alreadyAtFront;

  if (!urgent) {
    const alreadyCovered = activeCars.find(
      c =>
        c.stopQueue.includes(call.floor) &&
        (!policy.fullCarBypass || !c.isFull) &&
        (!c.isExpress || call.targetFloor) &&
        (!call.targetFloor || c.canServe(call.targetFloor))
    );
    if (alreadyCovered) return alreadyCovered;
  }

  // Try zoned cars first; fall back to any capable car if zone is unavailable/offline
  let candidates = activeCars.filter(c => inZone(c, call.floor, urgent));
  if (candidates.length === 0) candidates = activeCars;

  // Never re-dispatch to a full car or a car already at this floor
  const eligible = candidates.filter(
    c => !c.isFull && !(c.currentFloor === call.floor && (c.doorState !== 'CLOSED' || c.passengerCount > 0))
  );
  if (eligible.length > 0) candidates = eligible;
  else return null;

  let bestCar = null;
  let bestScore = Infinity;
  for (const car of candidates) {
    const s = scoreCar(car, call, policy, building);
    if (s < bestScore) {
      bestScore = s;
      bestCar = car;
    }
  }

  if (!bestCar || bestScore >= 1e8) return null;

  if (urgent) {
    if (bestCar.stopQueue[0] !== call.floor) {
      bestCar.queueStop(call.floor, true);
    }
  } else {
    bestCar.queueStop(call.floor, false);
    const ordered = sortQueueForStrategy(bestCar, policy.strategy);
    bestCar.setQueue(ordered);
  }
  return bestCar;
}

export function onHallCall(call, building) {
  const policy = getActivePolicy(building);
  const urgent = Boolean(policy.vipPriority && call.isVip);
  dispatchCall(call, building, urgent, null);
}

export function onCarIdle(car, building) {
  if (car.status === 'CODE_BLUE' || car.status === 'MAINTENANCE') return;
  const policy = getActivePolicy(building);
  car.setBypass(policy.fullCarBypass);

  // Check if any waiting call can be served immediately (prefer unassigned calls first)
  const pending = building.calls
    .filter(c => (c.canServeCarIds ? c.canServeCarIds.includes(car.id) : car.canServe(c.floor)))
    .filter(c => !building.cars.some(other => other.id !== car.id && other.stopQueue[0] === c.floor && !other.isFull))
    .sort((a, b) => (b.isVip ? 1000 : 0) + b.waitSec - ((a.isVip ? 1000 : 0) + a.waitSec));

  if (pending.length > 0) {
    const zonedCall = pending.find(c => inZone(car, c.floor, false)) || pending[0];
    car.queueStop(zonedCall.floor, false);
    return;
  }

  // Idle parking behavior (avoid wasting power during brownout caps)
  if (building.powerCapMaxAccelCars && building.acceleratingCars >= building.powerCapMaxAccelCars) {
    return;
  }

  if (policy.idleParking === 'LOBBY') {
    const home = car.servedFloors[0];
    if (car.currentFloor !== home) car.moveTo(home);
  } else if (policy.idleParking === 'SPREAD') {
    const z = ZONES.find(item => item.carId === car.id);
    const minF = z ? z.min : car.servedFloors[0];
    const maxF = z ? z.max : car.servedFloors[car.servedFloors.length - 1];
    const ratio = building.cars.length > 1 ? car.id / (building.cars.length - 1) : 0.5;
    let target = Math.round(minF + (maxF - minF) * ratio);
    if (!car.canServe(target)) {
      target = car.servedFloors[Math.floor(car.servedFloors.length * ratio)] ?? car.servedFloors[0];
    }
    if (car.currentFloor !== target) car.moveTo(target);
  }
}

export function onTick(building) {
  const policy = getActivePolicy(building);
  for (const car of building.cars) {
    car.setBypass(policy.fullCarBypass);
  }

  // Re-evaluate unhandled or starving calls every second (oldest/VIP first, max 1 urgent lock per car!)
  const prioritized = [...building.calls].sort(
    (a, b) => (b.isVip ? 500 : 0) + b.waitSec - ((a.isVip ? 500 : 0) + a.waitSec)
  );
  const urgentCarsUsed = new Set();
  for (const call of prioritized) {
    const isStarving = policy.antiStarvationSec > 0 && call.waitSec >= policy.antiStarvationSec;
    const isVipUrgent = Boolean(policy.vipPriority && call.isVip && call.waitSec >= 2);
    if (isStarving || isVipUrgent) {
      const assigned = dispatchCall(call, building, true, urgentCarsUsed);
      if (assigned) urgentCarsUsed.add(assigned.id);
    } else if (call.waitSec >= 2) {
      dispatchCall(call, building, false, urgentCarsUsed);
    }
  }
}
`;
}

export function createStarterEngineerCode(level: LevelSpec): string {
  return `// ============================================================================
// SHAFT-90 // ENGINEER CONTROLLER IDE (MODE 2)
// Contract: ${level.id} — ${level.title}
// Floors: ${level.floors} | Shafts: ${level.shafts.length} | DCS: ${level.dcsEnabled ? 'ENABLED' : 'HALL-ONLY'}
// Hooks: onHallCall(call, building), onCarIdle(car, building),
//        onFloorArrival(car, floor, building), onTick(building)
// ============================================================================

function scoreCar(car, call, building) {
  if (car.status !== 'NORMAL' || !car.canServe(call.floor)) return 1e9;
  if (call.targetFloor && !car.canServe(call.targetFloor)) return 1e9;
  if (car.isFull) return 1e8;

  const dist = Math.abs(car.floorFloat - call.floor);
  let cost = dist * 2.0 + car.stopQueue.length * 4.0 + car.loadRatio * 8.0;

  // Reward same-direction interception
  if (car.direction === call.direction) {
    const ahead = call.direction === 'UP'
      ? call.floor >= car.floorFloat
      : call.floor <= car.floorFloat;
    cost += ahead ? -6 : 16;
  }

  // DCS destination grouping bonus
  if (building.dcsEnabled && call.targetFloor) {
    if (car.stopQueue.includes(call.targetFloor)) cost -= 10;
  }
  return cost;
}

export function onHallCall(call, building) {
  const best = building.cars
    .filter(c => c.status === 'NORMAL' && c.canServe(call.floor) && !c.isFull)
    .sort((a, b) => scoreCar(a, call, building) - scoreCar(b, call, building))[0];

  if (!best) return;
  best.queueStop(call.floor, Boolean(call.isVip));
}

export function onCarIdle(car, building) {
  if (car.status !== 'NORMAL') return;
  // Pick up longest-waiting unassigned call this car can serve
  const waiting = building.calls
    .filter(c => car.canServe(c.floor))
    .sort((a, b) => (b.isVip ? 500 : 0) + b.waitSec - ((a.isVip ? 500 : 0) + a.waitSec));

  if (waiting.length > 0) {
    car.queueStop(waiting[0].floor, false);
    return;
  }

  // Pre-position idle car
  const home = car.servedFloors[0];
  if (car.currentFloor !== home && building.elapsedSec < building.durationSec * 0.5) {
    car.moveTo(home);
  }
}

export function onTick(building) {
  // Anti-starvation sweep for any call waiting over 45s
  for (const call of building.calls) {
    if (call.waitSec > 45 || (call.isVip && call.waitSec > 5)) {
      onHallCall(call, building);
    }
  }
}
`;
}
