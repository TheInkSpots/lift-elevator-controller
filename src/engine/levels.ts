import { LevelSpec, PolicyConfig, ShaftSpec, TimeBlockPolicy } from '../types/game';

function allFloors(n: number): number[] {
  return Array.from({ length: n }, (_, i) => i + 1);
}

function floorRange(min: number, max: number, includeLobby = true): number[] {
  const s = new Set<number>();
  if (includeLobby) s.add(1);
  for (let f = min; f <= max; f++) s.add(f);
  return Array.from(s).sort((a, b) => a - b);
}

function makeShafts(
  count: number,
  floors: number,
  opts?: Partial<Omit<ShaftSpec, 'id' | 'name' | 'servedFloors'>> & {
    servedFloorsFn?: (i: number) => number[];
    names?: string[];
  }
): ShaftSpec[] {
  const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'];
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    name: opts?.names?.[i] ?? `CAR-${letters[i] ?? i + 1}`,
    servedFloors: opts?.servedFloorsFn ? opts.servedFloorsFn(i) : allFloors(floors),
    maxSpeedMps: opts?.maxSpeedMps ?? (floors > 25 ? 4.2 : floors > 16 ? 3.2 : 2.4),
    accelMps2: opts?.accelMps2 ?? 1.2,
    maxLoadKg: opts?.maxLoadKg ?? 800,
    doorOpenSec: opts?.doorOpenSec ?? 1.8,
    doorDwellSec: opts?.doorDwellSec ?? 2.6,
    boardingSecPerPax: opts?.boardingSecPerPax ?? 0.9,
    startFloor: opts?.startFloor ?? 1,
  }));
}

