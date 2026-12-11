import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SIMULATION_CONFIG,
  createSimulationConfig,
  deriveSimulationConfig,
} from '../../src/shared/config.ts';
import {
  computeSimulationClock,
  getDayPhase,
  getFlowerRadius,
  getFlowerWidth,
  getPollenProduction,
  getTimeSinceMidnight,
  getWorldDetectionRadius,
  getWorldFlightSpeed,
  isWithinField,
} from '../../src/shared/math.ts';
import type {
  Flower,
  Hive,
  ReadonlyBee,
  SimulationSnapshot,
  StatisticsSnapshot,
} from '../../src/shared/types.ts';
import { createSeededRng } from '../../src/simulation/core/rng.ts';
import {
  BOUNDARY_BEE_GENOMES,
  BOUNDARY_FLOWER_GENOMES,
  CENTRED_BEE_GENOME,
  CENTRED_FLOWER_GENOME,
  COLOUR_SIMILARITY_TABLE,
  COMPATIBILITY_EXAMPLES,
  ContinuousInvariantMonitor,
  DETECTION_RADIUS_TABLE,
  FLIGHT_SPEED_TABLE,
  FLOWER_WIDTH_TABLE,
  INVALID_BEE_GENOMES,
  INVALID_FLOWER_GENOMES,
  NECTAR_EXTRACTION_TABLE,
  REFERENCE_BEE_GENOME,
  REFERENCE_FLOWER_GENOME,
  SPEC,
  VALID_BEE_PHYSICALS,
  VALID_FLOWER_PHYSICALS,
  beeGenomeViolations,
  checkSnapshotInvariants,
  checkStatisticsSnapshotInvariants,
  createConstantRng,
  createScriptedRng,
  findFirstCanonicalDifference,
  flowerGenomeViolations,
  makeBeeGenome,
  makeFlowerGenome,
  oracleColourSimilarity,
  oracleFlowerGeneticCompatibility,
  oracleFlowerGeneticDistance,
  oracleFormatClockMMSS,
  oracleNectarExtractionProbability,
  oracleTimeSinceMidnight,
  toCanonicalState,
} from '../fixtures/index.ts';

function createValidMinimalSnapshot(stepCount = 0): SimulationSnapshot {
  const config = DEFAULT_SIMULATION_CONFIG;
  const clock = computeSimulationClock(stepCount, config);
  const hive: Hive = {
    id: 'hive-1',
    position: { x: 20, z: 20 },
    radius: config.environment.hiveRadius,
    founderGenome: REFERENCE_BEE_GENOME,
    dailyBirths: 0,
    dailyDeaths: 0,
    totalDepositedNectar: 0,
  };
  const flower: Flower = {
    id: 'flower-1',
    genome: REFERENCE_FLOWER_GENOME,
    birthTime: 0,
    position: { x: 50, z: 50 },
    age: clock.elapsedTime,
    remainingNectarVisits: 4,
    offspringCount: 0,
  };
  const bee: ReadonlyBee = {
    id: 'bee-1',
    hiveId: hive.id,
    genome: REFERENCE_BEE_GENOME,
    birthTime: 0,
    exemptFromDailySurvival: false,
    age: clock.elapsedTime,
    position: { x: 22, z: 20 },
    heading: 0,
    state: 'searching',
    targetFlowerId: null,
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 0,
    dailyNectarCollected: 0,
    lifetimeNectarCollected: 0,
    depositedNectarCredit: 0,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    visitedFlowerIdsToday: [],
    offspringCount: 0,
  };

  return {
    seed: 'fixture-seed',
    config,
    clock,
    hives: new Map([[hive.id, hive]]),
    flowers: new Map([[flower.id, flower]]),
    bees: new Map([[bee.id, bee]]),
    dailyEvents: {
      flowerBirths: 0,
      flowerDeaths: 0,
      beeBirths: 0,
      beeDeaths: 0,
      beeStarvationDeaths: 0,
      totalNectarCollected: 0,
      successfulNectarExtractions: 0,
      failedNectarExtractions: 0,
      successfulPollinations: 0,
      flowerReproductionSpaceFailures: 0,
      beeReproductionLimitFailures: 0,
    },
  };
}

