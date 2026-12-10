# Floral Coevolution (V1)

Floral Coevolution is a client-side 3D simulation of coevolution between flowering plants and bee colonies. Evolutionary dynamics—including colour specialization, morphological matching between bees and flowers, foraging speed trade-offs, spatial competition, and colony persistence or extinction—emerge from individual inheritance, mutation, resource constraints, foraging, pollination, and survival without explicit fitness scores.

![Floral Coevolution V1 daytime simulation](screenshots/v1-coevolution-daytime.png)

## Biological Model

- **Genetic Resource Budgets**
  - **Flowers:** Each flower inherits a 20-point weighted physical budget (`petalSize + corollaDepth + corollaWidth + 2 × nectarProduction = 20`, with `petalSize`, `corollaDepth`, `corollaWidth` in `1–10` and `nectarProduction` in `1–3`), a separate reproductive budget (`pollenProduction + reproductiveInvestment = 1`, where `pollenProduction = 1 - reproductiveInvestment`), and independent RGB colour genes (`0–255`).
  - **Bees:** Each bee inherits a 20-point equal-cost physical budget (`proboscisLength + bodyWidth + flightSpeed + detectionRadius = 20`, each in `1–10`), a preferred RGB colour (`0–255`), and `colorSelectivity` (`0–1`).
  - Crossover and mutation strictly preserve weighted budgets and trait bounds.
- **Foraging, Nectar Extraction & Pollination**
  - Bees detect eligible flowers within their genetically scaled detection radius (`5–30` world units) and select targets probabilistically using weighted colour similarity (`0.6`) and normalized petal size (`0.4`).
  - Nectar extraction (`min(1, proboscisLength / corollaDepth) × (1 - |bodyWidth - corollaWidth| / 9)`) and pollen pickup (`pollenProduction × widthCompatibility`) resolve independently once per completed 1-second flower visit. Each flower supplies up to 4 nectar-producing visits per biological day; depleted flowers remain visitable and pollinatable.
  - Cross-pollination uses continuous 6-category genetic compatibility (`0.2–0.8`), spawning non-overlapping flower offspring near the receiving parent within the `100 × 100` field and outside hive footprints.
  - Bees carry nectar back to their assigned hive upon reaching 5+ carried nectar and receive one 50% reproduction attempt per 5 deposited nectar, subject to per-hive limits of 50 living bees and 20 daily births.
- **Flight Speed Scaling**
  - World flight speed uses a configurable `flightSpeedMultiplier` (default `3.0×`), yielding `0.9`, `2.5`, and `4.5` world units/s for speed genes `1`, `5`, and `10` (`108–540` world units per 120-second day) without changing genetic budgets or handling duration.
- **Day/Night Cycle & Nocturnal Behaviour**
  - Each 120-second sunrise-to-sunrise lighting cycle progresses through Dawn (`0–10s`), Daylight (`10–80s`), Sunset (`80–90s`), and Night (`90–120s`).
  - The biological accounting day boundary occurs at **midnight (`105s`)**, evaluating bee daily survival (`≥ 3` nectar collected, with partial-day exemption for newborns), capturing daily statistics, resetting daily counters and pollen memory, and replenishing flower nectar availability.
  - **Predictive Hive Return:** Bees that have already met their daily survival quota depart early enough before darkness (`90s`) to reach their hive where physically possible.
  - **Nighttime Rules & Resting:** Below-quota bees may continue foraging for nectar before midnight and return immediately once they reach their quota. Flower pollination is prohibited throughout darkness (`90–120s`), and no foraging is permitted after midnight (`105–120s`). Bees returning for the night deposit all carried nectar and rest inside their hive until sunrise wakes the colony.

## Current V1 Capabilities

- **3D Scene & Navigation:** Procedural green terrain, clock-driven dawn/daylight/sunset/night lighting, pooled procedural flower (RGB-coloured, scaled to `0.4 × petalSize`), bee, and hive models, resting bees hidden inside hives until sunrise, and orbit/pan/zoom camera controls (usable while paused).
- **Deterministic Playback Controls:** Play/Pause, fixed-timestep (`0.05s`) speed multipliers (`1×`, `2×`, `5×`, `10×`, `25×`, `50×`, `100×`), reproducible seeded restarts (same seed or new random seed), live population counters, and a dual clock displaying lighting `Day`, biological `Bio Day`, time of day, and lighting phase.
- **Entity Inspection:** Clickable 3D selection for Flowers, Bees, and Hives displaying all stored and derived genetic traits, physical budgets, colour swatches, runtime nectar and behavioural states (including inside-hive resting status), and clickable hive member lists retaining access to resting bees.
- **Evolutionary Statistics:** Historical charts over simulated days for total and per-hive populations, flower and bee trait means and standard deviations (with per-hive filtering), multi-modal RGB colour distributions for flowers, all bees, and individual hives, and daily ecological event counters.
- **Headless Verification:** Pure-TypeScript simulation engine independent of rendering and UI, verified by automated unit, integration, continuous invariant, multi-seed 100-day, and flight-speed balancing test suites.

See [CHANGELOG.md](CHANGELOG.md) for the complete Version 1.0.0 release summary.
