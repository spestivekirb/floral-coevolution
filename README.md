# Floral Coevolution — Version 1 (V1)

**Floral Coevolution (V1)** is a browser-based, interactive 3D simulation of evolutionary interactions between flowering plants and bee colonies. Built with TypeScript, React, Three.js, Recharts, and Vite, the entire simulation runs client-side with deterministic seeded execution and real-time evolutionary analytics.

![Floral Coevolution V1 daytime simulation](screenshots/v1-coevolution-daytime.png)

## Overview

In Floral Coevolution V1, flowers and bees inherit explicit genetic traits governed by strict resource budgets. Evolutionary dynamics—such as colour specialization, morphological matching between bee proboscises/body widths and flower corollas, foraging speed trade-offs, and colony persistence—emerge purely from individual foraging, pollination, mutation, competition, and natural selection rather than hardcoded fitness scores.

## Core V1 Simulation Mechanics

- **Genetic Resource Budgets & Trade-Offs**
  - **Flowers (20 physical points + 1.0 reproductive budget):** `petalSize + corollaDepth + corollaWidth + 2 × nectarProduction = 20`, plus `pollenProduction + reproductiveInvestment = 1.0` (`pollenProduction` derived as `1 - reproductiveInvestment`) and independent RGB colour genes (`0–255`).
  - **Bees (20 physical points):** `proboscisLength + bodyWidth + flightSpeed + detectionRadius = 20`, plus preferred RGB colour (`0–255`) and `colorSelectivity` (`0–1`).
  - Offspring inherit crossed/mutated genomes that strictly preserve weighted resource budgets and trait bounds.
- **Foraging, Pollination & Reproduction**
  - Bees execute a deterministic finite-state machine, detecting nearby flowers within their genetically scaled detection radius and selecting targets probabilistically based on weighted colour similarity (`0.6`) and petal size (`0.4`).
  - Nectar extraction (`min(1, proboscisLength / corollaDepth) × (1 - |bodyWidth - corollaWidth| / 9)`) and pollen pickup (`pollenProduction × widthCompatibility`) resolve independently once per completed visit.
  - Cross-pollination uses continuous 6-category genetic compatibility (`0.2–0.8`), spawning non-overlapping flower offspring near the receiving parent within field and hive boundaries.
  - Worker bees return to their assigned hive upon carrying 5+ nectar, deposit nectar for individual reproduction attempts (5 nectar per attempt, 50% success), and respect per-hive living (`50`) and daily birth (`20`) caps.
- **V1 Flight Speed Scaling**
  - Includes a configurable `flightSpeedMultiplier` (default `3.0×`), yielding world flight speeds of `0.9`, `2.5`, and `4.5` units/s across flight speed genes `1`, `5`, and `10` (108–540 world units per 120-second day) without altering genetic budgets or handling durations.
- **V1 Day/Night Cycle & Nocturnal Behaviour**
  - A 120-second sunrise-to-sunrise lighting cycle transitions smoothly through Dawn (`0–10s`), Daylight (`10–80s`), Sunset (`80–90s`), and Night (`90–120s`), with the biological accounting day boundary at **midnight (`105s`)**.
  - **Predictive Hive Return:** Bees that have met their daily survival quota (`3` nectar) depart early enough before darkness (`90s`) to return to their hive where physically possible.
  - **Nighttime Rules:** Below-quota bees may continue foraging for nectar before midnight and return immediately once they reach their quota. Flower pollination is prohibited throughout darkness (`90–120s`), and no foraging is permitted after midnight (`105–120s`).
  - **Resting & Sunrise:** Returning bees deposit all carried nectar and rest inside their hive (hidden from the 3D field while remaining inspectable via their hive) until sunrise wakes the colony.
- **Deterministic Fixed-Timestep Execution**
  - All biological processes use a fixed simulation timestep (`0.05s`) and seeded pseudorandom number generation (`1×` to `100×` playback speeds never alter biological outcomes for the same seed).

## Interactive Controls, Inspection & Statistics

- **Simulation Controls:** Play/Pause toggle, speed multipliers (`1×`, `2×`, `5×`, `10×`, `25×`, `50×`, `100×`), seed input with **Restart (Same Seed)** and **Restart (New Seed)**, live living flower/bee counters, and a dual clock showing both lighting cycle `Day` and midnight-to-midnight `Bio Day` with lighting phase badges.
- **3D Navigation & Entity Inspection:** Orbit, pan, and zoom freely (including while paused). Click any flower, bee, or hive to inspect all stored and derived genetic traits, physical budgets, colour swatches, behavioural state, targets, and clickable hive member lists (including bees currently resting inside their hive at night).
- **Evolutionary Statistics:** Historical Recharts visualizations over simulated days for total and per-hive populations, flower and bee trait means and standard deviations (with per-hive filtering), multi-modal RGB colour distribution bars and cluster breakdowns, and daily ecological event counters (births, deaths, starvation, nectar extractions, pollinations, and blocked reproductions).

## Getting Started

### Prerequisites

- Node.js 22+ and npm

### Installation & Local Development

```bash
npm install
npm run dev
```

Open the local URL printed by Vite in your browser.

### Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the Vite development server |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |
| `npm test` | Run the automated unit, integration, and acceptance test suite |
| `RUN_EXTENDED_ACCEPTANCE=1 npx vitest run tests/acceptance/longDuration.test.ts` | Run the extended 5-seed × 100-day headless simulation acceptance suite |
| `npm run build` | Typecheck and build the production bundle into `dist/` |
| `npm run preview` | Preview the production build locally |

## Architecture Overview

Floral Coevolution V1 follows a strict three-layer client-side architecture:

1. **Simulation Engine (`src/simulation/`, `src/shared/`):** Pure TypeScript modules owning authoritative world state, fixed-timestep execution, genetics, foraging/nocturnal behaviour, ecology, spatial indexing, and framework-independent analytics—completely decoupled from React, Three.js, Recharts, and browser DOM APIs for headless testing and reproducibility.
2. **3D Rendering Layer (`src/rendering/`):** Procedural Three.js terrain, dynamic day/night lighting derived from the simulation clock, pooled procedural flower/bee/hive meshes, orbit camera controls, and raycast entity picking.
3. **User Interface & App Coordination (`src/ui/`, `src/app/`, `src/App.tsx`):** Single-instance `SimulationController` driving the fixed-timestep loop and throttled React UI updates for controls, entity inspection, and Recharts statistical views.

---

*This repository represents **Version 1 (V1)** — a self-contained, client-side evolutionary simulation MVP.*