export const CAMPAIGN_LEVELS: LevelSpec[] = [
  // ==================== ACT 1 ====================
  {
    id: '1-1',
    act: 1,
    index: 1,
    title: 'Walk-Up Retrofit',
    buildingType: 'Small Clinic',
    senderName: 'Dr. H. Mercer',
    senderRole: 'Facilities Lead, Mercer Outpatient Clinic',
    emailSubject: 'RE: Single-Car Controller Replacement (Urgent)',
    emailBody:
      'Welcome aboard, contractor. Our 1978 relay controller finally welded itself shut yesterday.\n\n' +
      'We only have ONE shaft serving 6 floors with steady patient traffic (1-2 pax/min). ' +
      'Right now the backup controller answers calls strictly in First-Come, First-Served order, causing the car to zigzag wildly between floors 1 and 6.\n\n' +
      'Configure a clean dispatch sweep (SCAN or LOOK) to keep wait times well under SLA.',
    coreConcept: 'FCFS vs. SCAN / LOOK basics',
    floors: 6,
    floorHeightM: 3.5,
    startClockSec: 9 * 3600,
    durationSec: 900,
    shafts: makeShafts(1, 6, { maxSpeedMps: 2.0, maxLoadKg: 750 }),
    sla: { maxWaitSec: 85, maxAvgWaitSec: 36, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 120,
    trafficProfile: 'clinic_steady',
    nominalSeed: 1011,
    stressSeeds: [1012, 1013, 1014],
    histogramBaselines: {
      layman: { avgWait: [19, 32], maxWait: [48, 78], energyKwh: [0.35, 0.72] },
      engineer: { avgWait: [16, 27], maxWait: [42, 68], energyKwh: [0.28, 0.58] },
    },
  },
  {
    id: '1-2',
    act: 1,
    index: 2,
    title: 'Twin Shafts',
    buildingType: 'Boutique Hotel',
    senderName: 'E. Vance',
    senderRole: 'Chief Engineer, Hotel Miramar',
    emailSubject: 'Both cars chasing the same hall button!',
    emailBody:
      'Our guests are complaining that Cars A and B show up at the same floor together like synchronized swimmers, leaving the rest of the 10-story hotel stranded.\n\n' +
      'We get steady inter-floor traffic plus morning checkout waves from guest floors down to Floor 1. ' +
      'Prevent duplicate dispatch and keep both shafts working opposite halves of the building.',
    coreConcept: 'Preventing two cars from answering the same call',
    floors: 10,
    floorHeightM: 3.5,
    startClockSec: 10 * 3600,
    durationSec: 960,
    shafts: makeShafts(2, 10, { maxSpeedMps: 2.4, maxLoadKg: 800 }),
    sla: { maxWaitSec: 85, maxAvgWaitSec: 34, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 120,
    trafficProfile: 'hotel_checkout',
    nominalSeed: 1021,
    stressSeeds: [1022, 1023, 1024],
    histogramBaselines: {
      layman: { avgWait: [18, 30], maxWait: [46, 76], energyKwh: [0.65, 1.35] },
      engineer: { avgWait: [14, 24], maxWait: [38, 65], energyKwh: [0.52, 1.05] },
    },
  },
  {
    id: '1-3',
    act: 1,
    index: 3,
    title: 'The Morning Rush',
    buildingType: 'Regional Office',
    senderName: 'M. Lindqvist',
    senderRole: 'Property Manager, Apex Regional Tower',
    emailSubject: '08:45 AM Lobby Gridlock — SLA Breach Warning',
    emailBody:
      'Between 08:45 and 09:15, 85% of our tenants pour into the Floor 1 lobby at once.\n\n' +
      'If your cars stay parked up on Floors 10-14 after dropping passengers off, the lobby queue overflows and tenants abandon the queue to take the fire stairs.\n\n' +
      'HINT: Enable Return-to-Lobby idle parking (or pre-stage empty cars back to Floor 1) and use Full-Car Bypass so packed cars do not stop for hall calls.',
    coreConcept: 'Lobby starvation & idle return-to-lobby',
    floors: 14,
    floorHeightM: 3.5,
    startClockSec: 8 * 3600 + 40 * 60,
    durationSec: 1020,
    shafts: makeShafts(3, 14, { maxSpeedMps: 2.8, maxLoadKg: 800 }),
    sla: { maxWaitSec: 95, maxAvgWaitSec: 38, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 115,
    trafficProfile: 'morning_up_peak',
    nominalSeed: 1031,
    stressSeeds: [1032, 1033, 1034],
    histogramBaselines: {
      layman: { avgWait: [22, 36], maxWait: [54, 88], energyKwh: [1.1, 2.2] },
      engineer: { avgWait: [17, 29], maxWait: [44, 75], energyKwh: [0.9, 1.8] },
    },
  },
  {
    id: '1-4',
    act: 1,
    index: 4,
    title: 'Lunch Crunch',
    buildingType: 'Tech Hub',
    senderName: 'K. Takahashi',
    senderRole: 'Ops Director, Foundry Tech Hub',
    emailSubject: 'Two-Way Peak Chaos at Floor 2 Cafeteria',
    emailBody:
      'Welcome to noon at the Tech Hub. Half the building (Floors 3-16) is heading DOWN to the Floor 2 Cafeteria while the first lunch wave is simultaneously heading UP from Floor 2 back to their desks.\n\n' +
      'Standard nearest-car dispatch causes severe elevator bunching and directional thrashing. Keep cars separated and watch the Space-Time Diagram for convoying!',
    coreConcept: 'Two-way peak, car bunching & directional thrashing',
    floors: 16,
    floorHeightM: 3.5,
    startClockSec: 12 * 3600,
    durationSec: 1080,
    shafts: makeShafts(3, 16, { maxSpeedMps: 3.0, maxLoadKg: 850 }),
    sla: { maxWaitSec: 100, maxAvgWaitSec: 40, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 120,
    trafficProfile: 'lunch_two_way',
    nominalSeed: 1041,
    stressSeeds: [1042, 1043, 1044],
    histogramBaselines: {
      layman: { avgWait: [24, 38], maxWait: [58, 94], energyKwh: [1.4, 2.7] },
      engineer: { avgWait: [18, 31], maxWait: [48, 82], energyKwh: [1.15, 2.1] },
    },
  },

  // ==================== ACT 2 ====================
  {
    id: '2-1',
    act: 2,
    index: 1,
    title: 'Dead Zones',
    buildingType: 'Mixed-Use Tower',
    senderName: 'R. Alvarez',
    senderRole: 'Building Superintendent, Meridian Plaza',
    emailSubject: 'Split Retail/Penthouse Demand — Zoning Needed',
    emailBody:
      'Meridian Plaza has bustling retail & clinics on Floors 1-5 and executive suites on Floors 16-20. Floors 6-15 are mostly dark archival storage with only occasional calls.\n\n' +
      'Without zoning, all 4 cars waste energy traversing the empty middle shaft. Use Zone Split brackets (Low-Rise vs. High-Rise) while keeping Anti-Starvation active for the occasional archivist on Floor 10.',
    coreConcept: 'Static zoning vs. dynamic demand',
    floors: 20,
    floorHeightM: 3.5,
    startClockSec: 10 * 3600 + 30 * 60,
    durationSec: 1080,
    shafts: makeShafts(4, 20, { maxSpeedMps: 3.5, maxLoadKg: 850 }),
    sla: { maxWaitSec: 95, maxAvgWaitSec: 36, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 120,
    trafficProfile: 'dead_zones',
    nominalSeed: 2011,
    stressSeeds: [2012, 2013, 2014],
    histogramBaselines: {
      layman: { avgWait: [20, 34], maxWait: [52, 88], energyKwh: [1.6, 3.2] },
      engineer: { avgWait: [15, 26], maxWait: [42, 74], energyKwh: [1.2, 2.4] },
    },
  },
  {
    id: '2-2',
    act: 2,
    index: 2,
    title: 'The Penthouse',
    buildingType: 'Luxury Condo',
    senderName: 'S. Beaumont',
    senderRole: 'HOA Board Chair, The Aurelia',
    emailSubject: 'CONTRACT CLAUSE 7B: Floor 24 VIP Response < 25s',
    emailBody:
      'Traffic volume at The Aurelia is moderate across 24 floors, but our Penthouse owner on Floor 24 negotiated an ironclad SLA: their hall call must NEVER wait longer than 25 seconds.\n\n' +
      'You must dedicate priority coverage or park a fast responder near the upper shaft without starving residents on Floors 1-23.',
    coreConcept: 'Priority queues without starving lower floors',
    floors: 24,
    floorHeightM: 3.5,
    startClockSec: 14 * 3600,
    durationSec: 1020,
    shafts: makeShafts(3, 24, { maxSpeedMps: 4.5, accelMps2: 1.4, maxLoadKg: 800 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 38, maxAbandoned: 0, vipFloor: 24, vipMaxWaitSec: 25 },
    dcsEnabled: false,
    defaultAbandonSec: 125,
    trafficProfile: 'penthouse_vip',
    nominalSeed: 2021,
    stressSeeds: [2022, 2023, 2024],
    histogramBaselines: {
      layman: { avgWait: [22, 36], maxWait: [56, 98], energyKwh: [1.4, 2.8] },
      engineer: { avgWait: [16, 28], maxWait: [46, 84], energyKwh: [1.05, 2.1] },
    },
  },
  {
    id: '2-3',
    act: 2,
    index: 3,
    title: 'Freight & Fragile',
    buildingType: 'Logistics Center',
    senderName: 'D. Kowalski',
    senderRole: 'Dock Supervisor, Harbor Freight Annex',
    emailSubject: 'Overweight Pallets & Slow Door Dwell',
    emailBody:
      'Our 12-floor logistics center moves heavy palletized cargo (350-450 kg per load) with slow hydraulic doors. A single car hits its 900 kg load limit with just TWO pallets!\n\n' +
      'If a loaded car keeps stopping at intermediate floors where nobody can board, throughput collapses. Full-Car Bypass is mandatory—and watch counterweight energy!',
    coreConcept: 'Capacity-aware dispatch & full-car bypass',
    floors: 12,
    floorHeightM: 4.0,
    startClockSec: 7 * 3600,
    durationSec: 1080,
    shafts: makeShafts(3, 12, {
      maxSpeedMps: 2.5,
      accelMps2: 1.0,
      maxLoadKg: 900,
      doorOpenSec: 2.4,
      doorDwellSec: 3.0,
      boardingSecPerPax: 1.6,
    }),
    sla: { maxWaitSec: 115, maxAvgWaitSec: 46, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 140,
    cargoMode: true,
    trafficProfile: 'freight_heavy',
    nominalSeed: 2031,
    stressSeeds: [2032, 2033, 2034],
    histogramBaselines: {
      layman: { avgWait: [28, 44], maxWait: [68, 108], energyKwh: [1.5, 3.0] },
      engineer: { avgWait: [22, 36], maxWait: [56, 92], energyKwh: [1.15, 2.3] },
    },
  },
  {
    id: '2-4',
    act: 2,
    index: 4,
    title: 'Shift Change',
    buildingType: 'Factory Annex',
    senderName: 'T. Okafor',
    senderRole: 'Plant Ops Manager, Krupp-Voss Assembly',
    emailSubject: 'Periodic Step-Waves Every 5 Minutes',
    emailBody:
      'Our assembly floors run synchronized shift bells. Every 5 minutes, massive bursts of workers hit the hall buttons within a 10-second window across Floors 1, 6, 12, and 18.\n\n' +
      'Between bells the shafts are quiet. Use that quiet window to spread or pre-stage cars at shift floors so the wave gets absorbed cleanly without abandonment.',
    coreConcept: 'Batching, pre-staging, and queue smoothing',
    floors: 18,
    floorHeightM: 3.5,
    startClockSec: 15 * 3600,
    durationSec: 1080,
    shafts: makeShafts(4, 18, { maxSpeedMps: 3.5, maxLoadKg: 1000 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 42, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 120,
    trafficProfile: 'shift_step_waves',
    specialEvents: [
      { type: 'SURGE', startSec: 120, durationSec: 25, label: 'SHIFT BELL #1' },
      { type: 'SURGE', startSec: 420, durationSec: 25, label: 'SHIFT BELL #2' },
      { type: 'SURGE', startSec: 720, durationSec: 25, label: 'SHIFT BELL #3' },
    ],
    nominalSeed: 2041,
    stressSeeds: [2042, 2043, 2044],
    histogramBaselines: {
      layman: { avgWait: [25, 40], maxWait: [62, 98], energyKwh: [1.9, 3.6] },
      engineer: { avgWait: [19, 32], maxWait: [50, 82], energyKwh: [1.45, 2.8] },
    },
  },

  // ==================== ACT 3 ====================
  {
    id: '3-1',
    act: 3,
    index: 1,
    title: 'St. Jude General',
    buildingType: 'Hospital',
    senderName: 'Dr. C. Morales',
    senderRole: 'Chief of Emergency Medicine, St. Jude General',
    emailSubject: 'CODE BLUE Lockout Integration Spec',
    emailBody:
      'Normal hospital visitors already stress our 4 shafts across 15 floors. Worse, whenever a CODE BLUE emergency triggers, Car A is immediately commandeered and locked out of general service for 90 seconds.\n\n' +
      'Your dispatch controller must instantly redistribute Car A\'s pending hall calls to Cars B-D without stalling or leaving patients waiting past SLA.',
    coreConcept: 'Dynamic reallocation under sudden capacity loss',
    floors: 15,
    floorHeightM: 3.6,
    startClockSec: 11 * 3600,
    durationSec: 1080,
    shafts: makeShafts(4, 15, { maxSpeedMps: 3.2, maxLoadKg: 1000 }),
    sla: { maxWaitSec: 95, maxAvgWaitSec: 38, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 125,
    trafficProfile: 'hospital_mixed',
    specialEvents: [
      { type: 'CODE_BLUE', startSec: 220, durationSec: 95, carId: 0, floor: 11, label: 'CODE BLUE // CAR-A LOCKED (F11)' },
      { type: 'CODE_BLUE', startSec: 640, durationSec: 95, carId: 0, floor: 7, label: 'CODE BLUE // CAR-A LOCKED (F7)' },
    ],
    nominalSeed: 3011,
    stressSeeds: [3012, 3013, 3014],
    histogramBaselines: {
      layman: { avgWait: [23, 36], maxWait: [56, 90], energyKwh: [1.6, 3.1] },
      engineer: { avgWait: [17, 29], maxWait: [46, 78], energyKwh: [1.25, 2.4] },
    },
  },
  {
    id: '3-2',
    act: 3,
    index: 2,
    title: 'Sky Lobby',
    buildingType: 'Supertall Tower',
    senderName: 'Y. Chen',
    senderRole: 'Chief Architect, Pacific Zenith Tower',
    emailSubject: '40-Floor Sky Lobby Transfer Synchronization',
    emailBody:
      'Welcome to your first supertall shaft topology. We have 6 cars across 40 floors:\n' +
      '- EXPRESS-1 & EXPRESS-2 run nonstop at 7.5 m/s between Floor 1 and the Floor 20 Sky Lobby.\n' +
      '- LOCAL-L1 & LOCAL-L2 serve Floors 1-20.\n' +
      '- LOCAL-H1 & LOCAL-H2 serve Floors 20-40.\n\n' +
      'Upper-tower commuters board Express at F1, disembark at F20, and transfer to High-Zone locals. Synchronize shuttle cycles so Floor 20 does not choke!',
    coreConcept: 'Multi-stage hub-and-spoke synchronization',
    floors: 40,
    floorHeightM: 3.5,
    startClockSec: 8 * 3600 + 30 * 60,
    durationSec: 1140,
    shafts: [
      {
        id: 0,
        name: 'EXP-1',
        servedFloors: [1, 20],
        maxSpeedMps: 7.5,
        accelMps2: 1.5,
        maxLoadKg: 1400,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.6,
        startFloor: 1,
        isExpress: true,
      },
      {
        id: 1,
        name: 'EXP-2',
        servedFloors: [1, 20],
        maxSpeedMps: 7.5,
        accelMps2: 1.5,
        maxLoadKg: 1400,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.6,
        startFloor: 20,
        isExpress: true,
      },
      {
        id: 2,
        name: 'LOC-L1',
        servedFloors: floorRange(1, 20, true),
        maxSpeedMps: 3.8,
        accelMps2: 1.2,
        maxLoadKg: 900,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.85,
        startFloor: 1,
      },
      {
        id: 3,
        name: 'LOC-L2',
        servedFloors: floorRange(1, 20, true),
        maxSpeedMps: 3.8,
        accelMps2: 1.2,
        maxLoadKg: 900,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.85,
        startFloor: 10,
      },
      {
        id: 4,
        name: 'LOC-H1',
        servedFloors: floorRange(20, 40, false),
        maxSpeedMps: 4.0,
        accelMps2: 1.2,
        maxLoadKg: 900,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.85,
        startFloor: 20,
      },
      {
        id: 5,
        name: 'LOC-H2',
        servedFloors: floorRange(20, 40, false),
        maxSpeedMps: 4.0,
        accelMps2: 1.2,
        maxLoadKg: 900,
        doorOpenSec: 1.8,
        doorDwellSec: 2.5,
        boardingSecPerPax: 0.85,
        startFloor: 30,
      },
    ],
    sla: { maxWaitSec: 110, maxAvgWaitSec: 44, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 135,
    skyLobbyFloor: 20,
    trafficProfile: 'sky_lobby_transfer',
    nominalSeed: 3021,
    stressSeeds: [3022, 3023, 3024],
    histogramBaselines: {
      layman: { avgWait: [26, 42], maxWait: [64, 104], energyKwh: [4.2, 8.2] },
      engineer: { avgWait: [20, 34], maxWait: [52, 88], energyKwh: [3.2, 6.4] },
    },
  },
  {
    id: '3-3',
    act: 3,
    index: 3,
    title: 'Destination Keypads',
    buildingType: 'Financial HQ',
    senderName: 'A. Sterling',
    senderRole: 'VP Infrastructure, Sterling-Bauer Tower',
    emailSubject: 'DCS Keypad Rollout — 08:59 Market Open Surge',
    emailBody:
      'We just installed cutting-edge 1994 Destination Control System (DCS) keypads in the lobby. Passengers punch in their EXACT target floor before boarding!\n\n' +
      'In Mode 2, every hall call now exposes `call.targetFloor`. Group passengers heading to similar floor bands into the same car to slash intermediate stops during the brutal 08:59 market-open burst. In Mode 1, use tight Zone Split bands per car!',
    coreConcept: 'Destination Dispatch (DCS) grouping to cut stops',
    floors: 32,
    floorHeightM: 3.5,
    startClockSec: 8 * 3600 + 50 * 60,
    durationSec: 1080,
    shafts: makeShafts(6, 32, { maxSpeedMps: 5.0, accelMps2: 1.35, maxLoadKg: 950 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 42, maxAbandoned: 0 },
    dcsEnabled: true,
    defaultAbandonSec: 120,
    trafficProfile: 'dcs_financial_burst',
    nominalSeed: 3031,
    stressSeeds: [3032, 3033, 3034],
    histogramBaselines: {
      layman: { avgWait: [26, 40], maxWait: [62, 100], energyKwh: [3.8, 7.2] },
      engineer: { avgWait: [18, 30], maxWait: [48, 82], energyKwh: [2.7, 5.4] },
    },
  },
  {
    id: '3-4',
    act: 3,
    index: 4,
    title: 'Brownout Protocol',
    buildingType: 'Old High-Rise',
    senderName: 'G. Petrov',
    senderRole: 'Electrical Chief, Municipal Annex',
    emailSubject: 'Transformer Cap: MAX 2 Cars Accelerating Simultaneously',
    emailBody:
      'Summer heatwave warning: the city utility put our 22-story substation on strict peak-current throttling. At most TWO elevator traction motors may accelerate simultaneously—any 3rd car attempting to launch is held in POWER_THROTTLED until current drops.\n\n' +
      'Avoid simultaneous empty repositioning runs and stagger departures so loaded cars always win motor priority.',
    coreConcept: 'Power scheduling & staggered departures',
    floors: 22,
    floorHeightM: 3.5,
    startClockSec: 14 * 3600 + 30 * 60,
    durationSec: 1080,
    shafts: makeShafts(4, 22, { maxSpeedMps: 3.8, accelMps2: 1.25, maxLoadKg: 850 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 42, maxAbandoned: 0 },
    dcsEnabled: false,
    powerCapMaxAccelCars: 2,
    defaultAbandonSec: 130,
    trafficProfile: 'brownout_mixed',
    nominalSeed: 3041,
    stressSeeds: [3042, 3043, 3044],
    histogramBaselines: {
      layman: { avgWait: [26, 40], maxWait: [64, 100], energyKwh: [1.8, 3.4] },
      engineer: { avgWait: [20, 32], maxWait: [52, 86], energyKwh: [1.4, 2.6] },
    },
  },

  // ==================== ACT 4 ====================
  {
    id: '4-1',
    act: 4,
    index: 1,
    title: 'Maintenance Window',
    buildingType: 'Metro Plaza',
    senderName: 'L. Novak',
    senderRole: 'Transit Facilities Chief, Metro Plaza',
    emailSubject: 'CAR-C Cable Inspection Mid-Shift During Rush',
    emailBody:
      'Due to a frayed governor cable, CAR-C must go offline for a 240-second maintenance lockout right in the middle of our commuter surge across 28 floors.\n\n' +
      'If your zoning hard-assigns floors exclusively to CAR-C, those floors will completely starve during the outage! Build overlapping coverage or dynamic fault-tolerant dispatch.',
    coreConcept: 'Graceful degradation & fault tolerance',
    floors: 28,
    floorHeightM: 3.5,
    startClockSec: 16 * 3600 + 30 * 60,
    durationSec: 1140,
    shafts: makeShafts(5, 28, { maxSpeedMps: 4.5, accelMps2: 1.3, maxLoadKg: 950 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 42, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 125,
    trafficProfile: 'metro_down_surge',
    specialEvents: [
      { type: 'MAINTENANCE', startSec: 360, durationSec: 240, carId: 2, label: 'MAINTENANCE // CAR-C OFFLINE' },
      { type: 'SURGE', startSec: 420, durationSec: 90, label: 'COMMUTER EXIT SURGE' },
    ],
    nominalSeed: 4011,
    stressSeeds: [4012, 4013, 4014],
    histogramBaselines: {
      layman: { avgWait: [26, 40], maxWait: [64, 100], energyKwh: [2.8, 5.2] },
      engineer: { avgWait: [19, 32], maxWait: [52, 86], energyKwh: [2.1, 4.0] },
    },
  },
  {
    id: '4-2',
    act: 4,
    index: 2,
    title: 'Adversarial Crowd',
    buildingType: 'Convention Hall',
    senderName: 'B. Delgado',
    senderRole: 'Event Director, Expo Center West',
    emailSubject: 'Impatient Guests Pressing BOTH Buttons + 55s Walkouts',
    emailBody:
      'Convention attendees are our worst nightmare: impatient guests mash BOTH the UP and DOWN hall buttons at the same time (spawning false ghost calls in the opposite direction!), and they storm off to the escalators if left waiting over 55 seconds.\n\n' +
      'Minimize wasted stops on ghost calls and keep response latency razor-sharp across all 16 floors.',
    coreConcept: 'Ghost-call mitigation & abandonment modeling',
    floors: 16,
    floorHeightM: 3.6,
    startClockSec: 13 * 3600,
    durationSec: 1020,
    shafts: makeShafts(4, 16, { maxSpeedMps: 3.4, accelMps2: 1.35, maxLoadKg: 900 }),
    sla: { maxWaitSec: 55, maxAvgWaitSec: 26, maxAbandoned: 0 },
    dcsEnabled: false,
    adversarialDoublePress: true,
    defaultAbandonSec: 55,
    trafficProfile: 'convention_adversarial',
    nominalSeed: 4021,
    stressSeeds: [4022, 4023, 4024],
    histogramBaselines: {
      layman: { avgWait: [17, 25], maxWait: [38, 53], energyKwh: [1.7, 3.3] },
      engineer: { avgWait: [13, 21], maxWait: [31, 46], energyKwh: [1.3, 2.5] },
    },
  },
  {
    id: '4-3',
    act: 4,
    index: 3,
    title: '24-Hour Stress',
    buildingType: 'Airport Hotel',
    senderName: 'N. Johansson',
    senderRole: 'GM, AeroPort Grand Hotel',
    emailSubject: 'Compressed Diurnal Cycle: Checkout / Cleaning / Check-In',
    emailBody:
      'This contract simulates a compressed full-day traffic cycle across 30 floors and 6 shafts:\n' +
      '- PHASE 1 (Morning): Heavy down-peak flight checkouts to Floor 1.\n' +
      '- PHASE 2 (Midday): Inter-floor housekeeping & conference traffic.\n' +
      '- PHASE 3 (Evening): Massive up-peak airline crew & guest check-ins from Floor 1.\n\n' +
      'Use the Mode 1 Time-of-Day Scheduler or a Mode 2 adaptive regime detector to switch staging strategies on the fly!',
    coreConcept: 'Adaptive state machines & regime detection',
    floors: 30,
    floorHeightM: 3.5,
    startClockSec: 5 * 3600,
    durationSec: 1350,
    shafts: makeShafts(6, 30, { maxSpeedMps: 4.8, accelMps2: 1.35, maxLoadKg: 950 }),
    sla: { maxWaitSec: 105, maxAvgWaitSec: 40, maxAbandoned: 0 },
    dcsEnabled: false,
    defaultAbandonSec: 130,
    trafficProfile: 'diurnal_24h',
    nominalSeed: 4031,
    stressSeeds: [4032, 4033, 4034],
    histogramBaselines: {
      layman: { avgWait: [24, 38], maxWait: [60, 98], energyKwh: [4.0, 7.6] },
      engineer: { avgWait: [18, 30], maxWait: [48, 82], energyKwh: [3.0, 5.8] },
    },
  },
  {
    id: '4-4',
    act: 4,
    index: 4,
    title: 'The Spire',
    buildingType: 'Megatall Benchmark',
    senderName: 'V. Kurosawa',
    senderRole: 'Principal Systems Architect, VERTI-CORP',
    emailSubject: 'CAPSTONE CONTRACT: 60 Floors, 10 Shafts, Asymmetric Bank',
    emailBody:
      'This is the final certification benchmark for Senior Vertical Transportation Engineers.\n\n' +
      'THE SPIRE: 60 Floors, 10 Shafts with asymmetric express/local banks, Destination Control (DCS) enabled, Floor 60 Sky-Deck VIP SLA (< 40s), mid-shift surge storms, and a brief maintenance lockout on shaft 5.\n\n' +
      'Synthesize everything you have learned—zoning, DCS destination grouping, express synchronization, and starvation prevention. Good luck.',
    coreConcept: 'Capstone synthesis of all scheduling concepts',
    floors: 60,
    floorHeightM: 3.5,
    startClockSec: 8 * 3600 + 45 * 60,
    durationSec: 1200,
    shafts: [
      { id: 0, name: 'EXP-1', servedFloors: [1, 30, 60], maxSpeedMps: 9.0, accelMps2: 1.6, maxLoadKg: 1400, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.6, startFloor: 1, isExpress: true },
      { id: 1, name: 'EXP-2', servedFloors: [1, 30, 60], maxSpeedMps: 9.0, accelMps2: 1.6, maxLoadKg: 1400, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.6, startFloor: 30, isExpress: true },
      { id: 2, name: 'LOW-1', servedFloors: floorRange(1, 20, true), maxSpeedMps: 4.5, accelMps2: 1.35, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 1 },
      { id: 3, name: 'LOW-2', servedFloors: floorRange(1, 20, true), maxSpeedMps: 4.5, accelMps2: 1.35, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 10 },
      { id: 4, name: 'MID-1', servedFloors: floorRange(15, 35, true), maxSpeedMps: 5.2, accelMps2: 1.4, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 1 },
      { id: 5, name: 'MID-2', servedFloors: floorRange(15, 35, true), maxSpeedMps: 5.2, accelMps2: 1.4, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 25 },
      { id: 6, name: 'HI-1', servedFloors: floorRange(30, 48, false), maxSpeedMps: 5.5, accelMps2: 1.4, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 30 },
      { id: 7, name: 'HI-2', servedFloors: floorRange(30, 48, false), maxSpeedMps: 5.5, accelMps2: 1.4, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 40 },
      { id: 8, name: 'TOP-1', servedFloors: floorRange(45, 60, false), maxSpeedMps: 6.0, accelMps2: 1.5, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 48 },
      { id: 9, name: 'TOP-2', servedFloors: floorRange(30, 60, false), maxSpeedMps: 6.5, accelMps2: 1.5, maxLoadKg: 1000, doorOpenSec: 1.7, doorDwellSec: 2.3, boardingSecPerPax: 0.75, startFloor: 60 },
    ],
    sla: { maxWaitSec: 115, maxAvgWaitSec: 45, maxAbandoned: 0, vipFloor: 60, vipMaxWaitSec: 40 },
    dcsEnabled: true,
    defaultAbandonSec: 140,
    skyLobbyFloor: 30,
    trafficProfile: 'spire_capstone',
    specialEvents: [
      { type: 'SURGE', startSec: 300, durationSec: 75, label: 'MORNING SURGE STORM' },
      { type: 'MAINTENANCE', startSec: 650, durationSec: 150, carId: 5, label: 'MAINTENANCE // MID-2 OFFLINE' },
    ],
    nominalSeed: 4041,
    stressSeeds: [4042, 4043, 4044],
    histogramBaselines: {
      layman: { avgWait: [28, 44], maxWait: [68, 110], energyKwh: [8.5, 16.0] },
      engineer: { avgWait: [21, 34], maxWait: [54, 92], energyKwh: [6.4, 12.2] },
    },
  },
];

export function getLevelById(id: string): LevelSpec {
  return CAMPAIGN_LEVELS.find((l) => l.id === id) ?? CAMPAIGN_LEVELS[0];
}

export function createDefaultPolicy(level: LevelSpec): PolicyConfig {
  const baseBlock: TimeBlockPolicy = {
    strategy: level.id === '1-1' ? 'FCFS' : 'LOOK',
    idleParking: level.trafficProfile === 'morning_up_peak' ? 'LOBBY' : 'SPREAD',
    fullCarBypass: true,
    antiStarvationSec: level.sla.maxWaitSec > 70 ? 60 : 30,
    vipPriority: Boolean(level.sla.vipFloor),
  };

  return {
    morning: { ...baseBlock },
    midday: { ...baseBlock },
    evening: { ...baseBlock },
    useTimeSchedule: false,
    zones: level.shafts.map((s) => ({
      carId: s.id,
      minFloor: s.servedFloors[0],
      maxFloor: s.servedFloors[s.servedFloors.length - 1],
      includeLobby: s.servedFloors.includes(1),
    })),
  };
}

export function createCustomLevel(opts: {
  title: string;
  floors: number;
  cars: number;
  dcsEnabled: boolean;
  durationSec: number;
  maxWaitSec: number;
  buckets: number[];
  upPeakRatio: number;
  downPeakRatio: number;
  seed?: number;
}): LevelSpec {
  const floors = Math.max(4, Math.min(60, Math.round(opts.floors)));
  const cars = Math.max(1, Math.min(10, Math.round(opts.cars)));
  const seed = opts.seed ?? 9001;
  return {
    id: 'custom',
    act: 0,
    index: 0,
    title: opts.title || 'Custom Building Spec',
    buildingType: 'Custom Sandbox',
    senderName: 'USER-SPEC',
    senderRole: 'Custom Challenge Author',
    emailSubject: `CUSTOM BENCHMARK: ${opts.title || 'Custom Building'}`,
    emailBody: `Custom building simulation with ${floors} floors and ${cars} elevator shafts. Share this challenge via URL!`,
    coreConcept: 'Custom traffic profile',
    floors,
    floorHeightM: 3.5,
    startClockSec: 8 * 3600,
    durationSec: Math.max(300, Math.min(2400, opts.durationSec)),
    shafts: makeShafts(cars, floors),
    sla: {
      maxWaitSec: opts.maxWaitSec,
      maxAvgWaitSec: Math.round(opts.maxWaitSec * 0.45),
      maxAbandoned: 0,
    },
    dcsEnabled: opts.dcsEnabled,
    defaultAbandonSec: Math.max(opts.maxWaitSec + 20, 90),
    trafficProfile: 'custom_curve',
    customCurve: {
      buckets: opts.buckets,
      upPeakRatio: opts.upPeakRatio,
      downPeakRatio: opts.downPeakRatio,
    },
    nominalSeed: seed,
    stressSeeds: [seed + 1, seed + 2, seed + 3],
    histogramBaselines: {
      layman: { avgWait: [20, 40], maxWait: [50, opts.maxWaitSec], energyKwh: [1.0, 3.0] },
      engineer: { avgWait: [15, 32], maxWait: [40, opts.maxWaitSec * 0.85], energyKwh: [0.8, 2.4] },
    },
  };
}
