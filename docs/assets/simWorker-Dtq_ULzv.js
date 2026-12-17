function e(e,t){let n=JSON.stringify(e.zones.map(e=>({carId:e.carId,min:e.minFloor,max:e.maxFloor,lobby:e.includeLobby})),null,2),r=JSON.stringify({useTimeSchedule:e.useTimeSchedule,morning:e.morning,midday:e.midday,evening:e.evening},null,2);return`// ============================================================================
// SHAFT-90 // GENERATED CONTROLLER LOGIC (FROM DISPATCH CONSOLE)
// Contract: ${t.id} — ${t.title} (${t.floors}F / ${t.shafts.length} Cars)
// You can edit & hand-tune this script directly in Mode 2 (Engineer IDE).
// ============================================================================

const CONFIG = ${r};

const ZONES = ${n};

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
`}var t=class{state;constructor(e){this.state=e>>>0,this.state===0&&(this.state=0x9e3779b9)}next(){let e=this.state+=0x6d2b79f5;return e=Math.imul(e^e>>>15,e|1),(((e^=e+Math.imul(e^e>>>7,e|61))^e>>>14)>>>0)/4294967296}int(e,t){return t<=e?e:e+Math.floor(this.next()*(t-e+1))}range(e,t){return e+this.next()*(t-e)}pick(e){return e[Math.floor(this.next()*e.length)]}gaussian(e,t){let n=Math.max(1e-7,this.next()),r=this.next();return e+Math.sqrt(-2*Math.log(n))*Math.cos(2*Math.PI*r)*t}poisson(e){if(e<=0)return 0;let t=Math.exp(-e),n=0,r=1;do n++,r*=this.next();while(r>t&&n<100);return n-1}};function n(e,n,r=0){let i=new t(n),a=[],o=1,s=r===0?0:i.int(-20,20),c=r===0?1:i.range(.95,1.06),l=Math.max(60,e.durationSec-50),u=(t,n=1,r=e.floors)=>{for(let e=0;e<10;e++){let e=i.int(n,r);if(e!==t)return e}return t===n?r:n},d=(t,n,r,s)=>{if(n===r||t<1||t>l)return;let c=r;e.skyLobbyFloor&&!e.shafts.some(e=>e.servedFloors.includes(n)&&e.servedFloors.includes(r))&&n!==e.skyLobbyFloor&&(c=e.skyLobbyFloor);let u=s?.weightKg??(e.cargoMode?Math.round(i.range(360,445)):Math.round(i.range(62,92)));a.push({id:o++,spawnSec:Math.round(t),originFloor:n,targetFloor:c,finalTargetFloor:r,weightKg:u,abandonSec:s?.abandonSec??e.defaultAbandonSec,isVip:s?.isVip??(e.sla.vipFloor!==void 0&&n===e.sla.vipFloor),doublePressGhost:s?.ghost??!!(e.adversarialDoublePress&&i.next()<.55)})},f=e.trafficProfile;for(let t=5;t<=l;t+=5){let n=t/e.durationSec,r=t+s;if(f===`clinic_steady`){let n=i.poisson(1.85/60*5*c);for(let r=0;r<n;r++){let n=t+i.int(0,4),r=i.next();if(r<.42)d(n,1,i.int(2,e.floors));else if(r<.84)d(n,i.int(2,e.floors),1);else{let t=i.int(2,e.floors);d(n,t,u(t,2,e.floors))}}}else if(f===`hotel_checkout`){let n=r>=220&&r<=400||r>=580&&r<=760,a=n?5.6:2.6,o=i.poisson(a/60*5*c);for(let r=0;r<o;r++){let r=t+i.int(0,4);if(n&&i.next()<.72)d(r,i.int(3,e.floors),1);else{let t=i.next()<.35?1:i.int(2,e.floors);d(r,t,t===1?i.int(2,e.floors):u(t))}}}else if(f===`morning_up_peak`){let n=r>=150&&r<=720?9.5:3.2,a=i.poisson(n/60*5*c);for(let n=0;n<a;n++){let n=t+i.int(0,4);if(i.next()<.85)d(n,1,i.int(2,e.floors));else{let t=i.int(2,e.floors);d(n,t,i.next()<.6?1:u(t))}}}else if(f===`lunch_two_way`){let n=r>=160&&r<=820?8.8:3.5,a=i.poisson(n/60*5*c);for(let n=0;n<a;n++){let n=t+i.int(0,4),r=i.next();if(r<.44)d(n,i.int(3,e.floors),2);else if(r<.86)d(n,2,i.int(3,e.floors));else{let t=i.int(1,e.floors);d(n,t,u(t))}}}else if(f===`dead_zones`){let e=i.poisson(.875*c);for(let n=0;n<e;n++){let e=t+i.int(0,4),n=i.next();if(n<.44){let t=i.next()<.5?1:i.int(2,5);d(e,t,t===1?i.int(2,5):i.next()<.7?1:u(t,2,5))}else if(n<.88){let t=i.next()<.5?1:i.int(16,20);d(e,t,t===1?i.int(16,20):i.next()<.75?1:u(t,16,20))}else{let t=i.int(6,15);d(e,t,i.next()<.7?1:u(t))}}}else if(f===`penthouse_vip`){let e=i.poisson(6.2/60*5*c);for(let n=0;n<e;n++){let e=t+i.int(0,4),n=i.next();if(n<.45)d(e,1,i.int(2,23));else if(n<.88)d(e,i.int(2,23),1);else{let t=i.int(2,23);d(e,t,u(t,2,23))}}(t+s)%145<5&&t>60&&d(t+1,24,1,{isVip:!0,abandonSec:90})}else if(f===`freight_heavy`){let n=i.poisson(4/60*5*c);for(let r=0;r<n;r++){let n=t+i.int(0,4),r=i.next();if(r<.5)d(n,1,i.int(2,e.floors));else if(r<.85)d(n,i.int(2,e.floors),1);else{let t=i.int(2,e.floors);d(n,t,u(t))}}}else if(f===`shift_step_waves`){let n=i.poisson(2.8/60*5*c);for(let r=0;r<n;r++){let n=i.int(1,e.floors);d(t+i.int(0,4),n,u(n))}for(let e of[120,420,720])if(t===e){let t=Math.round(32*c),n=[1,6,12,18];for(let r=0;r<t;r++){let t=Math.max(5,e+s+i.int(0,14)),r=i.pick(n);d(t,r,r===1?i.pick([6,12,18]):1)}}}else if(f===`hospital_mixed`){let n=i.poisson(.75*c);for(let r=0;r<n;r++){let n=t+i.int(0,4),r=i.next();if(r<.38)d(n,1,i.int(2,e.floors));else if(r<.72)d(n,i.int(2,e.floors),1);else{let t=i.int(2,e.floors);d(n,t,u(t,2,e.floors))}}}else if(f===`sky_lobby_transfer`){let e=i.poisson(11/60*5*c);for(let n=0;n<e;n++){let e=t+i.int(0,4),n=i.next();if(n<.42)d(e,1,i.int(21,40));else if(n<.68)d(e,1,i.int(2,19));else if(n<.85)d(e,i.int(21,40),1);else if(i.next()<.5){let t=i.int(2,20);d(e,t,u(t,1,20))}else{let t=i.int(20,40);d(e,t,u(t,20,40))}}}else if(f===`dcs_financial_burst`){let n=r>=150&&r<=780?19:6,a=i.poisson(n/60*5*c);for(let n=0;n<a;n++){let n=t+i.int(0,4);if(i.next()<.86)d(n,1,i.int(2,e.floors));else{let t=i.int(2,e.floors);d(n,t,i.next()<.6?1:u(t))}}}else if(f===`brownout_mixed`){let n=i.poisson(.14*5*c);for(let r=0;r<n;r++){let n=t+i.int(0,4),r=i.next();if(r<.42)d(n,1,i.int(2,e.floors));else if(r<.82)d(n,i.int(2,e.floors),1);else{let t=i.int(2,e.floors);d(n,t,u(t))}}}else if(f===`metro_down_surge`){let n=r>=380&&r<=620?14.5:8.5,a=i.poisson(n/60*5*c);for(let n=0;n<a;n++){let n=t+i.int(0,4),r=i.next();if(r<.65)d(n,i.int(2,e.floors),1);else if(r<.85)d(n,1,i.int(2,e.floors));else{let t=i.int(2,e.floors);d(n,t,u(t))}}}else if(f===`convention_adversarial`){let n=i.poisson(.75*c);for(let r=0;r<n;r++){let n=t+i.int(0,4),r=i.next();if(r<.35)d(n,1,i.int(2,e.floors));else if(r<.7)d(n,i.int(2,e.floors),1);else{let t=i.int(2,e.floors);d(n,t,u(t,2,e.floors))}}}else if(f===`diurnal_24h`){let r=n<.33?13.5:n<.66?10.5:14.5,a=i.poisson(r/60*5*c);for(let r=0;r<a;r++){let r=t+i.int(0,4);if(n<.33)i.next()<.8?d(r,i.int(2,e.floors),1):d(r,1,i.int(2,e.floors));else if(n<.66){let t=i.int(1,e.floors);d(r,t,u(t))}else i.next()<.82?d(r,1,i.int(2,e.floors)):d(r,i.int(2,e.floors),1)}}else if(f===`spire_capstone`){let e=r>=290&&r<=420?21:14.5,n=i.poisson(e/60*5*c);for(let e=0;e<n;e++){let e=t+i.int(0,4),n=i.next();if(n<.5)d(e,1,i.int(2,59));else if(n<.78)d(e,i.int(2,59),1);else{let t=i.int(2,59);d(e,t,u(t,2,59))}}(t+s)%160<5&&t>80&&d(t+1,60,1,{isVip:!0,abandonSec:95})}else if(f===`custom_curve`&&e.customCurve){let r=e.customCurve.buckets,a=Math.min(r.length-1,Math.floor(n*r.length)),o=Math.max(0,r[a]??4),s=i.poisson(o/60*5*c);for(let n=0;n<s;n++){let n=t+i.int(0,4),r=i.next();if(r<e.customCurve.upPeakRatio)d(n,1,i.int(2,e.floors));else if(r<e.customCurve.upPeakRatio+e.customCurve.downPeakRatio)d(n,i.int(2,e.floors),1);else{let t=i.int(1,e.floors);d(n,t,u(t))}}}}return a.sort((e,t)=>e.spawnSec-t.spawnSec||e.id-t.id),a}const r=.25;function i(e){try{let t=`
      "use strict";
      ${e.replace(/^\s*export\s+default\s+/gm,`const __default = `).replace(/^\s*export\s+(?=(async\s+)?(function|const|let|var|class)\b)/gm,``)}
      return {
        onHallCall: typeof onHallCall === 'function' ? onHallCall : undefined,
        onCarIdle: typeof onCarIdle === 'function' ? onCarIdle : undefined,
        onFloorArrival: typeof onFloorArrival === 'function' ? onFloorArrival : undefined,
        onTick: typeof onTick === 'function' ? onTick : undefined,
      };
    `,n=Function(`fetch`,`XMLHttpRequest`,`WebSocket`,`importScripts`,`postMessage`,`self`,`globalThis`,`window`,t)(void 0,void 0,void 0,void 0,void 0,void 0,void 0,void 0);return!n.onHallCall&&!n.onCarIdle&&!n.onTick?{controller:null,error:`Controller must export at least one hook: onHallCall, onCarIdle, or onTick.`,errorLine:1}:{controller:n,error:null,errorLine:null}}catch(e){let t=e instanceof Error?e.message:String(e),n=null;if(e instanceof Error&&e.stack){let t=e.stack.match(/<anonymous>:(\d+):/);t&&(n=Math.max(1,parseInt(t[1],10)-3))}return{controller:null,error:t,errorLine:n}}}var a=class{level;seed;passIndex;controller=null;userState={};schedule;scheduleCursor=0;elapsedSec=0;cars=[];waitingByFloor=/* @__PURE__ */ new Map;ghostCalls=[];deliveredPax=0;abandonedPax=0;totalWaitSum=0;maxWaitSec=0;vipMaxWaitSec=0;slaViolated=!1;slaViolationReason=null;slaViolationSec=null;floorDelivered=/* @__PURE__ */ new Map;floorWaitSum=/* @__PURE__ */ new Map;floorMaxWait=/* @__PURE__ */ new Map;spaceTimeHistory=[];logs=[];announcedEvents=/* @__PURE__ */ new Set;telemetry={lastHook:`INIT`,lastExecUs:0,totalCalls:0,error:null,errorLine:null,watchdogFault:!1};constructor(t,r,a,o){this.level=t,this.seed=r,this.passIndex=a,this.schedule=n(t,r,a);for(let e=1;e<=t.floors;e++)this.waitingByFloor.set(e,[]),this.floorDelivered.set(e,0),this.floorWaitSum.set(e,0),this.floorMaxWait.set(e,0);this.cars=t.shafts.map(e=>({spec:e,servedSet:new Set(e.servedFloors),positionM:(e.startFloor-1)*t.floorHeightM,velocityMps:0,accelMps2:0,direction:`IDLE`,doorState:`CLOSED`,doorTimer:0,doorProgress:0,doorSensorRetriggers:0,passengers:[],stopQueue:[],fullCarBypass:!0,powerKw:.35,energyKwh:0,status:`NORMAL`,idleNotified:!1,repositioningTarget:null,departingFloor:null}));let s=i(o.mode===`layman`?e(o.policy,t):o.code);s.error?(this.telemetry.error=s.error,this.telemetry.errorLine=s.errorLine,this.pushLog(`ERROR`,`COMPILE FAULT: ${s.error}`)):(this.controller=s.controller,this.pushLog(`INFO`,`CONTROLLER ONLINE // SEED #${r} (PASS ${a+1}/4)`)),this.recordSpaceTimeSample()}pushLog(e,t,n,r){this.logs.push({t:Math.floor(this.elapsedSec),severity:e,message:t,carId:n,floor:r}),this.logs.length>200&&this.logs.shift()}isCompleted(){if(this.telemetry.error)return!0;let e=this.scheduleCursor>=this.schedule.length,t=this.getWaitingCount(),n=this.cars.reduce((e,t)=>e+t.passengers.length,0);return this.elapsedSec>=this.level.durationSec||e&&t===0&&n===0&&this.elapsedSec>=this.level.durationSec-45}getWaitingCount(){let e=0;for(let t of this.waitingByFloor.values())e+=t.length;return e}getFloorFromPos(e){return Math.max(1,Math.min(this.level.floors,Math.round(e/this.level.floorHeightM)+1))}getFloorFloat(e){return e/this.level.floorHeightM+1}getActiveEvents(){return(this.level.specialEvents??[]).filter(e=>this.elapsedSec>=e.startSec&&this.elapsedSec<e.startSec+e.durationSec)}buildCarHandle(e){let t=e.passengers.reduce((e,t)=>e+t.weightKg,0),n=this.getFloorFromPos(e.positionM),r=this.getFloorFloat(e.positionM),i=this.level.cargoMode?350:75;return{id:e.spec.id,name:e.spec.name,currentFloor:n,floorFloat:Number(r.toFixed(2)),velocityMps:Number(e.velocityMps.toFixed(2)),direction:e.direction,doorState:e.doorState,loadKg:t,maxLoadKg:e.spec.maxLoadKg,loadRatio:Number((t/e.spec.maxLoadKg).toFixed(3)),get passengerCount(){return e.passengers.length},get passengerTargets(){return e.passengers.map(e=>e.targetFloor)},get stopQueue(){return[...e.stopQueue]},servedFloors:[...e.spec.servedFloors],get status(){return e.status},isExpress:!!e.spec.isExpress,get isIdle(){return e.stopQueue.length===0&&e.doorState===`CLOSED`&&Math.abs(e.velocityMps)<.01},get isFull(){return e.passengers.reduce((e,t)=>e+t.weightKg,0)+i>e.spec.maxLoadKg},energyKwh:Number(e.energyKwh.toFixed(4)),canServe:t=>e.servedSet.has(t),queueStop:(t,n=!1)=>{if(e.status===`CODE_BLUE`||e.status===`MAINTENANCE`)return;let r=Math.round(t);e.servedSet.has(r)&&(r!==this.getFloorFromPos(e.positionM)||e.doorState===`CLOSED`&&e.departingFloor!==r)&&(e.repositioningTarget=null,n?e.stopQueue=[r,...e.stopQueue.filter(e=>e!==r)]:e.stopQueue.includes(r)||e.stopQueue.push(r))},setQueue:t=>{if(e.status===`CODE_BLUE`||e.status===`MAINTENANCE`||!Array.isArray(t))return;let n=[],r=new Set(e.passengers.map(e=>e.targetFloor));for(let r of t){let t=Math.round(r);e.servedSet.has(t)&&!n.includes(t)&&n.push(t)}for(let t of r)e.servedSet.has(t)&&!n.includes(t)&&n.push(t);e.stopQueue=n},moveTo:t=>{if(e.status===`CODE_BLUE`||e.status===`MAINTENANCE`)return;let r=Math.round(t);e.servedSet.has(r)&&e.stopQueue.length===0&&n!==r&&(e.stopQueue.push(r),e.repositioningTarget=r)},setBypass:t=>{e.fullCarBypass=!!t},assignCall:(t,n)=>{let r=this.waitingByFloor.get(Math.round(t));if(r){for(let t of r)if(t.assignedCarId===void 0&&(n===void 0||t.targetFloor===n)&&e.servedSet.has(t.originFloor)&&e.servedSet.has(t.targetFloor)){t.assignedCarId=e.spec.id;break}}}}}buildBuildingHandle(){let e=[];for(let t=1;t<=this.level.floors;t++){let n=this.waitingByFloor.get(t);if(n.length>0)for(let r of[`UP`,`DOWN`]){let i=n.filter(e=>e.direction===r);if(i.length>0){let n=i[0],a=Math.max(0,this.elapsedSec-n.legSpawnSec),o=this.level.dcsEnabled?n.targetFloor:void 0;e.push({floor:t,direction:r,waitSec:Number(a.toFixed(1)),waitingCount:i.length,targetFloor:o,isVip:i.some(e=>e.isVip),canServeCarIds:this.cars.filter(e=>e.status!==`CODE_BLUE`&&e.status!==`MAINTENANCE`&&e.servedSet.has(t)&&(r===`UP`?e.spec.servedFloors[e.spec.servedFloors.length-1]>t:e.spec.servedFloors[0]<t)&&(!o||e.servedSet.has(o))).map(e=>e.spec.id)})}}}for(let t of this.ghostCalls)e.some(e=>e.floor===t.floor&&e.direction===t.direction)||e.push({floor:t.floor,direction:t.direction,waitSec:Number(Math.max(0,this.elapsedSec-t.createdSec).toFixed(1)),waitingCount:1,isVip:!1,canServeCarIds:this.cars.filter(e=>e.status!==`CODE_BLUE`&&e.status!==`MAINTENANCE`&&e.servedSet.has(t.floor)).map(e=>e.spec.id)});let t=this.cars.filter(e=>e.status===`NORMAL`&&Math.abs(e.accelMps2)>.1&&Math.abs(e.velocityMps)<e.spec.maxSpeedMps-.05).length;return{floors:this.level.floors,elapsedSec:Math.floor(this.elapsedSec),clockSec:Math.floor(this.level.startClockSec+this.elapsedSec),durationSec:this.level.durationSec,dcsEnabled:this.level.dcsEnabled,powerCapMaxAccelCars:this.level.powerCapMaxAccelCars??null,acceleratingCars:t,skyLobbyFloor:this.level.skyLobbyFloor??null,vipFloor:this.level.sla.vipFloor??null,cars:this.cars.map(e=>this.buildCarHandle(e)),calls:e,activeEvents:this.getActiveEvents().map(e=>({type:e.type,carId:e.carId,floor:e.floor,label:e.label})),state:this.userState}}invokeHook(e,...t){if(!this.controller||this.telemetry.error)return;let n=this.controller[e];if(!n)return;let r=performance.now();try{n(...t);let i=Math.round((performance.now()-r)*1e3);this.telemetry.lastHook=e,this.telemetry.lastExecUs=i,this.telemetry.totalCalls++}catch(t){let n=t instanceof Error?t.message:String(t),r=null;if(t instanceof Error&&t.stack){let e=t.stack.match(/<anonymous>:(\d+):/);e&&(r=Math.max(1,parseInt(e[1],10)-3))}this.telemetry.error=`RUNTIME FAULT in ${e}: ${n}`,this.telemetry.errorLine=r,this.pushLog(`ERROR`,this.telemetry.error)}}stepSecond(){if(this.isCompleted())return;let e=Math.floor(this.elapsedSec)+1;for(this.updateSpecialEvents();this.scheduleCursor<this.schedule.length&&this.schedule[this.scheduleCursor].spawnSec<=e;){let e=this.schedule[this.scheduleCursor++];this.spawnPassenger(e)}this.ghostCalls=this.ghostCalls.filter(e=>this.elapsedSec<e.expireSec);for(let e=0;e<4;e++)this.elapsedSec+=r,this.stepPhysics(r);this.elapsedSec=e,this.checkWaitAndAbandonments();let t=this.buildBuildingHandle();this.invokeHook(`onTick`,t);for(let e of this.cars){let t=e.status===`NORMAL`&&e.stopQueue.length===0&&e.doorState===`CLOSED`&&Math.abs(e.velocityMps)<.01;if(t&&!e.idleNotified){e.idleNotified=!0;let t=this.buildBuildingHandle(),n=t.cars[e.spec.id];this.invokeHook(`onCarIdle`,n,t)}else t||(e.idleNotified=!1)}(this.elapsedSec%2==0||this.elapsedSec<=5)&&this.recordSpaceTimeSample(),this.evaluateSLA()}updateSpecialEvents(){let e=this.getActiveEvents(),t=/* @__PURE__ */ new Map,n=/* @__PURE__ */ new Set;for(let r of e){let e=`${r.type}-${r.startSec}`;this.announcedEvents.has(e)||(this.announcedEvents.add(e),this.pushLog(`EVENT`,r.label,r.carId,r.floor)),r.type===`CODE_BLUE`&&r.carId!==void 0&&t.set(r.carId,r.floor??1),r.type===`MAINTENANCE`&&r.carId!==void 0&&n.add(r.carId)}for(let e of this.cars)if(t.has(e.spec.id)){let n=t.get(e.spec.id);e.status!==`CODE_BLUE`&&(e.status=`CODE_BLUE`,e.statusNote=`LOCKED -> F${n}`,e.stopQueue=[n])}else n.has(e.spec.id)?e.status!==`MAINTENANCE`&&(e.status=`MAINTENANCE`,e.statusNote=`OFFLINE / INSPECTION`,e.stopQueue=Array.from(new Set(e.passengers.map(e=>e.targetFloor)))):(e.status===`CODE_BLUE`||e.status===`MAINTENANCE`)&&(e.status=`NORMAL`,e.statusNote=void 0,e.stopQueue=Array.from(new Set(e.passengers.map(e=>e.targetFloor))),e.idleNotified=!1,this.pushLog(`INFO`,`${e.spec.name} RETURNED TO SERVICE`,e.spec.id))}spawnPassenger(e){let t=e.targetFloor>e.originFloor?`UP`:`DOWN`,n={id:e.id,originFloor:e.originFloor,targetFloor:e.targetFloor,finalTargetFloor:e.finalTargetFloor,spawnSec:e.spawnSec,legSpawnSec:this.elapsedSec,abandonSec:e.abandonSec,weightKg:e.weightKg,direction:t,isVip:e.isVip},r=this.waitingByFloor.get(e.originFloor);r.push(n);for(let r of this.cars)r.status===`NORMAL`&&r.doorState===`CLOSING`&&r.doorSensorRetriggers<2&&this.getFloorFromPos(r.positionM)===e.originFloor&&r.servedSet.has(e.targetFloor)&&(r.direction===t||r.direction===`IDLE`||r.passengers.length===0)&&r.passengers.reduce((e,t)=>e+t.weightKg,0)+n.weightKg<=r.spec.maxLoadKg&&(r.doorState=`OPENING`,r.doorTimer=r.spec.doorOpenSec*(1-r.doorProgress),r.doorSensorRetriggers++);if(e.doublePressGhost&&e.originFloor>1&&e.originFloor<this.level.floors){let n=t===`UP`?`DOWN`:`UP`;this.ghostCalls.push({floor:e.originFloor,direction:n,createdSec:this.elapsedSec,expireSec:this.elapsedSec+42})}let i=this.buildBuildingHandle(),a={floor:e.originFloor,direction:t,timestamp:Math.floor(this.elapsedSec),targetFloor:this.level.dcsEnabled?e.targetFloor:void 0,isVip:e.isVip,waitingCount:r.length};if(this.invokeHook(`onHallCall`,a,i),e.doublePressGhost&&e.originFloor>1&&e.originFloor<this.level.floors){let n=t===`UP`?`DOWN`:`UP`;this.invokeHook(`onHallCall`,{floor:e.originFloor,direction:n,timestamp:Math.floor(this.elapsedSec),isVip:!1,waitingCount:1},this.buildBuildingHandle())}}stepPhysics(e){let t=0,n=this.level.powerCapMaxAccelCars??999,r=[...this.cars].sort((e,t)=>e.status===`CODE_BLUE`?-1:t.status===`CODE_BLUE`?1:t.passengers.length-e.passengers.length);for(let i of r){let r=i.passengers.reduce((e,t)=>e+t.weightKg,0),a=this.getFloorFromPos(i.positionM);if(i.doorState===`OPENING`){if(i.velocityMps=0,i.accelMps2=0,i.doorTimer-=e,i.doorProgress=Math.min(1,1-Math.max(0,i.doorTimer)/i.spec.doorOpenSec),i.powerKw=.65,i.energyKwh+=i.powerKw*e/3600,i.doorTimer<=0){i.doorState=`OPEN`,i.doorProgress=1;let e=this.exchangePassengers(i,a);i.doorTimer=i.spec.doorDwellSec+e*i.spec.boardingSecPerPax}continue}if(i.doorState===`OPEN`){i.velocityMps=0,i.accelMps2=0;let t=this.boardWaitingPassengers(i,a);t>0&&(i.doorTimer+=t*i.spec.boardingSecPerPax),i.doorTimer-=e,i.powerKw=.45,i.energyKwh+=i.powerKw*e/3600,i.doorTimer<=0&&(i.doorState=`CLOSING`,i.doorTimer=i.spec.doorOpenSec);continue}if(i.doorState===`CLOSING`){i.velocityMps=0,i.accelMps2=0,i.doorTimer-=e,i.doorProgress=Math.max(0,i.doorTimer/i.spec.doorOpenSec),i.powerKw=.65,i.energyKwh+=i.powerKw*e/3600,i.doorTimer<=0&&(i.doorState=`CLOSED`,i.doorProgress=0,i.doorSensorRetriggers=0,i.departingFloor=i.stopQueue.length>0?a:null);continue}if(i.status===`MAINTENANCE`&&i.stopQueue.length===0){i.velocityMps=0,i.accelMps2=0,i.direction=`IDLE`,i.powerKw=.1,i.energyKwh+=i.powerKw*e/3600;continue}if(i.stopQueue.length===0){i.departingFloor=null,i.velocityMps=0,i.accelMps2=0,i.direction=`IDLE`,i.powerKw=.35,i.energyKwh+=i.powerKw*e/3600,i.status===`NORMAL`&&this.waitingByFloor.get(a).some(e=>i.servedSet.has(e.targetFloor)&&(e.assignedCarId===void 0||e.assignedCarId===i.spec.id))&&(i.doorState=`OPENING`,i.doorTimer=i.spec.doorOpenSec,i.doorSensorRetriggers=0);continue}let o=i.stopQueue[0],s=(o-1)*this.level.floorHeightM,c=s-i.positionM,l=Math.abs(c),u=c>=0?1:-1;if(l<.08&&Math.abs(i.velocityMps)<.45){i.positionM=s,i.velocityMps=0,i.accelMps2=0,i.stopQueue.shift();let e=i.passengers.some(e=>e.targetFloor===o),t=this.waitingByFloor.get(o).some(e=>i.servedSet.has(e.targetFloor)&&(e.assignedCarId===void 0||e.assignedCarId===i.spec.id)),n=i.repositioningTarget===o&&!e&&!t;if(i.repositioningTarget=null,this.ghostCalls=this.ghostCalls.filter(e=>e.floor!==o),i.status===`CODE_BLUE`?i.direction=`IDLE`:n||(i.doorState=`OPENING`,i.doorTimer=i.spec.doorOpenSec,i.doorSensorRetriggers=0),this.controller?.onFloorArrival){let e=this.buildBuildingHandle();this.invokeHook(`onFloorArrival`,e.cars[i.spec.id],o,e)}continue}let d=i.velocityMps,f=i.spec.accelMps2,p=i.spec.maxSpeedMps,m=d*d/(2*f),h=0;if(d!==0&&Math.sign(d)!==u||l<=m+.12)h=(d===0?u:-Math.sign(d))*Math.min(f,Math.max(.4,d*d/Math.max(.1,2*l)));else if(Math.abs(d)<p){if(i.status!==`CODE_BLUE`&&t>=n){if(Math.abs(d)<.05){i.status=`POWER_THROTTLED`,i.statusNote=`BROWNOUT WAIT`,i.accelMps2=0,i.powerKw=.35,i.energyKwh+=i.powerKw*e/3600;continue}h=0}else i.status===`POWER_THROTTLED`&&(i.status=`NORMAL`,i.statusNote=void 0),t++,h=u*f}else i.status===`POWER_THROTTLED`&&(i.status=`NORMAL`,i.statusNote=void 0),h=0;let g=d+h*e;Math.abs(g)>p&&(g=Math.sign(g)*p);let _=i.positionM+.5*(d+g)*e;(c>0&&_>s||c<0&&_<s)&&(_=s,g=0),i.positionM=Math.max(0,Math.min((this.level.floors-1)*this.level.floorHeightM,_)),i.departingFloor!==null&&Math.abs(i.positionM-(i.departingFloor-1)*this.level.floorHeightM)>.6&&(i.departingFloor=null),i.velocityMps=g,i.accelMps2=h,i.direction=Math.abs(g)>.01?g>0?`UP`:`DOWN`:u>0?`UP`:`DOWN`;let v=r-i.spec.maxLoadKg*.5,y=1100+r,b=.82,x=v*9.81*g/1e3,S=x>=0?x/b:x*.3,C=y*Math.abs(h)*Math.max(.5,Math.abs(g))/1e3/b,w=.45+.32*Math.abs(g);if(i.powerKw=Math.max(.35,S+C+w),i.energyKwh+=i.powerKw*e/3600,i.status===`NORMAL`&&!i.fullCarBypass&&!i.repositioningTarget){let e=this.getFloorFromPos(i.positionM);e!==o&&i.servedSet.has(e)&&Math.abs(i.positionM-(e-1)*this.level.floorHeightM)<.25&&!i.stopQueue.includes(e)&&this.waitingByFloor.get(e).some(e=>e.direction===i.direction&&i.servedSet.has(e.targetFloor))&&r+75<=i.spec.maxLoadKg&&i.stopQueue.unshift(e)}}}exchangePassengers(e,t){let n=0,r=[];for(let i of e.passengers)if(i.targetFloor===t){if(n++,i.finalTargetFloor!==t){let e=i.finalTargetFloor>t?`UP`:`DOWN`,n={...i,originFloor:t,targetFloor:i.finalTargetFloor,legSpawnSec:this.elapsedSec,direction:e,assignedCarId:void 0};this.waitingByFloor.get(t).push(n),this.invokeHook(`onHallCall`,{floor:t,direction:e,timestamp:Math.floor(this.elapsedSec),targetFloor:this.level.dcsEnabled?n.targetFloor:void 0,isVip:n.isVip,waitingCount:this.waitingByFloor.get(t).length},this.buildBuildingHandle())}else this.deliveredPax++}else r.push(i);return e.passengers=r,n+=this.boardWaitingPassengers(e,t)}boardWaitingPassengers(e,t){if(e.status===`CODE_BLUE`||e.status===`MAINTENANCE`)return 0;let n=this.waitingByFloor.get(t);if(n.length===0)return 0;let r=0,i=e.passengers.reduce((e,t)=>e+t.weightKg,0),a=e.stopQueue.find(e=>e!==t),o=`IDLE`;if(e.passengers.length===0){let r=a===void 0?`IDLE`:a>t?`UP`:`DOWN`;o=r!==`IDLE`&&n.some(t=>t.direction===r&&e.servedSet.has(t.targetFloor)&&(t.assignedCarId===void 0||t.assignedCarId===e.spec.id))?r:`IDLE`}else if(a!==void 0)o=a>t?`UP`:`DOWN`;else{let n=e.passengers.some(e=>e.targetFloor>t),r=e.passengers.some(e=>e.targetFloor<t);o=n&&!r?`UP`:r&&!n?`DOWN`:e.direction}let s=[];for(let a of n){let n=e.servedSet.has(a.targetFloor),c=a.assignedCarId===void 0||a.assignedCarId===e.spec.id,l=o===`IDLE`||a.direction===o,u=i+a.weightKg<=e.spec.maxLoadKg;if(n&&c&&l&&u){o===`IDLE`&&(o=a.direction),e.passengers.push(a),i+=a.weightKg,r++;let n=Math.max(0,this.elapsedSec-a.legSpawnSec);this.totalWaitSum+=n,n>this.maxWaitSec&&(this.maxWaitSec=n),a.isVip&&n>this.vipMaxWaitSec&&(this.vipMaxWaitSec=n),this.floorDelivered.set(t,(this.floorDelivered.get(t)??0)+1),this.floorWaitSum.set(t,(this.floorWaitSum.get(t)??0)+n),this.floorMaxWait.set(t,Math.max(this.floorMaxWait.get(t)??0,n)),e.stopQueue.includes(a.targetFloor)||e.stopQueue.push(a.targetFloor)}else s.push(a)}if(this.waitingByFloor.set(t,s),r>0&&e.stopQueue.length>1){let n=t,r=o===`DOWN`?-1:1,i=e.stopQueue.filter(e=>r>0?e>n:e<n).sort((e,t)=>r>0?e-t:t-e),a=e.stopQueue.filter(e=>r>0?e<n:e>n).sort((e,t)=>r>0?t-e:e-t);e.stopQueue=[...i,...a]}return r}checkWaitAndAbandonments(){for(let e=1;e<=this.level.floors;e++){let t=this.waitingByFloor.get(e);if(t.length===0)continue;let n=[];for(let r of t){let t=this.elapsedSec-r.legSpawnSec;t>this.maxWaitSec&&(this.maxWaitSec=t),r.isVip&&t>this.vipMaxWaitSec&&(this.vipMaxWaitSec=t),this.floorMaxWait.set(e,Math.max(this.floorMaxWait.get(e)??0,t)),t>=r.abandonSec?(this.abandonedPax++,this.pushLog(`WARN`,`PAX ABANDONED QUEUE on F${e} after ${Math.round(t)}s`,void 0,e)):n.push(r)}this.waitingByFloor.set(e,n)}}evaluateSLA(){if(this.slaViolated)return;let e=this.level.sla,t=this.deliveredPax+this.abandonedPax>0?this.totalWaitSum/Math.max(1,this.deliveredPax):0;this.abandonedPax>e.maxAbandoned?(this.slaViolated=!0,this.slaViolationReason=`ABANDONED PAX (${this.abandonedPax} > ${e.maxAbandoned})`,this.slaViolationSec=Math.floor(this.elapsedSec),this.pushLog(`ERROR`,`SLA BREACH: ${this.slaViolationReason}`)):this.maxWaitSec>e.maxWaitSec?(this.slaViolated=!0,this.slaViolationReason=`MAX WAIT EXCEEDED (${Math.round(this.maxWaitSec)}s > ${e.maxWaitSec}s)`,this.slaViolationSec=Math.floor(this.elapsedSec),this.pushLog(`ERROR`,`SLA BREACH: ${this.slaViolationReason}`)):e.vipMaxWaitSec!==void 0&&this.vipMaxWaitSec>e.vipMaxWaitSec?(this.slaViolated=!0,this.slaViolationReason=`VIP F${e.vipFloor} SLA BREACH (${Math.round(this.vipMaxWaitSec)}s > ${e.vipMaxWaitSec}s)`,this.slaViolationSec=Math.floor(this.elapsedSec),this.pushLog(`ERROR`,`SLA BREACH: ${this.slaViolationReason}`)):this.isCompleted()&&t>e.maxAvgWaitSec&&(this.slaViolated=!0,this.slaViolationReason=`AVG WAIT EXCEEDED (${t.toFixed(1)}s > ${e.maxAvgWaitSec}s)`,this.slaViolationSec=Math.floor(this.elapsedSec),this.pushLog(`ERROR`,`SLA BREACH: ${this.slaViolationReason}`))}recordSpaceTimeSample(){this.spaceTimeHistory.push({t:Math.floor(this.elapsedSec),cars:this.cars.map(e=>({id:e.spec.id,floor:Number(this.getFloorFloat(e.positionM).toFixed(2)),empty:e.passengers.length===0,doorOpen:e.doorState!==`CLOSED`}))}),this.spaceTimeHistory.length>750&&this.spaceTimeHistory.shift()}getMetrics(){let e=0;for(let t of this.waitingByFloor.values())e+=t.length;let t=this.cars.reduce((e,t)=>e+t.passengers.length,0),n=this.cars.reduce((e,t)=>e+t.energyKwh,0),r=this.cars.reduce((e,t)=>e+t.powerKw,0),i=this.cars.filter(e=>e.status===`NORMAL`&&Math.abs(e.accelMps2)>.1).length,a=this.deliveredPax>0?this.totalWaitSum/this.deliveredPax:0;return{elapsedSec:Math.floor(this.elapsedSec),clockSec:Math.floor(this.level.startClockSec+this.elapsedSec),deliveredPax:this.deliveredPax,waitingPax:e,inTransitPax:t,abandonedPax:this.abandonedPax,avgWaitSec:Number(a.toFixed(1)),maxWaitSec:Number(this.maxWaitSec.toFixed(1)),vipMaxWaitSec:Number(this.vipMaxWaitSec.toFixed(1)),totalEnergyKwh:Number(n.toFixed(3)),currentPowerKw:Number(r.toFixed(1)),acceleratingCars:i,slaViolated:this.slaViolated,slaViolationReason:this.slaViolationReason,slaViolationSec:this.slaViolationSec,completed:this.isCompleted()}}getSnapshot(){let e=this.cars.map(e=>({id:e.spec.id,name:e.spec.name,positionM:e.positionM,floorFloat:this.getFloorFloat(e.positionM),currentFloor:this.getFloorFromPos(e.positionM),velocityMps:Number(e.velocityMps.toFixed(2)),accelMps2:Number(e.accelMps2.toFixed(2)),direction:e.direction,doorState:e.doorState,doorProgress:e.doorProgress,doorSensorRetriggers:e.doorSensorRetriggers,loadKg:e.passengers.reduce((e,t)=>e+t.weightKg,0),maxLoadKg:e.spec.maxLoadKg,passengerCount:e.passengers.length,passengerTargets:e.passengers.map(e=>e.targetFloor),stopQueue:[...e.stopQueue],servedFloors:e.spec.servedFloors,powerKw:Number(e.powerKw.toFixed(1)),energyKwh:Number(e.energyKwh.toFixed(3)),status:e.status,statusNote:e.statusNote,isExpress:e.spec.isExpress})),t=[],n=[];for(let e=1;e<=this.level.floors;e++){let r=this.waitingByFloor.get(e),i=this.ghostCalls.filter(t=>t.floor===e),a=i.some(e=>e.direction===`UP`),o=i.some(e=>e.direction===`DOWN`),s=0,c=0,l=0,u=!1,d=r.map(e=>{let t=Math.max(0,this.elapsedSec-e.legSpawnSec);return t>l&&(l=t),e.isVip&&(u=!0),e.direction===`UP`?(a=!0,t>s&&(s=t)):(o=!0,t>c&&(c=t)),{id:e.id,originFloor:e.originFloor,targetFloor:e.targetFloor,finalTargetFloor:e.finalTargetFloor,spawnSec:e.spawnSec,waitSec:Number(t.toFixed(1)),abandonSec:e.abandonSec,weightKg:e.weightKg,direction:e.direction,isVip:e.isVip,assignedCarId:e.assignedCarId}});t.push({floor:e,upActive:a,downActive:o,upWaitSec:Number(s.toFixed(1)),downWaitSec:Number(c.toFixed(1)),waitingCount:r.length,maxWaitSec:Number(l.toFixed(1)),hasVip:u,waiting:d});let f=this.floorDelivered.get(e)??0,p=this.floorWaitSum.get(e)??0,m=this.floorMaxWait.get(e)??0;n.push({floor:e,delivered:f,avgWaitSec:f>0?Number((p/f).toFixed(1)):0,maxWaitSec:Number(m.toFixed(1)),currentWaiting:r.length})}let r=this.getActiveEvents(),i=r.length>0?r.map(e=>e.label).join(`  //  `):null;return{levelId:this.level.id,seed:this.seed,passIndex:this.passIndex,metrics:this.getMetrics(),cars:e,floors:t,floorStats:n,spaceTimeHistory:[...this.spaceTimeHistory],logs:[...this.logs],telemetry:{...this.telemetry},activeEventBanner:i}}};let o=null;self.onmessage=e=>{let t=e.data;if(t.type===`INIT`){let e=t.mode===`layman`?{mode:`layman`,policy:t.policy}:{mode:`engineer`,code:t.code};o=new a(t.level,t.seed,t.passIndex,e);let n={type:`SNAPSHOT`,reqId:t.reqId,snapshot:o.getSnapshot()};self.postMessage(n)}else if(t.type===`STEP`){if(!o)return;let e=Math.max(1,Math.min(2e3,t.seconds));for(let n=0;n<e&&!(o.isCompleted()||(o.stepSecond(),t.stopOnViolation&&o.getMetrics().slaViolated));n++);let n={type:`SNAPSHOT`,reqId:t.reqId,snapshot:o.getSnapshot()};self.postMessage(n)}else if(t.type===`VERIFY_ALL`){let e=t.mode===`layman`?{mode:`layman`,policy:t.policy}:{mode:`engineer`,code:t.code},n=[t.level.nominalSeed,...t.level.stressSeeds],r=[`PASS 1 // NOMINAL SCHEDULE`,`PASS 2 // STRESS SEED A`,`PASS 3 // STRESS SEED B`,`PASS 4 // STRESS SEED C`],i=[],o;for(let s=0;s<n.length;s++){let c=new a(t.level,n[s],s,e),l=t.level.durationSec+60;for(;!c.isCompleted()&&l-->0;)c.stepSecond();let u=c.getSnapshot(),d=u.metrics,f=!d.slaViolated&&!u.telemetry.error,p=u.telemetry.error??d.slaViolationReason;f&&d.avgWaitSec>t.level.sla.maxAvgWaitSec&&(f=!1,p=`AVG WAIT ${d.avgWaitSec.toFixed(1)}s > ${t.level.sla.maxAvgWaitSec}s`),u.telemetry.error&&!o&&(o=u.telemetry.error),i.push({passIndex:s,label:r[s],seed:n[s],passed:f,failureReason:p,metrics:d})}let s=i.every(e=>e.passed),c=Number((i.reduce((e,t)=>e+t.metrics.avgWaitSec,0)/i.length).toFixed(1)),l=Number(Math.max(...i.map(e=>e.metrics.maxWaitSec)).toFixed(1)),u=Number((i.reduce((e,t)=>e+t.metrics.totalEnergyKwh,0)/i.length).toFixed(3)),d={levelId:t.level.id,mode:t.mode,allPassed:s,passes:i,avgWaitSec:c,peakMaxWaitSec:l,avgEnergyKwh:u,error:o},f={type:`VERIFY_RESULT`,reqId:t.reqId,summary:d};self.postMessage(f)}};