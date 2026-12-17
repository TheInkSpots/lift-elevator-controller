import React, { useState } from 'react';
import { Printer, Search } from 'lucide-react';

interface ManualSection {
  id: string;
  title: string;
  keywords: string;
  body: string;
}

const SECTIONS: ManualSection[] = [
  {
    id: 'algos',
    title: '01 // SCHEDULING ALGORITHMS (DISK & ELEVATOR THEORY)',
    keywords: 'fcfs nearest scan look cscan starvation bunching',
    body: `FCFS (First-Come, First-Served):
  Answers hall calls strictly in arrival timestamp order. Fair on paper,
  catastrophic in practice—causes constant full-shaft reversals and extreme kWh burn.

NEAREST (Shortest Seek Time First):
  Dispatches the closest floor next. Minimizes short-term travel distance,
  but causes severe STARVATION for low-traffic edge floors (e.g. Penthouse or middle floors).

SCAN (Classic Elevator Algorithm):
  Sweeps continuously from bottom to top and top to bottom, serving all calls
  in travel direction. Eliminates starvation and cuts reversals, though empty
  cars still travel to shaft endpoints.

LOOK (Optimized Elevator Algorithm):
  Like SCAN, but reverses immediately once no further stops or calls exist
  ahead in the current direction. Strong default for mixed traffic.

C-SCAN (Circular SCAN):
  Serves calls strictly in the upward sweep, then returns rapidly to bottom.
  Delivers uniform wait variance on heavy up-peak towers.`,
  },
  {
    id: 'physics',
    title: '02 // KINEMATICS, DOORS & COUNTERWEIGHT POWER MODEL',
    keywords: 'kinematics acceleration speed jerk counterweight kwh power energy doors infrared',
    body: `TRACTION KINEMATICS:
  - Standard Floor Height: 3.5 m (4.0 m in Freight Logistics)
  - Stopping Distance:     d_stop = v² / (2 · a_max)
  - Because acceleration (1.2 m/s²) and door cycles take fixed overhead,
    frequent 1-floor hops waste disproportionate time and traction energy.

COUNTERWEIGHT ENERGY MODEL (kWh):
  - Every elevator counterweight is balanced at 50% of maxLoadKg.
  - Net Unbalanced Mass:   m_net = loadKg - (0.5 · maxLoadKg)
  - Gravitational Power:   P_grav = (m_net · 9.81 · v) / 0.82
    (30% regenerative braking recovery when gravity assists motion!)
  - Key Insight: Moving a HALF-FULL car consumes dramatically LESS energy
    than moving an EMPTY car or an OVERLOADED car!

DOOR MECHANICS & INFRARED RE-TRIGGER:
  - Cycle: CLOSED -> OPENING -> OPEN (dwell + boardingSecPerPax × pax) -> CLOSING -> CLOSED.
  - If a compatible passenger arrives while doors are CLOSING, the infrared
    curtain re-triggers the door (up to 2x per stop), adding delay.`,
  },
  {
    id: 'hazards',
    title: '03 // BUILDING HAZARDS & SPECIAL TOPOLOGIES',
    keywords: 'dcs sky lobby code blue brownout maintenance ghost adversarial vip',
    body: `DESTINATION CONTROL SYSTEM (DCS — Contracts 3-3, 4-4):
  Passengers enter their destination on a lobby keypad. Every call object
  exposes call.targetFloor BEFORE boarding. Group passengers heading to
  neighboring floors into the same car (using car.assignCall(floor, targetFloor))
  to cut stops per trip by 40%+.

SKY LOBBY TRANSFERS (Contracts 3-2, 4-4):
  Express shuttles connect Floor 1 <-> Sky Lobby nonstop at 7.5–9.0 m/s.
  Passengers whose final floor is unreachable directly alight at the Sky Lobby
  and automatically spawn a second-leg hall call there.

BROWNOUT POWER CAP (Contract 3-4):
  Substation limits simultaneous accelerating motors (e.g., max 2 cars).
  Additional launching cars stall in POWER_THROTTLED. Avoid wasteful empty
  repositioning runs and stagger departures.

CODE BLUE / MAINTENANCE (Contracts 3-1, 4-1, 4-4):
  Affected cars enter status 'CODE_BLUE' or 'MAINTENANCE'. Always filter
  building.cars by c.status === 'NORMAL' and never hard-zone floors exclusively
  to a single shaft without fallback.

ADVERSARIAL DOUBLE-PRESS (Contract 4-2):
  Impatient guests press BOTH UP and DOWN buttons, spawning ghost calls.`,
  },
  {
    id: 'api',
    title: '04 // MODE 2 CONTROLLER API REFERENCE (JAVASCRIPT)',
    keywords: 'api onHallCall onCarIdle onFloorArrival onTick building car queueStop setQueue watchdog',
    body: `EXPORTED HOOKS:
  export function onHallCall(call, building)
    Fired when a passenger presses a hall button (or transfers at Sky Lobby).
    call = { floor, direction ('UP'|'DOWN'), timestamp, targetFloor?, isVip, waitingCount }

  export function onCarIdle(car, building)
    Fired once when a car becomes idle with an empty stop queue.

  export function onFloorArrival(car, floor, building)
    Optional. Fired whenever a car reaches a queued stop floor.

  export function onTick(building)
    Optional. Fired once per simulated second (ideal for anti-starvation sweeps
    and adaptive regime detection).

CAR HANDLE METHODS & PROPERTIES:
  car.id, car.name, car.currentFloor, car.floorFloat, car.velocityMps,
  car.direction ('UP'|'DOWN'|'IDLE'), car.doorState, car.loadKg, car.maxLoadKg,
  car.loadRatio (0..1), car.passengerCount, car.passengerTargets (number[]),
  car.stopQueue (number[]), car.servedFloors (number[]), car.status,
  car.isIdle, car.isFull, car.isExpress, car.energyKwh
  car.canServe(floor)               -> boolean
  car.queueStop(floor, urgent?)     -> appends stop (or prepends if urgent=true)
  car.setQueue(floors[])            -> replaces stop queue (preserves boarded pax stops)
  car.moveTo(floor)                 -> repositions idle car without opening doors
  car.setBypass(enabled)            -> skips opportunistic intermediate hall calls
  car.assignCall(floor, target?)    -> binds waiting DCS passenger to this car

BUILDING OBJECT:
  building.floors, building.elapsedSec, building.clockSec, building.durationSec,
  building.dcsEnabled, building.powerCapMaxAccelCars, building.acceleratingCars,
  building.skyLobbyFloor, building.vipFloor, building.cars, building.calls,
  building.activeEvents, building.state (persistent scratchpad object across ticks)

WATCHDOG SANDBOX:
  Code runs inside an isolated Web Worker. Infinite loops are automatically
  halted and reported as CONTROLLER WATCHDOG FAULT.`,
  },
];