function createValidStatsSnapshot(day = 0, elapsedTime = 0): StatisticsSnapshot {
  return {
    day,
    elapsedTime,
    flowerPopulation: 1,
    beePopulation: 1,
    flowerTraits: {
      red: { mean: 200, stdDev: 0 },
      green: { mean: 60, stdDev: 0 },
      blue: { mean: 120, stdDev: 0 },
      petalSize: { mean: 6, stdDev: 0 },
      corollaDepth: { mean: 5, stdDev: 0 },
      corollaWidth: { mean: 5, stdDev: 0 },
      nectarProduction: { mean: 2, stdDev: 0 },
      reproductiveInvestment: { mean: 0.5, stdDev: 0 },
      pollenProduction: { mean: 0.5, stdDev: 0 },
    },
    beeTraits: {
      preferredRed: { mean: 200, stdDev: 0 },
      preferredGreen: { mean: 60, stdDev: 0 },
      preferredBlue: { mean: 120, stdDev: 0 },
      colorSelectivity: { mean: 0.3, stdDev: 0 },
      proboscisLength: { mean: 6, stdDev: 0 },
      bodyWidth: { mean: 4, stdDev: 0 },
      flightSpeed: { mean: 5, stdDev: 0 },
      detectionRadius: { mean: 5, stdDev: 0 },
    },
    flowerColorDistribution: [{ r: 200, g: 60, b: 120, count: 1 }],
    beePreferredColorDistribution: [{ r: 200, g: 60, b: 120, count: 1 }],
    hives: [
      {
        hiveId: 'hive-1',
        population: 1,
        dailyBirths: 0,
        dailyDeaths: 0,
        totalDepositedNectar: 0,
        traits: {
          preferredRed: { mean: 200, stdDev: 0 },
          preferredGreen: { mean: 60, stdDev: 0 },
          preferredBlue: { mean: 120, stdDev: 0 },
          colorSelectivity: { mean: 0.3, stdDev: 0 },
          proboscisLength: { mean: 6, stdDev: 0 },
          bodyWidth: { mean: 4, stdDev: 0 },
          flightSpeed: { mean: 5, stdDev: 0 },
          detectionRadius: { mean: 5, stdDev: 0 },
        },
        preferredColorDistribution: [{ r: 200, g: 60, b: 120, count: 1 }],
      },
    ],
    events: {
      flowerBirths: 0,
      flowerDeaths: 0,
      beeBirths: 0,
      beeDeaths: 0,
      beeStarvationDeaths: 0,
      totalNectarCollected: 0,
      successfulNectarExtractions: 0,
      failedNectarExtractions: 0,
      successfulPollinations: 0,
      flowerReproductionSpaceFailures: 0,
      beeReproductionLimitFailures: 0,
    },
  };
}

