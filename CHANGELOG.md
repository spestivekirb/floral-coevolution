# Changelog

All notable changes to **Floral Coevolution** are documented in this file.

## [1.0.0]

Initial Version 1 (V1.0) release of Floral Coevolution.

### Foundation & Shared Infrastructure
- Defined shared domain types (`src/shared/types.ts`) for flower and bee genomes, entities, hives, simulation clock, read-only snapshots, daily event counters, analytics records, and configuration contracts.
- Implemented centralized, validated simulation configuration and derived parameter computation (`src/shared/config.ts`).
- Implemented deterministic Mulberry32 seeded PRNG (`src/simulation/core/rng.ts`).
- Implemented 2D horizontal spatial utilities, trait derivation helpers (`getPollenProduction`, `getFlowerWidth`, `getFlowerRadius`, `getWorldFlightSpeed`, `getWorldDetectionRadius`), and drift-free integer-backed clock helpers (`src/shared/math.ts`).
- Defined the public `SimulationEngine` interface (`src/simulation/core/engine.ts`).

### Genetics
- Implemented strict genome validation enforcing 20-point weighted flower physical budgets (`petalSize + corollaDepth + corollaWidth + 2 × nectarProduction = 20`), 20-point equal-cost bee physical budgets, trait bounds, RGB bounds (`0–255`), selectivity (`0–1`), and reproductive investment (`0–1`) (`src/simulation/genetics/validation.ts`).
- Implemented uniform valid genome sampling for flowers, bees, hive founders, and initial workers (excluding 5-point large mutations during initial colony generation) (`src/simulation/genetics/generation.ts`).
- Implemented budget-preserving physical mutations (weighted transfer solver with infeasible-magnitude fallback) and independent non-budgeted RGB, colour selectivity, and reproductive investment mutations (`src/simulation/genetics/mutation.ts`).
- Implemented dual-parent flower crossover with minimum-deviation budget-preserving integer projection and offspring genome creation (`src/simulation/genetics/crossover.ts`).
- Implemented RGB colour similarity and 6-category continuous flower genetic compatibility (`0.2–0.8`, excluding derived pollen production as an independent category) (`src/simulation/genetics/similarity.ts`).

### Simulation Core & Entities
- Implemented monotonic unique entity ID allocation and entity factories (`src/simulation/entities/index.ts`).
- Implemented uniform 2D spatial grid indexing, bounded closest-ring-first non-overlapping flower offspring placement, field/hive boundary checks, and overshoot-free clamped movement (`src/simulation/core/spatial.ts`).
- Implemented `FloralSimulationEngine` (`src/simulation/core/simulationEngine.ts`, `src/simulation/core/index.ts`) with:
  - Initial world generation of 20 patches of 3 genetically identical flowers and 3 hives of 15 bees.
  - Deterministic 8-stage fixed-timestep (`0.05s`) execution with pending birth conflict/limit accounting.
  - Midnight biological boundary processing and pre-reset snapshot capture separated from sunrise wake transitions.
  - Deep-frozen read-only snapshots and entity lookups preventing external state mutation.
  - Reproducible seeded initialization and reset/restart.

### Behaviour & Ecology
- Implemented the 7-state bee finite-state machine (`searching`, `travelling_to_flower`, `handling_flower`, `returning_to_hive`, `returning_to_hive_for_night`, `depositing`, `resting_in_hive`) with weighted colour/petal-size attraction and probabilistic flower selection (`src/simulation/behavior/`).
- Implemented independent physical nectar extraction, daily 4-visit flower depletion, independent pollen pickup, single-flower pollen memory, 5-step visit resolution, cross-pollination with space-failure cancellation, and individual worker reproduction with personal nectar credit and per-hive living (`50`) and daily birth (`20`) caps (`src/simulation/ecology/compatibility.ts`, `interactions.ts`).
- Implemented exact organism lifespans (3-day flowers, 5-day bees), midnight daily survival evaluation (`≥ 3` nectar collected) with newborn partial-day exemption, darkness newborn resting state, daily counter/memory/nectar resets, and sunrise colony wake (`src/simulation/ecology/lifecycle.ts`).