export const ManualView: React.FC = () => {
  const [query, setQuery] = useState('');

  const filtered = SECTIONS.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.title.toLowerCase().includes(q) ||
      s.keywords.toLowerCase().includes(q) ||
      s.body.toLowerCase().includes(q)
    );
  });

  const openPrintableManual = () => {
    const win = window.open('', '_blank', 'width=860,height=900');
    if (!win) return;
    const html = `<!doctype html>
<html>
<head>
  <title>SHAFT-90 // VERTI-CORP TECHNICAL REFERENCE MANUAL (REV 1994.4)</title>
  <style>
    body { font-family: "Courier New", monospace; color: #111; max-width: 780px; margin: 28px auto; padding: 0 20px; line-height: 1.5; }
    h1 { border-bottom: 3px solid #111; padding-bottom: 8px; letter-spacing: 2px; }
    h2 { background: #111; color: #ffb000; padding: 6px 10px; margin-top: 24px; font-size: 14px; }
    pre { white-space: pre-wrap; background: #f4f5f7; border: 1px solid #ccc; padding: 12px; font-size: 12px; }
    .meta { font-size: 11px; color: #444; margin-bottom: 16px; }
    @media print { button { display: none; } }
  </style>
</head>
<body>
  <button onclick="window.print()" style="float:right;padding:8px 14px;font-family:monospace;font-weight:bold;cursor:pointer;">PRINT / SAVE AS PDF</button>
  <h1>SHAFT-90 TECHNICAL REFERENCE BINDER</h1>
  <div class="meta">VERTI-CORP VERTICAL TRANSPORTATION SYSTEMS // DOCUMENT ID: VC-S90-1994 // FOR AUTHORIZED DISPATCH ENGINEERS</div>
  ${SECTIONS.map((s) => `<h2>${s.title}</h2><pre>${s.body.replace(/</g, '&lt;')}</pre>`).join('')}
</body>
</html>`;
    win.document.write(html);
    win.document.close();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', padding: 10, gap: 10, minHeight: 0 }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <div
          style={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-mid)',
            padding: '4px 8px',
          }}
        >
          <Search size={13} color="var(--amber)" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search manual (e.g. counterweight, DCS, SCAN, onHallCall, brownout)..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 0,
              color: 'var(--text-main)',
              fontFamily: 'var(--font-mono)',
              fontSize: 11,
              outline: 'none',
            }}
          />
        </div>
        <button className="btn btn-amber" onClick={openPrintableManual}>
          <Printer size={12} /> PRINTABLE MANUAL (PDF)
        </button>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingRight: 4 }}>
        {filtered.map((sec) => (
          <div key={sec.id} className="console-section">
            <div className="console-label" style={{ color: 'var(--amber)', marginBottom: 6 }}>
              {sec.title}
            </div>
            <pre
              style={{
                margin: 0,
                whiteSpace: 'pre-wrap',
                fontFamily: 'var(--font-mono)',
                fontSize: 11,
                lineHeight: 1.55,
                color: '#c9d7e6',
              }}
            >
              {sec.body}
            </pre>
          </div>
        ))}
        {filtered.length === 0 && (
          <div style={{ color: 'var(--text-muted)', padding: 16 }}>No manual sections matched "{query}".</div>
        )}
      </div>
    </div>
  );
};
