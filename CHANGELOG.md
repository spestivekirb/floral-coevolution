# Changelog

All notable changes to **Floral Coevolution** are documented in this file.

## [2.0.0] — Camera, Controls, and Foraging

### Camera and Inspection

- Added keyboard movement, rotation and zoom, close follow for bees and flowers, and a fixed overhead view.
- Made flying bees easier to select with a small click radius and a magnifier cue.
- Added a seed dispersal ring for selected flowers, plus a detection ring and home hive highlight for selected bees.
- Brightened nighttime lighting so the field remains readable.

### Simulation

- Each bee can visit a given flower once per day.
- Bees that collect five nectar in a day return to their hive, deposit nectar and rest until sunrise. Bees arriving during darkness also stay until sunrise.

### Controls

- Added separate flower and bee population caps with sliders and exact number entry. Lowering a cap preserves living organisms and blocks new births until there’s room.
- Simplified the clock to show the biological day and time since midnight. Sunrise no longer resets the displayed time.
- New sessions and blank-seed restarts use a random seed. The active seed is shown so a run can be repeated.

## [1.0.0] — Initial Release

### Simulation
- Deterministic, seeded simulation with fixed-timestep execution.
- Configurable simulation speeds from 1× to 100×.
- Initial world containing 60 flowers across 20 patches and 45 bees across 3 hives.
- Individual organism lifecycles, population management and reproducible simulation restarts.

### Genetics and Evolution
- Heritable bee and flower genomes with constrained 20-point physical resource budgets.
- Budget-preserving genetic mutations and dual-parent flower crossover.
- Genetic variation in flower colour, morphology, nectar production and reproductive investment.
- Genetic variation in bee morphology, flight speed, detection radius and colour preferences.
- Emergent selection through foraging success, survival and reproduction.

### Ecological Interactions
- Autonomous bee exploration, flower selection and nectar collection.
- Nectar extraction and pollen pickup influenced by morphological compatibility.
- Cross-pollination, genetic compatibility and spatially constrained flower reproduction.
- Hive-based bee reproduction through individual nectar contributions.
- Flower nectar depletion and daily replenishment.
- Individual lifespans and starvation-based bee mortality.
- Hive population and reproduction limits.

### Day/Night Cycle
- Configurable 120-second day with dawn, daylight, sunset and darkness.
- Predictive hive returns based on flight speed and distance.
- Nighttime foraging for bees below their survival quota, with a midnight cutoff for all foraging until sunrise.
- Immediate nighttime hive return upon satisfying the survival quota.
- Midnight survival evaluation and nectar replenishment.
- Pollination restricted to non-nighttime periods.
- Overnight hive resting and sunrise departure.
- Configurable bee flight speed multiplier, defaulting to 3×.

### Visualization and Interaction
- Procedural 3D terrain, bees, flowers and hives.
- Genetically determined flower colours and sizes.
- Dynamic day/night environmental lighting.
- Camera orbit, pan and zoom.
- Interactive entity selection and highlighting.

### Inspection and Analytics
- Individual bee, flower and hive inspection panels.
- Population history and per-hive statistics.
- Genetic trait averages, variation and historical trends.
- Flower colour and bee colour preference distributions.
- Nectar collection, reproduction, mortality and pollination statistics.

### Technical Infrastructure
- Modular TypeScript simulation engine independent of rendering and UI.
- Automated unit, integration and extended simulation tests.
- Deterministic regression and biological invariant verification.
- GitHub Actions continuous integration.