describe('Phase 1 independent foundation audit (FND-01..FND-10)', () => {
  it('FND-01 & FND-04: default and derived config match independent DESIGN.md §19 oracle', () => {
    const cfg = DEFAULT_SIMULATION_CONFIG;
    const derived = deriveSimulationConfig(cfg);

    expect(cfg.environment.fieldWidth).toBe(SPEC.fieldWidth);
    expect(cfg.environment.fieldLength).toBe(SPEC.fieldLength);
    expect(cfg.time.dayDuration).toBe(SPEC.dayDuration);
    expect(cfg.time.fixedTimestep).toBe(SPEC.fixedTimestep);
    expect(cfg.time.dawnDuration).toBe(SPEC.dawnDuration);
    expect(cfg.time.daylightDuration).toBe(SPEC.daylightDuration);
    expect(cfg.time.sunsetDuration).toBe(SPEC.sunsetDuration);
    expect(cfg.time.nightDuration).toBe(SPEC.nightDuration);
    expect(cfg.population.maxFlowers).toBe(SPEC.defaultMaxFlowers);
    expect(cfg.population.maxBees).toBe(SPEC.defaultMaxBees);
    expect(cfg.nectar.beeReturnToHiveThreshold).toBe(SPEC.returnThreshold);
    expect(cfg.nectar.beeDailyCollectionRestTarget).toBe(SPEC.dailyCollectionRestTarget);
    expect(cfg.behavior.flightSpeedMultiplier).toBe(SPEC.flightSpeedMultiplier);
    expect(derived.stepsPerDay).toBe(SPEC.stepsPerDay);
    expect(derived.darknessStartTime).toBe(SPEC.darknessStartTime);
    expect(derived.midnightTime).toBe(SPEC.midnightTime);
    expect(derived.midnightStepOfDay).toBe(SPEC.midnightStepOfDay);
    expect(derived.initialFlowerPopulation).toBe(SPEC.initialFlowers);
    expect(derived.initialBeePopulation).toBe(SPEC.initialBees);
    expect(derived.maxTotalBees).toBe(SPEC.maxTotalBees);
    expect(derived.maxDailyBeeBirths).toBe(SPEC.maxTotalDailyBirths);
    expect(derived.flowerLifespanSeconds).toBe(SPEC.flowerLifespanSeconds);
    expect(derived.beeMaxLifespanSeconds).toBe(SPEC.beeLifespanSeconds);
    expect(derived.referenceFlowerWidth).toBe(SPEC.referenceFlowerWidth);
    expect(derived.minWorldFlightSpeed).toBeCloseTo(SPEC.minFlightSpeed, 12);
    expect(derived.maxWorldFlightSpeed).toBeCloseTo(SPEC.maxFlightSpeed, 12);
  });

  it('FND-02 & FND-03: configuration overrides reject invalid phase/budget/speed combinations', () => {
    const valid = createSimulationConfig({ population: { hiveCount: 2 } });
    expect(deriveSimulationConfig(valid).maxTotalBees).toBe(100);
    expect(DEFAULT_SIMULATION_CONFIG.population.hiveCount).toBe(3);

    // Valid V2 low global population caps (below nominal initial counts)
    const lowCaps = createSimulationConfig({ population: { maxFlowers: 7, maxBees: 10 } });
    const derivedLowCaps = deriveSimulationConfig(lowCaps);
    expect(derivedLowCaps.initialFlowerPopulation).toBe(7);
    expect(derivedLowCaps.initialBeePopulation).toBe(10);
    expect(derivedLowCaps.maxTotalBees).toBe(10);

    // Invalid global population caps rejected
    for (const badCap of [0, -1, 2001, 12.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => createSimulationConfig({ population: { maxFlowers: badCap } })).toThrow();
      expect(() => createSimulationConfig({ population: { maxBees: badCap } })).toThrow();
    }

    // Invalid daily collection rest target rejected
    for (const badTarget of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() =>
        createSimulationConfig({ nectar: { beeDailyCollectionRestTarget: badTarget } }),
      ).toThrow();
    }
    expect(
      createSimulationConfig({ nectar: { beeDailyCollectionRestTarget: 7 } }).nectar
        .beeDailyCollectionRestTarget,
    ).toBe(7);

    expect(() => createSimulationConfig({ time: { supportedSpeeds: [] } })).toThrow();
    expect(() =>
      createSimulationConfig({ genetics: { flower: { reproductiveInvestmentMin: 0.8, reproductiveInvestmentMax: 0.4 } } }),
    ).toThrow();
    expect(() =>
      createSimulationConfig({ reproduction: { minGeneticCompatibility: 0.9, maxGeneticCompatibility: 0.5 } }),
    ).toThrow();
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: 0 } }),
    ).toThrow();
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: -2 } }),
    ).toThrow();
    expect(() =>
      createSimulationConfig({ behavior: { flightSpeedMultiplier: Number.NaN } }),
    ).toThrow();
  });

  it('FND-06: interleaved consumption of independent PRNG instances does not cross-contaminate', () => {
    const baselineA = createSeededRng('alpha');
    const baselineB = createSeededRng('beta');
    const expectedA = Array.from({ length: 50 }, () => baselineA.next());
    const expectedB = Array.from({ length: 50 }, () => baselineB.next());

    const interleavedA = createSeededRng('alpha');
    const interleavedB = createSeededRng('beta');
    const actualA: number[] = [];
    const actualB: number[] = [];

    for (let i = 0; i < 50; i += 1) {
      actualA.push(interleavedA.next());
      actualB.push(interleavedB.next());
      if (i % 3 === 0) {
        // Consume extra draws from a third independent RNG.
        createSeededRng(`noise-${i}`).nextInt(1, 100);
      }
    }

    expect(actualA).toEqual(expectedA);
    expect(actualB).toEqual(expectedB);
  });

  it('FND-09 & FND-10: derived biological scale formulas match full DESIGN.md §2.2, §2.3, §6.2 tables', () => {
    for (const row of FLOWER_WIDTH_TABLE) {
      expect(getFlowerWidth(row.petalSize)).toBeCloseTo(row.width, 12);
      expect(getFlowerRadius(row.petalSize)).toBeCloseTo(row.radius, 12);
    }

    for (const row of FLIGHT_SPEED_TABLE) {
      const speed = getWorldFlightSpeed(row.gene);
      expect(speed).toBeCloseTo(row.unitsPerSecond, 12);
      expect(speed * SPEC.dayDuration).toBeCloseTo(row.distancePerDay, 12);
      expect((speed * SPEC.dayDuration) / SPEC.referenceFlowerWidth).toBeCloseTo(
        row.referenceWidthsPerDay,
        12,
      );
    }

    for (const row of DETECTION_RADIUS_TABLE) {
      expect(getWorldDetectionRadius(row.gene)).toBeCloseTo(row.worldRadius, 12);
    }

    // Exact V2 day phase boundaries (15s dawn / 60s daylight / 15s sunset / 30s night)
    expect(getDayPhase(0)).toBe('dawn');
    expect(getDayPhase(14.95)).toBe('dawn');
    expect(getDayPhase(15)).toBe('daylight');
    expect(getDayPhase(74.95)).toBe('daylight');
    expect(getDayPhase(75)).toBe('sunset');
    expect(getDayPhase(89.95)).toBe('sunset');
    expect(getDayPhase(90)).toBe('night');
    expect(getDayPhase(119.95)).toBe('night');

    // Exact V2 midnight-offset display clock derivation (TEST_PLAN §20.3)
    const clockCases: readonly {
      step: number;
      bioDay: number;
      phase: 'dawn' | 'daylight' | 'sunset' | 'night';
      mmss: string;
    }[] = [
      { step: 0, bioDay: 1, phase: 'dawn', mmss: '00:15' },
      { step: 300, bioDay: 1, phase: 'daylight', mmss: '00:30' },
      { step: 1500, bioDay: 1, phase: 'sunset', mmss: '01:30' },
      { step: 1800, bioDay: 1, phase: 'night', mmss: '01:45' },
      { step: 2099, bioDay: 1, phase: 'night', mmss: '01:59' },
      { step: 2100, bioDay: 2, phase: 'night', mmss: '00:00' },
      { step: 2400, bioDay: 2, phase: 'dawn', mmss: '00:15' },
    ];
    for (const c of clockCases) {
      const clock = computeSimulationClock(c.step);
      expect(clock.biologicalDay).toBe(c.bioDay);
      expect(clock.phase).toBe(c.phase);
      const oracleSeconds = oracleTimeSinceMidnight(clock.stepOfDay);
      expect(clock.timeSinceMidnight).toBeCloseTo(oracleSeconds, 12);
      expect(getTimeSinceMidnight(clock.stepOfDay)).toBeCloseTo(oracleSeconds, 12);
      expect(oracleFormatClockMMSS(clock.timeSinceMidnight)).toBe(c.mmss);
    }

    // Reproductive budget derivation
    for (const ri of [0, 0.25, 0.5, 0.75, 1]) {
      expect(getPollenProduction(ri) + ri).toBeCloseTo(1, 12);
    }

    // Boundary containment exact edge
    expect(isWithinField({ x: 0.2, z: 99.8 }, 0.2, 100, 100)).toBe(true);
    expect(isWithinField({ x: 0.19, z: 50 }, 0.2, 100, 100)).toBe(false);
  });
});

