import { describe, expect, it } from 'vitest';
import {
  DEFAULT_POPULATION_CAP,
  DEFAULT_SIMULATION_CONFIG,
  MAX_POPULATION_CAP,
  MIN_POPULATION_CAP,
  createSimulationConfig,
  deriveSimulationConfig,
  isValidPopulationCap,
  validateSimulationConfig,
} from '../../src/shared/config.ts';

describe('DEFAULT_SIMULATION_CONFIG', () => {
  it('passes configuration validation', () => {
    const result = validateSimulationConfig(DEFAULT_SIMULATION_CONFIG);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it('matches environment and time defaults from DESIGN.md and ARCHITECTURE.md', () => {
    const { environment, time, placement, behavior } = DEFAULT_SIMULATION_CONFIG;

    expect(environment.fieldWidth).toBe(100);
    expect(environment.fieldLength).toBe(100);
    expect(environment.minTerrainElevation).toBe(0);
    expect(environment.maxTerrainElevation).toBe(3);
    expect(environment.petalSizeToWidthFactor).toBe(0.4);
    expect(environment.referencePetalSize).toBe(5);

    expect(time.fixedTimestep).toBe(0.05);
    expect(time.dayDuration).toBe(120);
    expect(time.dawnDuration).toBe(15);
    expect(time.daylightDuration).toBe(60);
    expect(time.sunsetDuration).toBe(15);
    expect(time.nightDuration).toBe(30);
    expect(time.supportedSpeeds).toEqual([1, 2, 5, 10, 25, 50, 100]);

    expect(behavior.flowerHandlingDuration).toBe(1);
    expect(placement.maxSeedDispersalRadius).toBe(5);
    expect(placement.flowerSpacingMargin).toBe(0.1);
  });

  it('matches population and biological mechanics defaults from DESIGN.md', () => {
    const { population, genetics, nectar, reproduction, lifespan, behavior } =
      DEFAULT_SIMULATION_CONFIG;

    expect(population.initialFlowerPatches).toBe(20);
    expect(population.flowersPerInitialPatch).toBe(3);
    expect(population.hiveCount).toBe(3);
    expect(population.initialBeesPerHive).toBe(15);
    expect(population.maxBeesPerHive).toBe(50);
    expect(population.maxDailyBirthsPerHive).toBe(20);
    expect(population.maxFlowers).toBe(2000);
    expect(population.maxBees).toBe(2000);
    expect(MIN_POPULATION_CAP).toBe(1);
    expect(MAX_POPULATION_CAP).toBe(2000);
    expect(DEFAULT_POPULATION_CAP).toBe(2000);

    expect(lifespan.flowerLifespanDays).toBe(3);
    expect(lifespan.beeMaxLifespanDays).toBe(5);
    expect(lifespan.beeMinDailyNectar).toBe(3);

    expect(genetics.rgbMin).toBe(0);
    expect(genetics.rgbMax).toBe(255);
    expect(genetics.flower.physicalBudget).toBe(20);
    expect(genetics.flower.reproductiveBudget).toBe(1);
    expect(genetics.flower.nectarProductionMin).toBe(1);
    expect(genetics.flower.nectarProductionMax).toBe(3);
    expect(genetics.flower.nectarProductionCost).toBe(2);
    expect(genetics.bee.physicalBudget).toBe(20);
    expect(genetics.bee.initialColorSelectivityMin).toBe(0);
    expect(genetics.bee.initialColorSelectivityMax).toBe(0.6);

    expect(nectar.dailyNectarVisitsPerFlower).toBe(4);
    expect(nectar.beeReturnToHiveThreshold).toBe(5);
    expect(nectar.beeDailyCollectionRestTarget).toBe(5);

    expect(reproduction.minGeneticCompatibility).toBe(0.2);
    expect(reproduction.maxGeneticCompatibility).toBe(0.8);
    expect(reproduction.beeReproductionCost).toBe(5);
    expect(reproduction.beeReproductionProbability).toBe(0.5);

    expect(behavior.colorAttractionWeight).toBe(0.6);
    expect(behavior.petalSizeAttractionWeight).toBe(0.4);
    expect(behavior.flightSpeedMultiplier).toBe(3.0);
    expect(behavior.minWorldDetectionRadius).toBe(5);
    expect(behavior.maxWorldDetectionRadius).toBe(30);
  });

  it('matches mutation defaults from DESIGN.md', () => {
    const { mutation } = DEFAULT_SIMULATION_CONFIG;

    expect(mutation.noPhysicalMutationProbability).toBe(0.2);
    expect(mutation.smallPhysicalMutationProbability).toBe(0.5);
    expect(mutation.moderatePhysicalMutationProbability).toBe(0.28);
    expect(mutation.largePhysicalMutationProbability).toBe(0.02);
    expect(mutation.smallPhysicalMutationPoints).toBe(1);
    expect(mutation.moderatePhysicalMutationPoints).toBe(2);
    expect(mutation.largePhysicalMutationPoints).toBe(5);
    expect(mutation.nonBudgetedGeneMutationProbability).toBe(0.2);
    expect(mutation.maxRgbMutationDelta).toBe(15);
    expect(mutation.maxColorSelectivityMutationDelta).toBe(0.05);
    expect(mutation.maxReproductiveInvestmentMutationDelta).toBe(0.05);
  });
});

describe('deriveSimulationConfig', () => {
  it('computes derived values matching DESIGN.md and ARCHITECTURE.md', () => {
    const derived = deriveSimulationConfig(DEFAULT_SIMULATION_CONFIG);

    expect(derived.initialFlowerPopulation).toBe(60);
    expect(derived.initialBeePopulation).toBe(45);
    expect(derived.maxTotalBees).toBe(150);
    expect(derived.maxDailyBeeBirths).toBe(60);
    expect(derived.referenceFlowerWidth).toBe(2);
    expect(derived.stepsPerDay).toBe(2400);
    expect(derived.darknessStartTime).toBe(90);
    expect(derived.midnightTime).toBe(105);
    expect(derived.midnightStepOfDay).toBe(2100);
    expect(derived.flowerLifespanSeconds).toBe(360);
    expect(derived.beeMaxLifespanSeconds).toBe(600);
    expect(derived.minWorldFlightSpeed).toBeCloseTo(0.9, 10);
    expect(derived.maxWorldFlightSpeed).toBeCloseTo(4.5, 10);
  });

  it('scales derived flight speeds with custom flightSpeedMultiplier and dayDuration', () => {
    const unitSpeed = createSimulationConfig({
      behavior: { flightSpeedMultiplier: 1.0 },
    });
    expect(deriveSimulationConfig(unitSpeed).minWorldFlightSpeed).toBeCloseTo(
      0.3,
      10,
    );
    expect(deriveSimulationConfig(unitSpeed).maxWorldFlightSpeed).toBeCloseTo(
      1.5,
      10,
    );

    const fastShortDay = createSimulationConfig({
      behavior: { flightSpeedMultiplier: 2.0 },
      time: {
        dayDuration: 60,
        dawnDuration: 5,
        daylightDuration: 35,
        sunsetDuration: 5,
        nightDuration: 15,
      },
    });
    // (20 + 16*1) * 2 / 60 = 1.2; (20 + 16*10) * 2 / 60 = 6.0
    expect(deriveSimulationConfig(fastShortDay).minWorldFlightSpeed).toBeCloseTo(
      1.2,
      10,
    );
    expect(deriveSimulationConfig(fastShortDay).maxWorldFlightSpeed).toBeCloseTo(
      6.0,
      10,
    );
  });

  it('recomputes derived values when underlying parameters change', () => {
    const custom = createSimulationConfig({
      time: {
        dayDuration: 60,
        dawnDuration: 5,
        daylightDuration: 35,
        sunsetDuration: 5,
        nightDuration: 15,
      },
      population: {
        hiveCount: 4,
        initialBeesPerHive: 10,
        maxBeesPerHive: 40,
      },
    });
    const derived = deriveSimulationConfig(custom);

    expect(derived.initialBeePopulation).toBe(40);
    expect(derived.maxTotalBees).toBe(160);
    expect(derived.stepsPerDay).toBe(1200);
    expect(derived.darknessStartTime).toBe(45);
    expect(derived.midnightTime).toBe(52.5);
    expect(derived.midnightStepOfDay).toBe(1050);
    expect(derived.flowerLifespanSeconds).toBe(180);
    expect(derived.beeMaxLifespanSeconds).toBe(300);

    // Zero-night configuration wraps midnightStepOfDay to 0
    const noNight = createSimulationConfig({
      time: {
        dayDuration: 120,
        dawnDuration: 10,
        daylightDuration: 100,
        sunsetDuration: 10,
        nightDuration: 0,
      },
    });
    const derivedNoNight = deriveSimulationConfig(noNight);
    expect(derivedNoNight.darknessStartTime).toBe(120);
    expect(derivedNoNight.midnightTime).toBe(120);
    expect(derivedNoNight.midnightStepOfDay).toBe(0);

    // Lower global population caps constrain derived initial populations and maxTotalBees
    const capped = createSimulationConfig({
      population: {
        maxFlowers: 10,
        maxBees: 20,
      },
    });
    const derivedCapped = deriveSimulationConfig(capped);
    expect(derivedCapped.initialFlowerPopulation).toBe(10);
    expect(derivedCapped.initialBeePopulation).toBe(20);
    expect(derivedCapped.maxTotalBees).toBe(20);
  });
});

describe('createSimulationConfig and validateSimulationConfig', () => {
  it('merges partial nested overrides without mutating defaults', () => {
    const custom = createSimulationConfig({
      environment: { fieldWidth: 150 },
      lifespan: { flowerLifespanDays: 4 },
    });

    expect(custom.environment.fieldWidth).toBe(150);
    expect(custom.environment.fieldLength).toBe(100);
    expect(custom.lifespan.flowerLifespanDays).toBe(4);
    expect(DEFAULT_SIMULATION_CONFIG.environment.fieldWidth).toBe(100);
  });

  it('rejects lighting phase durations that do not sum to dayDuration', () => {
    expect(() =>
      createSimulationConfig({
        time: { nightDuration: 25 },
      }),
    ).toThrow(/dayDuration/);
  });

  it('rejects physical mutation probabilities that do not sum to 1', () => {
    expect(() =>
      createSimulationConfig({
        mutation: { largePhysicalMutationProbability: 0.1 },
      }),
    ).toThrow(/sum to 1/);
  });

  it('rejects unreachable flower or bee physical resource budgets', () => {
    expect(() =>
      createSimulationConfig({
        genetics: { flower: { physicalBudget: 100 } },
      }),
    ).toThrow(/physicalBudget/);

    expect(() =>
      createSimulationConfig({
        genetics: { bee: { physicalBudget: 2 } },
      }),
    ).toThrow(/physicalBudget/);
  });

  it('rejects initialBeesPerHive greater than maxBeesPerHive', () => {
    expect(() =>
      createSimulationConfig({
        population: { initialBeesPerHive: 60, maxBeesPerHive: 50 },
      }),
    ).toThrow(/initialBeesPerHive/);
  });

  it('rejects attraction weights that do not sum to 1', () => {
    expect(() =>
      createSimulationConfig({
        behavior: { colorAttractionWeight: 0.7, petalSizeAttractionWeight: 0.5 },
      }),
    ).toThrow(/sum to 1/);
  });

  it('rejects non-positive or non-finite flightSpeedMultiplier values', () => {
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: 0 } }),
    ).toThrow(/flightSpeedMultiplier/);
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: -2 } }),
    ).toThrow(/flightSpeedMultiplier/);
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: Number.NaN } }),
    ).toThrow(/flightSpeedMultiplier/);
    expect(() =>
      createSimulationConfig({
        behavior: { flightSpeedMultiplier: Number.POSITIVE_INFINITY },
      }),
    ).toThrow(/flightSpeedMultiplier/);
  });

  it('rejects incompatible fixedTimestep durations that do not divide dayDuration evenly', () => {
    expect(() =>
      createSimulationConfig({
        time: { fixedTimestep: 0.07 },
      }),
    ).toThrow(/exact integer multiple/);

    expect(() =>
      createSimulationConfig({
        time: { fixedTimestep: 13 },
      }),
    ).toThrow(/exact integer multiple/);
  });

  it('rejects non-finite values across numeric and genetic bound fields', () => {
    expect(() =>
      createSimulationConfig({
        environment: { fieldWidth: Number.NaN },
      }),
    ).toThrow();

    expect(() =>
      createSimulationConfig({
        time: { fixedTimestep: Number.POSITIVE_INFINITY },
      }),
    ).toThrow();

    expect(() =>
      createSimulationConfig({
        genetics: { flower: { petalSizeMin: Number.NaN } },
      }),
    ).toThrow();

    expect(() =>
      createSimulationConfig({
        genetics: { bee: { flightSpeedMax: Number.POSITIVE_INFINITY } },
      }),
    ).toThrow();

    expect(() =>
      createSimulationConfig({
        genetics: { bee: { initialColorSelectivityMax: Number.NaN } },
      }),
    ).toThrow();

    expect(() =>
      createSimulationConfig({
        lifespan: { beeMaxLifespanDays: Number.POSITIVE_INFINITY },
      }),
    ).toThrow();
  });

  it('validates global maxFlowers and maxBees caps across [1, 2000] integers', () => {
    expect(isValidPopulationCap(1)).toBe(true);
    expect(isValidPopulationCap(2000)).toBe(true);
    expect(isValidPopulationCap(0)).toBe(false);
    expect(isValidPopulationCap(-1)).toBe(false);
    expect(isValidPopulationCap(2001)).toBe(false);
    expect(isValidPopulationCap(10.5)).toBe(false);
    expect(isValidPopulationCap(Number.NaN)).toBe(false);
    expect(isValidPopulationCap(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidPopulationCap('100')).toBe(false);

    // Caps below nominal initial counts are valid (DESIGN.md §9.1)
    const lowCap = createSimulationConfig({
      population: { maxFlowers: 1, maxBees: 1 },
    });
    expect(lowCap.population.maxFlowers).toBe(1);
    expect(lowCap.population.maxBees).toBe(1);

    for (const invalid of [0, -10, 2001, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createSimulationConfig({ population: { maxFlowers: invalid } }),
      ).toThrow(/maxFlowers/);
      expect(() =>
        createSimulationConfig({ population: { maxBees: invalid } }),
      ).toThrow(/maxBees/);
    }
  });

  it('validates beeDailyCollectionRestTarget independently of carry threshold, survival quota, and reproduction cost', () => {
    const custom = createSimulationConfig({
      nectar: { beeDailyCollectionRestTarget: 8 },
    });
    expect(custom.nectar.beeDailyCollectionRestTarget).toBe(8);
    expect(custom.nectar.beeReturnToHiveThreshold).toBe(5);
    expect(custom.lifespan.beeMinDailyNectar).toBe(3);
    expect(custom.reproduction.beeReproductionCost).toBe(5);
    expect(DEFAULT_SIMULATION_CONFIG.nectar.beeDailyCollectionRestTarget).toBe(5);

    for (const invalid of [0, -1, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createSimulationConfig({
          nectar: { beeDailyCollectionRestTarget: invalid },
        }),
      ).toThrow(/beeDailyCollectionRestTarget/);
    }
  });

  it('deep-freezes DEFAULT_SIMULATION_CONFIG against runtime mutation', () => {
    expect(Object.isFrozen(DEFAULT_SIMULATION_CONFIG)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SIMULATION_CONFIG.environment)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SIMULATION_CONFIG.genetics.flower)).toBe(true);
    expect(Object.isFrozen(DEFAULT_SIMULATION_CONFIG.time.supportedSpeeds)).toBe(
      true,
    );
  });
});
