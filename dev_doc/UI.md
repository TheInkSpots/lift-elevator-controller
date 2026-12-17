Zachtronics UIs are built around **diegetic engineering workspaces**—instead of hiding complexity behind glossy game menus, they expose raw state, timing, and constraints directly on screen like real CAD tools, IDEs, and test benches.

---

### 1. The Diegetic Shell & Meta-Navigation

* **Simulated OS / Terminal Desktop:** Games like *SHENZHEN I/O*, *EXAPUNKS*, and *Last Call BBS* frame the entire experience inside a retro operating system or workstation with window chrome, taskbars, and file browsers.
* **Inbox / Spec Viewer:** Missions arrive as diegetic emails (*SHENZHEN I/O*), zine articles (*EXAPUNKS*), or BBS posts (*Last Call BBS*) containing narrative flavor alongside exact input/output requirements.
* **Solution Slot Tabs:** A compact tab bar (usually 3–4 slots per puzzle) letting players maintain separate builds for different optimization goals (e.g., one for lowest cost, one for fastest cycles) without overwriting working solutions.
* **Built-In Solitaire Button:** A persistent desktop icon or menu item launching the game's custom solitaire variant (*Solitaire*, *Sigmar's Garden*, *Hack*Match*) as a low-friction mental reset.

### 2. The Workspace & Authoring Canvas

* **Constrained Spatial Grid:** A fixed rectangular PCB (*SHENZHEN I/O*), hex board (*Opus Magnum*, *MOLEK-SYNTEZ*), or node network (*TIS-100*, *EXAPUNKS*) where physical layout is part of the puzzle.
* **Component / Part Palette:** A docked tray displaying available parts, instructions, or glyphs—always paired with their **cost** (yuan, gold, or power) right on the icon.
* **Inline Code Editors:** Micro-IDE windows embedded directly inside components or nodes, featuring strict line/character limits, syntax highlighting, and an active **program counter highlight** that tracks the currently executing line.
* **Design Annotations:** Optional sticky notes or text labels (*SHENZHEN I/O*) so players can document their own circuits and signal buses.

### 3. Simulation & Debugging Controls

* **Transport Bar:** Standardized VCR-style controls—**Stop/Reset**, **Step Forward (1 cycle)**, **Play (1×)**, and **Fast-Forward / Advance to Failure**—allowing deterministic inspection of every tick.
* **Verification Table / Oscilloscope:** A live expected-vs-actual readout. In *SHENZHEN I/O*, this is a multi-channel waveform graph showing voltage over time; in *TIS-100* and *EXAPUNKS*, it is a tabular I/O diff view that immediately flags the exact cycle a mismatch occurs.
* **Live State Inspectors:** Real-time numerical readouts on registers (`ACC`, `DAT`, `X`), wire pins, or molecule bonds that update on every clock tick so players never have to guess internal state.
* **Inline Error Callouts:** Hard-stop overlays pointing directly to the offending tile, collision, or instruction (e.g., *"Collision detected"*, *"Pin contention"*, *"Out of bounds"*).

### 4. Evaluation & Sharing

* **Multi-Metric Histograms:** Rather than traditional ranked leaderboards, Zachtronics uses 3-axis distribution histograms (e.g., **Cost**, **Cycles**, **Area/Lines/Power**) that plot the player's score against the global aggregate. This visually communicates Pareto tradeoffs without shaming suboptimal solutions.
* **Automated GIF Recorder:** A one-click export button on the victory screen (*Opus Magnum*, *Infinifactory*, *MOLEK-SYNTEZ*) that captures a clean, looping animation of the working machine.

### 5. Externalized UI (Out-of-Game)

* **Printable PDF Manuals & Zines:** Reference tables, instruction sets, and datasheets are deliberately moved *outside* the game UI into formatted PDFs designed to be opened on a second monitor or printed into a binder.

---

### Summary: UI Element to Player Behavior

| UI Element | Primary UX / Engineering Purpose |
| --- | --- |
| **Transport Bar (Step / Fast-Forward)** | Turns debugging into deterministic root-cause analysis. |
| **Oscilloscope / I/O Diff Table** | Exposes exact timing mismatches and edge-case failures. |
| **Inline Code + Program Counter** | Ties abstract logic directly to physical spatial location. |
| **3-Axis Histograms** | Encourages iterative optimization and tradeoff awareness. |
| **External PDF Manual** | Trains players to read technical documentation instead of relying on tooltips. |