describe('Independent validation fixtures self-tests', () => {
  it('verifies independent oracle tables match exact hand-calculated formulas', () => {
    for (const row of COLOUR_SIMILARITY_TABLE) {
      expect(oracleColourSimilarity(row.a, row.b)).toBeCloseTo(row.expected, 10);
    }
    for (const row of NECTAR_EXTRACTION_TABLE) {
      expect(
        oracleNectarExtractionProbability(
          row.proboscis,
          row.bodyWidth,
          row.corollaDepth,
          row.corollaWidth,
        ),
      ).toBeCloseTo(row.expected, 10);
    }
    for (const ex of COMPATIBILITY_EXAMPLES) {
      expect(flowerGenomeViolations(ex.a)).toEqual([]);
      expect(flowerGenomeViolations(ex.b)).toEqual([]);
      expect(oracleFlowerGeneticDistance(ex.a, ex.b)).toBeCloseTo(ex.distance, 10);
      expect(oracleFlowerGeneticCompatibility(ex.a, ex.b)).toBeCloseTo(ex.compatibility, 10);
    }
  });

  it('verifies all valid genome fixtures obey exact 20-point budgets and invalid ones are rejected', () => {
    expect(flowerGenomeViolations(REFERENCE_FLOWER_GENOME)).toEqual([]);
    expect(flowerGenomeViolations(CENTRED_FLOWER_GENOME)).toEqual([]);
    expect(beeGenomeViolations(REFERENCE_BEE_GENOME)).toEqual([]);
    expect(beeGenomeViolations(CENTRED_BEE_GENOME)).toEqual([]);

    for (const g of BOUNDARY_FLOWER_GENOMES) {
      expect(flowerGenomeViolations(g)).toEqual([]);
    }
    for (const g of BOUNDARY_BEE_GENOMES) {
      expect(beeGenomeViolations(g)).toEqual([]);
    }
    for (const { reason, genome } of INVALID_FLOWER_GENOMES) {
      expect(flowerGenomeViolations(genome).length, `expected invalid: ${reason}`).toBeGreaterThan(0);
    }
    for (const { reason, genome } of INVALID_BEE_GENOMES) {
      expect(beeGenomeViolations(genome).length, `expected invalid: ${reason}`).toBeGreaterThan(0);
    }

    expect(VALID_BEE_PHYSICALS.length).toBeGreaterThan(100);
    expect(VALID_FLOWER_PHYSICALS.length).toBeGreaterThan(100);
    expect(() => makeFlowerGenome({ petalSize: 9 })).toThrow();
    expect(() => makeBeeGenome({ flightSpeed: 9 })).toThrow();
  });

  it('verifies controlled scripted and constant RNG doubles', () => {
    const scripted = createScriptedRng({
      nextValues: [0.1, 0.9],
      boolValues: [true, false],
      intValues: [7, 2],
      onExhausted: 'throw',
    });
    expect(scripted.next()).toBe(0.1);
    expect(scripted.next()).toBe(0.9);
    expect(() => scripted.next()).toThrow(/exhausted/);
    expect(scripted.nextBool(0.5)).toBe(true);
    expect(scripted.nextBool(0.5)).toBe(false);
    expect(scripted.nextBool(0)).toBe(false);
    expect(scripted.nextBool(1)).toBe(true);
    expect(scripted.nextInt(1, 10)).toBe(7);
    expect(scripted.nextInt(1, 10)).toBe(2);

    const constantZero = createConstantRng(0);
    expect(constantZero.nextBool(0.01)).toBe(true);
    expect(constantZero.nextBool(0)).toBe(false);
    expect(constantZero.weightedPick(['a', 'b'], [1, 9])).toBe('a');
  });

  it('verifies ContinuousInvariantMonitor passes valid state and catches injected violations', () => {
    const monitor = new ContinuousInvariantMonitor();
    const snap0 = createValidMinimalSnapshot(0);
    const stats0 = createValidStatsSnapshot(0, 0);
    expect(monitor.check(snap0, [stats0])).toEqual([]);

    // Advance one step validly
    const snap1 = createValidMinimalSnapshot(1);
    expect(monitor.check(snap1, [stats0])).toEqual([]);

    // Canonical diff detects exact divergence
    const canon0 = toCanonicalState(snap0, [stats0]);
    const canon1 = toCanonicalState(snap1, [stats0]);
    expect(findFirstCanonicalDifference(canon0, canon0)).toBeNull();
    expect(findFirstCanonicalDifference(canon0, canon1)).toContain('bees[0].age');

    // Backwards time detected
    const backwardsViolations = monitor.check(snap0, [stats0]);
    expect(backwardsViolations.some((v) => v.invariant === 'monotonic-simulation-time')).toBe(true);

    // Mutated historical snapshot detected
    const mutatedStats0: StatisticsSnapshot = { ...stats0, flowerPopulation: 99 };
    const mutViolations = monitor.check(snap1, [mutatedStats0]);
    expect(mutViolations.some((v) => v.invariant === 'history-immutability')).toBe(true);

    // Overlapping flowers detected
    const base = createValidMinimalSnapshot(0);
    const overlapFlower: Flower = {
      id: 'flower-2',
      genome: REFERENCE_FLOWER_GENOME,
      birthTime: 0,
      position: { x: 51, z: 50 }, // radius 1.2 + 1.2 + 0.1 = 2.5 required, dist=1
      age: 0,
      remainingNectarVisits: 4,
      offspringCount: 0,
    };
    const overlapSnap: SimulationSnapshot = {
      ...base,
      flowers: new Map([...base.flowers.entries(), [overlapFlower.id, overlapFlower]]),
    };
    expect(
      checkSnapshotInvariants(overlapSnap).some((v) => v.invariant === 'flower-non-overlap'),
    ).toBe(true);

    // NaN statistics detected
    const badStats: StatisticsSnapshot = {
      ...stats0,
      flowerTraits: {
        ...stats0.flowerTraits!,
        petalSize: { mean: Number.NaN, stdDev: 0 },
      },
    };
    expect(
      checkStatisticsSnapshotInvariants(badStats, 's', 0).some(
        (v) => v.invariant === 'statistics-finite',
      ),
    ).toBe(true);
  });
});
