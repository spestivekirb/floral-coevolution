# Floral Coevolution (V1)

Floral Coevolution is a client-side 3D simulation of coevolution between flowering plants and bee colonies. Evolutionary dynamics—including colour specialization, morphological matching between bees and flowers, foraging speed trade-offs, spatial competition, and colony persistence or extinction—emerge from individual inheritance, mutation, resource constraints, foraging, pollination, and survival without explicit fitness scores.

![Floral Coevolution V1 daytime simulation](screenshots/v1-coevolution-daytime.png)

## Biological Model

Bees and flowers each have a 20-point genetic budget for physical traits. Bees trade off flight speed, detection range, body width and tongue length. Flowers allocate points to petal size, flower shape and nectar production, and separately balance pollen production against investment in offspring.

Bees choose flowers based on colour preference and petal size. How well a bee fits a flower affects nectar extraction and pollen pickup. Bees carry pollen between flowers, where it can produce offspring, and bring nectar back to their hives, where deposits give bees a chance to reproduce.

Bees that meet their survival quota plan their return before dark. During darkness, bees still below quota can forage until midnight and head home as soon as they meet it. Pollination pauses throughout darkness. At midnight, foraging stops, bee survival is evaluated and flowers replenish their nectar. Bees returning for the night rest inside the hive until sunrise.

## Current V1 Capabilities

- **3D Scene & Navigation:** Procedural green terrain, clock-driven dawn/daylight/sunset/night lighting, pooled procedural flower (RGB-coloured, scaled to `0.4 × petalSize`), bee, and hive models, resting bees hidden inside hives until sunrise, and orbit/pan/zoom camera controls (usable while paused).
- **Deterministic Playback Controls:** Play/Pause, fixed-timestep (`0.05s`) speed multipliers (`1×`, `2×`, `5×`, `10×`, `25×`, `50×`, `100×`), reproducible seeded restarts (same seed or new random seed), live population counters, and a dual clock displaying lighting `Day`, biological `Bio Day`, time of day, and lighting phase.
- **Entity Inspection:** Clickable 3D selection for Flowers, Bees, and Hives displaying all stored and derived genetic traits, physical budgets, colour swatches, runtime nectar and behavioural states (including inside-hive resting status), and clickable hive member lists retaining access to resting bees.
- **Evolutionary Statistics:** Historical charts over simulated days for total and per-hive populations, flower and bee trait means and standard deviations (with per-hive filtering), multi-modal RGB colour distributions for flowers, all bees, and individual hives, and daily ecological event counters.
- **Headless Verification:** Pure-TypeScript simulation engine independent of rendering and UI, verified by automated unit, integration, continuous invariant, multi-seed 100-day, and flight-speed balancing test suites.

See [CHANGELOG.md](CHANGELOG.md) for the complete Version 1.0.0 release summary.