### V1 Biological Revisions
- **Flight Speed Scaling:** Added configurable `behavior.flightSpeedMultiplier` (default `3.0×`), scaling default world flight speeds to `0.9`, `2.5`, and `4.5` units/s for speed genes `1`, `5`, and `10` (`108–540` world units per 120-second day) while preserving genetic budgets, detection radii, and handling durations.
- **Midnight Biological Boundary:** Separated the biological accounting day (`biologicalDay`, midnight-to-midnight at `105s`, step `2100`) from the sunrise-to-sunrise lighting cycle (`day`, `0s`/`120s`, step `2400`).
- **Predictive Hive Return:** Added predictive return calculations (`src/simulation/behavior/nocturnal.ts`) so quota-satisfied bees depart before darkness (`90s`) in time to reach their hive, reject untimeable candidate flowers, and stop exploring before the point of no return without teleportation or speed excess.
- **Nighttime Foraging Cutoff & Resting:** Allowed below-quota bees to forage before midnight (returning immediately upon meeting quota, even with `< 5` carried nectar), prohibited all foraging after midnight (`105–120s`, including exempt newborns), enabled full carried-nectar deposition upon nighttime return, and kept bees resting inside hives until sunrise.
- **Nighttime Pollination Restriction:** Prohibited flower pollination throughout darkness (`90–120s`), evaluated at visit resolution time without consuming RNG or incrementing pollination/space-failure counters, while keeping nectar extraction and pollen pickup active during permitted pre-midnight visits.

### 3D Rendering & Interaction
- Implemented deterministic rolling green terrain and clock-driven gradual Dawn/Daylight/Sunset/Night lighting (`src/rendering/environment/`).
- Implemented shared resource pooling and procedural 3D models for bees, RGB-coloured flowers respecting exact `0.4 × petalSize` horizontal footprints, hives, and selection highlights (`src/rendering/models/`).
- Implemented scene synchronization hiding resting bees inside their hives (`visible = false`) while retaining pooled meshes and restoring visibility at sunrise (`src/rendering/sceneManager.ts`).
- Implemented `OrbitControls` camera navigation (active while paused) and click-vs-drag entity raycasting skipping invisible resting bee meshes so hive clicks reliably select the hive (`src/rendering/interaction/`).

### Analytics, User Interface & Application Integration
- Implemented framework-independent analytics (`src/simulation/analytics/index.ts`) computing exact arithmetic means, population standard deviations, multi-modal RGB colour distributions, derived pollen production statistics, per-hive summaries, extinct-safe outputs, and deep-frozen chronological snapshots.
- Implemented single-instance `SimulationController` and React hook (`src/app/`) driving the fixed-timestep loop (`1×`–`100×`) with clamped frame deltas, per-frame CPU budget, throttled UI updates, paused camera rendering, and StrictMode-safe cleanup.
- Implemented `SimulationControls` (play/pause, 7 speed multipliers, seed input and same/new seed restart, living population counters, dual `Day` / `Bio Day` clock with post-midnight phase indicator), `EntityInspector` (Flower, Bee, and Hive panels with derived pollen production, physical budgets, colour swatches, inside-hive resting status, dead-entity handling, and clickable hive member lists), and `StatisticsPanel` (Recharts population, flower/bee trait history with per-hive filtering, multi-modal colour distribution visualizers, and daily ecological event charts/tables) (`src/ui/`, `src/App.tsx`).

### Testing, Verification & CI
- Verified automated test suite across 31 test files (`262` routine tests passing plus `9` gated extended acceptance runs):
  - Unit tests covering configuration, math, seeded PRNG, genetics, entities, spatial queries, simulation engine, foraging/nocturnal behaviour, ecology, analytics, rendering, UI components, and simulation controller.
  - Integration tests covering complete foraging, pollination/crowded placement, bee reproduction/hive caps, midnight lifecycle/lifespans/extinction, determinism/speed independence/restart, and end-to-end nocturnal behaviour & renderer sync.
  - Acceptance tests verifying 20 continuous simulation invariants and strict nocturnal invariants across 5 seeds × 10 simulated days, 7 ecological stress scenarios, 5 seeds × 100 simulated days (1.2M fixed steps, 0 invariant violations), and comparative flight-speed balancing across `1.0×`, `2.0×`, `3.0×`, and `4.0×` multipliers.
- Verified interactive browser rendering, controls, nocturnal transitions, and entity inspection against the production build.
- Added GitHub Actions CI workflow (`.github/workflows/ci.yml`) running `npm ci`, `npm run typecheck`, `npm test`, and `npm run build` on pushes and pull requests to `main`.
