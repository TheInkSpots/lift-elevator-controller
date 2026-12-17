# CONTEXT.md — SHAFT-90 (`lift-elevator-controller`)

## Project Overview

**SHAFT-90** is a web-based, Zachtronics-style open-ended elevator scheduling and resource-allocation puzzle game built with **Vite + React + TypeScript + HTML5 Canvas + Web Workers**.

Players act as 1990s Vertical Transportation Systems Engineers programming group-dispatch controllers across **16 campaign contracts (4 Acts)** and custom buildings, balancing conflicting Pareto metrics: **Average Wait Time (s)**, **Peak / Max Wait Time (s)**, and **Total Energy Consumed (kWh)**.

---

## Core Architecture

```text
lift-elevator-controller/
├── doc/
│   ├── doc.md                  # Game Design Document (SHAFT-90)
│   └── UI.md                   # Zachtronics Diegetic UI Design Reference
├── src/
│   ├── main.tsx                # React entry point
│   ├── App.tsx                 # Main workstation shell, 4 solution slots, playback loop, modals
│   ├── index.css               # 1990s phosphor-amber & industrial-slate CAD theme + CRT overlay
│   ├── types/
│   │   └── game.ts             # Shared TypeScript interfaces (LevelSpec, PolicyConfig, SimSnapshot, etc.)
│   ├── engine/
│   │   ├── prng.ts             # Deterministic Mulberry32 seeded PRNG + Poisson/Gaussian helpers
│   │   ├── levels.ts           # 16 campaign contracts (Acts I-IV), SLAs, default policies, custom level factory
│   │   ├── traffic.ts          # Deterministic passenger arrival stream generator (nominal + stress seeds)
│   │   ├── policyCompiler.ts   # Compiles Mode 1 PolicyConfig -> executable Mode 2 JS ("Inspect Logic" bridge)
│   │   └── simulator.ts        # Fixed-timestep (0.25s) physics, doors, counterweight energy, & controller hooks
│   ├── worker/
│   │   ├── simWorker.ts        # Web Worker running ElevatorSimulator + 4-pass headless verification
│   │   └── simHost.ts          # Main-thread worker host with watchdog timeout (halts infinite loops safely)
│   ├── utils/
│   │   ├── share.ts            # Base64 URL hash serialization for Mode 1, Mode 2, and custom levels
│   │   ├── storage.ts          # localStorage persistence for 4 Solution Slots per contract
│   │   └── histograms.ts       # Synthetic global Pareto distribution curves (Mode 1 vs Mode 2 tiers)
│   └── components/
│       ├── TopBar.tsx          # VERTI-OS titlebar, VCR transport controls, live KPI strip
│       ├── ShaftCanvas.tsx     # 60fps HTML5 Canvas shaft cutaway, car inspector, sticky notes, WebM recorder
│       ├── Mode1Console.tsx    # Tactile dispatch switchboard, Zone Split brackets, Time-of-Day scheduler
│       ├── Mode2Editor.tsx     # Syntax-highlighted JS IDE, PC hook telemetry, inline error markers
│       ├── SpaceTimeChart.tsx  # Floor-vs-Time trajectory diagram (solid loaded / dashed deadhead)
│       ├── HeatmapView.tsx     # Floor-by-floor wait-time heatmap + live SLA verification event log
│       ├── ManualView.tsx      # Searchable 1990s technical manual + Printable PDF datasheet view
│       ├── ContractsModal.tsx  # Diegetic VERTI-MAIL inbox & spec viewer for all 16 contracts
│       ├── VerifyModal.tsx     # 4-pass verification results + 3-axis Pareto histograms
│       ├── LevelBuilderModal.tsx # Custom building & 12-bucket arrival-curve editor + URL export
│       └── SolitaireModal.tsx  # Built-in SHAFTSOL.EXE counterweight patience solitaire mini-game
├── index.html                  # Vite HTML entry
├── vite.config.ts              # Vite config (base: './' for GitHub Pages compatibility)
└── .github/workflows/deploy.yml # GitHub Actions workflow for GitHub Pages deployment
```

---

## Key Technical Systems

### 1. Deterministic Physics & Simulation (`src/engine/simulator.ts`)
- **Fixed Timestep**: 4 physics substeps per simulated second (`DT = 0.25s`), driven by `SeededRNG` (Mulberry32) so identical inputs always produce identical passenger arrivals and outcomes.
- **Kinematics**: Exact stopping-distance deceleration (`d_stop = v² / (2a)`), max speed, and floor-height scaling.
- **Counterweight Energy Model**: Counterweight balanced at `50%` of `maxLoadKg` with 30% regenerative braking recovery when gravity assists motion; moving half-full cars consumes less kWh than empty or overloaded cars.
- **Door Mechanics**: `CLOSED → OPENING → OPEN → CLOSING → CLOSED` with boarding/alighting dwell time and infrared door-sensor re-triggers (up to 2× per stop).
- **Special Contract Mechanics**:
  - **VIP Priority SLAs** (2-2 Penthouse F24, 4-4 The Spire F60)
  - **Heavy Freight & Slow Doors** (2-3)
  - **Code Blue Emergency Lockouts** (3-1)
  - **Sky Lobby Multi-Leg Transfers** (3-2, 4-4)
  - **Destination Control System (DCS)** exposing `call.targetFloor` (3-3, 4-4)
  - **Brownout Acceleration Power Caps** (3-4)
  - **Mid-Shift Maintenance Outages** (4-1, 4-4)
  - **Adversarial Double-Press Ghost Calls** (4-2)

### 2. Dual Play Modes & The Bridge
- **Mode 1 (Dispatch Console)**: Tactile switches for `FCFS / NEAREST / SCAN / LOOK / C-SCAN`, Idle Parking (`STAY / LOBBY / SPREAD`), Full-Car Bypass, VIP Priority, Anti-Starvation Override, 3-phase Time-of-Day Scheduler, and per-car Zone Split brackets.
- **The Bridge (`src/engine/policyCompiler.ts`)**: Mode 1 compiles directly into idiomatic Mode 2 JavaScript. Clicking **Inspect Logic** previews the generated code; **Fork to Mode 2 IDE** copies it into Mode 2 for hand-tuning.
- **Mode 2 (Controller IDE)**: Runs user JS (`onHallCall`, `onCarIdle`, `onFloorArrival`, `onTick`) inside an isolated Web Worker. `SimHost` enforces a hard watchdog timeout that terminates and restarts hung workers on infinite loops (`CONTROLLER WATCHDOG FAULT`).

### 3. Verification, Persistence & Sharing
- **4-Pass Verification**: Every contract runs 1 Nominal Schedule + 3 Hidden Stress Seeds in the Web Worker.
- **Solution Slots**: 4 persisted slots per contract in `localStorage` (`shaft90_solutions_v1`).
- **Zero-Backend Sharing**: Mode 1 configs, Mode 2 scripts, and custom levels serialize into Base64 URL hashes (`#s90=...`).

---

## Development & Deployment

```bash
# Install dependencies
npm install

# Run local dev server
npm run dev

# Typecheck
npm run typecheck

# Build static bundle for GitHub Pages (outputs to dist/ with relative ./assets/ paths)
npm run build

# Preview production build locally
npm run preview
```

### GitHub Pages
- `vite.config.ts` uses `base: './'` so `dist/index.html` and all JS/CSS/Web Worker assets resolve cleanly under any GitHub Pages subpath (e.g. `https://<user>.github.io/lift-elevator-controller/`).
- `.github/workflows/deploy.yml` automatically builds and deploys `dist/` to GitHub Pages on push to `main`.
