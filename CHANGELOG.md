# Changelog

All notable changes to **Floral Coevolution** are documented in this file.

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
