import { describe, expect, it } from 'vitest';
import {
  computeBeeTraitStatistics,
  computeColorDistribution,
  computeFlowerTraitStatistics,
  computeHiveStatistics,
  computeStatisticsSnapshot,
  computeTraitStats,
  createStatisticsRecorder,
} from '../../../src/simulation/analytics/index.ts';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { computeSimulationClock } from '../../../src/shared/math.ts';
import type {
  Bee,
  DailyEventCounters,
  Flower,
  Hive,
  ReadonlyBee,
  RgbColor,
  SimulationSnapshot,
} from '../../../src/shared/types.ts';

function makeFlower(
  id: string,
  overrides: Partial<Flower['genome']> = {},
): Flower {
  return {
    id,
    birthTime: 0,
    position: { x: 10, z: 10 },
    age: 60,
    remainingNectarVisits: 4,
    offspringCount: 0,
    genome: {
      color: { r: 255, g: 0, b: 0 },
      petalSize: 5,
      corollaDepth: 5,
      corollaWidth: 6,
      nectarProduction: 2,
      reproductiveInvestment: 0.4,
      ...overrides,
    },
  };
}

type TestSnapshotBee = Omit<Bee, 'visitedFlowerIdsToday'> & {
  visitedFlowerIdsToday: readonly string[];
};

function makeBee(
  id: string,
  hiveId: string,
  overrides: Partial<Bee['genome']> = {},
): TestSnapshotBee {
  return {
    id,
    hiveId,
    birthTime: 0,
    exemptFromDailySurvival: false,
    age: 120,
    position: { x: 20, z: 20 },
    heading: 0,
    state: 'searching',
    targetFlowerId: null,
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 2,
    dailyNectarCollected: 4,
    lifetimeNectarCollected: 10,
    depositedNectarCredit: 3,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    visitedFlowerIdsToday: [],
    offspringCount: 1,
    genome: {
      preferredColor: { r: 255, g: 0, b: 0 },
      colorSelectivity: 0.5,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
      ...overrides,
    },
  };
}

function makeHive(id: string, overrides: Partial<Hive> = {}): Hive {
  return {
    id,
    position: { x: 50, z: 50 },
    radius: 1.5,
    founderGenome: {
      preferredColor: { r: 255, g: 0, b: 0 },
      colorSelectivity: 0.4,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    dailyBirths: 3,
    dailyDeaths: 1,
    totalDepositedNectar: 25,
    ...overrides,
  };
}

function makeEvents(overrides: Partial<DailyEventCounters> = {}): DailyEventCounters {
  return {
    flowerBirths: 4,
    flowerDeaths: 2,
    beeBirths: 3,
    beeDeaths: 1,
    beeStarvationDeaths: 1,
    totalNectarCollected: 30,
    successfulNectarExtractions: 15,
    failedNectarExtractions: 5,
    successfulPollinations: 6,
    flowerReproductionSpaceFailures: 2,
    beeReproductionLimitFailures: 1,
    ...overrides,
  };
}

function makeSnapshot(params: {
  flowers?: Flower[];
  bees?: ReadonlyBee[];
  hives?: Hive[];
  events?: DailyEventCounters;
  stepCount?: number;
}): SimulationSnapshot {
  const flowers = new Map<string, Flower>();
  for (const f of params.flowers ?? []) {
    flowers.set(f.id, f);
  }
  const bees = new Map<string, ReadonlyBee>();
  for (const b of params.bees ?? []) {
    bees.set(b.id, b);
  }
  const hives = new Map<string, Hive>();
  for (const h of params.hives ?? []) {
    hives.set(h.id, h);
  }

  return {
    seed: 'test-seed',
    config: DEFAULT_SIMULATION_CONFIG,
    clock: computeSimulationClock(params.stepCount ?? 2400, DEFAULT_SIMULATION_CONFIG),
    hives,
    flowers,
    bees,
    dailyEvents: params.events ?? makeEvents(),
  };
}

describe('Analytics Subsystem (ANA-01 through ANA-15)', () => {
  describe('computeTraitStats (ANA-03, ANA-04, ANA-05, ANA-06)', () => {
    it('computes exact arithmetic mean and population stdDev for [2, 4, 6, 8]', () => {
      const stats = computeTraitStats([2, 4, 6, 8]);
      expect(stats.mean).toBe(5);
      expect(stats.stdDev).toBeCloseTo(Math.sqrt(5), 10);
      expect(stats.stdDev).toBeCloseTo(2.236068, 6);
    });

    it('returns stdDev = 0 for a single-organism population (ANA-05)', () => {
      const stats = computeTraitStats([7.5]);
      expect(stats.mean).toBe(7.5);
      expect(stats.stdDev).toBe(0);
      expect(Number.isFinite(stats.mean)).toBe(true);
      expect(Number.isFinite(stats.stdDev)).toBe(true);
    });

    it('returns finite zeros for empty input without NaN or Infinity (ANA-06)', () => {
      const stats = computeTraitStats([]);
      expect(stats.mean).toBe(0);
      expect(stats.stdDev).toBe(0);
      expect(Number.isNaN(stats.mean)).toBe(false);
      expect(Number.isNaN(stats.stdDev)).toBe(false);
    });

    it('returns stdDev = 0 when all values are identical', () => {
      const stats = computeTraitStats([4, 4, 4, 4]);
      expect(stats.mean).toBe(4);
      expect(stats.stdDev).toBe(0);
    });
  });

  describe('computeColorDistribution (ANA-07, ANA-08)', () => {
    it('preserves 5 red, 3 blue, 2 green as three distinct bins without averaging', () => {
      const colors: RgbColor[] = [
        ...Array.from({ length: 5 }, () => ({ r: 255, g: 0, b: 0 })),
        ...Array.from({ length: 3 }, () => ({ r: 0, g: 0, b: 255 })),
        ...Array.from({ length: 2 }, () => ({ r: 0, g: 255, b: 0 })),
      ];

      const bins = computeColorDistribution(colors);
      expect(bins).toHaveLength(3);
      expect(bins[0]).toEqual({ r: 255, g: 0, b: 0, count: 5 });
      expect(bins[1]).toEqual({ r: 0, g: 0, b: 255, count: 3 });
      expect(bins[2]).toEqual({ r: 0, g: 255, b: 0, count: 2 });

      const total = bins.reduce((acc, bin) => acc + bin.count, 0);
      expect(total).toBe(10);
    });

    it('returns empty array for empty input', () => {
      expect(computeColorDistribution([])).toEqual([]);
    });

    it('sorts tied counts deterministically by RGB ascending', () => {
      const bins = computeColorDistribution([
        { r: 0, g: 255, b: 0 },
        { r: 255, g: 0, b: 0 },
        { r: 0, g: 0, b: 255 },
      ]);
      expect(bins).toEqual([
        { r: 0, g: 0, b: 255, count: 1 },
        { r: 0, g: 255, b: 0, count: 1 },
        { r: 255, g: 0, b: 0, count: 1 },
      ]);
    });

    it('throws on invalid non-positive bucketSize', () => {
      expect(() => computeColorDistribution([], 0)).toThrow();
      expect(() => computeColorDistribution([], -16)).toThrow();
      expect(() => computeColorDistribution([], Number.NaN)).toThrow();
    });
  });

  describe('computeFlowerTraitStatistics & computeBeeTraitStatistics', () => {
    it('returns null for empty populations (ANA-06)', () => {
      expect(computeFlowerTraitStatistics([])).toBeNull();
      expect(computeBeeTraitStatistics([])).toBeNull();
    });

    it('includes all flower traits including reproductiveInvestment and derived pollenProduction', () => {
      const f1 = makeFlower('flower-1', {
        color: { r: 200, g: 100, b: 50 },
        petalSize: 4,
        corollaDepth: 6,
        corollaWidth: 6,
        nectarProduction: 2,
        reproductiveInvestment: 0.2,
      });
      const f2 = makeFlower('flower-2', {
        color: { r: 100, g: 200, b: 150 },
        petalSize: 6,
        corollaDepth: 4,
        corollaWidth: 6,
        nectarProduction: 2,
        reproductiveInvestment: 0.8,
      });

      const stats = computeFlowerTraitStatistics([f1, f2], DEFAULT_SIMULATION_CONFIG);
      expect(stats).not.toBeNull();
      if (stats === null) {
        return;
      }

      expect(stats.red.mean).toBe(150);
      expect(stats.red.stdDev).toBe(50);
      expect(stats.green.mean).toBe(150);
      expect(stats.blue.mean).toBe(100);
      expect(stats.petalSize.mean).toBe(5);
      expect(stats.petalSize.stdDev).toBe(1);
      expect(stats.corollaDepth.mean).toBe(5);
      expect(stats.corollaWidth.mean).toBe(6);
      expect(stats.corollaWidth.stdDev).toBe(0);
      expect(stats.nectarProduction.mean).toBe(2);
      expect(stats.reproductiveInvestment.mean).toBeCloseTo(0.5, 10);
      expect(stats.reproductiveInvestment.stdDev).toBeCloseTo(0.3, 10);
      // Derived pollenProduction = 1 - reproductiveInvestment => [0.8, 0.2]
      expect(stats.pollenProduction.mean).toBeCloseTo(0.5, 10);
      expect(stats.pollenProduction.stdDev).toBeCloseTo(0.3, 10);
    });

    it('includes all bee traits', () => {
      const b1 = makeBee('bee-1', 'hive-1', {
        preferredColor: { r: 200, g: 40, b: 20 },
        colorSelectivity: 0.2,
        proboscisLength: 4,
        bodyWidth: 6,
        flightSpeed: 4,
        detectionRadius: 6,
      });
      const b2 = makeBee('bee-2', 'hive-1', {
        preferredColor: { r: 100, g: 80, b: 60 },
        colorSelectivity: 0.6,
        proboscisLength: 6,
        bodyWidth: 4,
        flightSpeed: 6,
        detectionRadius: 4,
      });

      const stats = computeBeeTraitStatistics([b1, b2]);
      expect(stats).not.toBeNull();
      if (stats === null) {
        return;
      }

      expect(stats.preferredRed.mean).toBe(150);
      expect(stats.preferredGreen.mean).toBe(60);
      expect(stats.preferredBlue.mean).toBe(40);
      expect(stats.colorSelectivity.mean).toBeCloseTo(0.4, 10);
      expect(stats.colorSelectivity.stdDev).toBeCloseTo(0.2, 10);
      expect(stats.proboscisLength.mean).toBe(5);
      expect(stats.bodyWidth.mean).toBe(5);
      expect(stats.flightSpeed.mean).toBe(5);
      expect(stats.detectionRadius.mean).toBe(5);
    });
  });

  describe('computeHiveStatistics & computeStatisticsSnapshot (ANA-01, ANA-02, ANA-09..ANA-15)', () => {
    it('computes accurate total and per-hive populations and event counts', () => {
      const h1 = makeHive('hive-1', { dailyBirths: 2, dailyDeaths: 1, totalDepositedNectar: 20 });
      const h2 = makeHive('hive-2', { dailyBirths: 0, dailyDeaths: 3, totalDepositedNectar: 5 });

      const bees = [
        makeBee('bee-1', 'hive-1', { preferredColor: { r: 255, g: 0, b: 0 } }),
        makeBee('bee-2', 'hive-1', { preferredColor: { r: 0, g: 0, b: 255 } }),
      ];
      const flowers = [
        makeFlower('flower-1', { color: { r: 255, g: 0, b: 0 } }),
        makeFlower('flower-2', { color: { r: 0, g: 255, b: 0 } }),
        makeFlower('flower-3', { color: { r: 0, g: 0, b: 255 } }),
      ];

      const events = makeEvents({
        flowerBirths: 7,
        flowerDeaths: 3,
        beeBirths: 2,
        beeDeaths: 4,
        beeStarvationDeaths: 2,
        totalNectarCollected: 42,
        successfulNectarExtractions: 20,
        failedNectarExtractions: 8,
        successfulPollinations: 9,
        flowerReproductionSpaceFailures: 3,
        beeReproductionLimitFailures: 2,
      });

      const snap = makeSnapshot({ flowers, bees, hives: [h1, h2], events });
      const stats = computeStatisticsSnapshot(snap, 1);

      expect(stats.day).toBe(1);
      expect(stats.flowerPopulation).toBe(3);
      expect(stats.beePopulation).toBe(2);
      expect(stats.hives).toHaveLength(2);

      const hive1Stats = stats.hives.find((h) => h.hiveId === 'hive-1');
      const hive2Stats = stats.hives.find((h) => h.hiveId === 'hive-2');
      expect(hive1Stats?.population).toBe(2);
      expect(hive1Stats?.traits).not.toBeNull();
      expect(hive1Stats?.preferredColorDistribution).toHaveLength(2);

      // Extinct hive
      expect(hive2Stats?.population).toBe(0);
      expect(hive2Stats?.traits).toBeNull();
      expect(hive2Stats?.preferredColorDistribution).toEqual([]);

      // Event statistics (ANA-09 through ANA-13)
      expect(stats.events).toEqual(events);
    });

    it('handles completely extinct world without NaN or Infinity (ANA-06)', () => {
      const h1 = makeHive('hive-1', { dailyBirths: 0, dailyDeaths: 0, totalDepositedNectar: 0 });
      const snap = makeSnapshot({
        flowers: [],
        bees: [],
        hives: [h1],
        events: makeEvents({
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
        }),
      });

      const stats = computeStatisticsSnapshot(snap, 5);
      expect(stats.flowerPopulation).toBe(0);
      expect(stats.beePopulation).toBe(0);
      expect(stats.flowerTraits).toBeNull();
      expect(stats.beeTraits).toBeNull();
      expect(stats.flowerColorDistribution).toEqual([]);
      expect(stats.beePreferredColorDistribution).toEqual([]);
      expect(stats.hives[0]?.traits).toBeNull();
    });

    it('produces deep-frozen snapshots that are not mutated by later world changes (ANA-14, ANA-15)', () => {
      const mutableEvents = makeEvents({ flowerBirths: 5, beeBirths: 2 });
      const hive = makeHive('hive-1', { dailyBirths: 2, totalDepositedNectar: 10 });
      const flower = makeFlower('flower-1');
      const bee = makeBee('bee-1', 'hive-1');

      const snap = makeSnapshot({
        flowers: [flower],
        bees: [bee],
        hives: [hive],
        events: mutableEvents,
      });

      const recorded = computeStatisticsSnapshot(snap, 1);

      // Mutate source objects after recording
      mutableEvents.flowerBirths = 999;
      mutableEvents.beeBirths = 888;
      hive.dailyBirths = 777;
      hive.totalDepositedNectar = 666;
      flower.age = 359;
      bee.carriedNectar = 50;

      // Recorded snapshot must remain untouched
      expect(recorded.events.flowerBirths).toBe(5);
      expect(recorded.events.beeBirths).toBe(2);
      expect(recorded.hives[0]?.dailyBirths).toBe(2);
      expect(recorded.hives[0]?.totalDepositedNectar).toBe(10);

      // Deeply frozen
      expect(Object.isFrozen(recorded)).toBe(true);
      expect(Object.isFrozen(recorded.events)).toBe(true);
      expect(Object.isFrozen(recorded.hives)).toBe(true);
      expect(Object.isFrozen(recorded.flowerColorDistribution)).toBe(true);
      expect(Object.isFrozen(recorded.flowerTraits)).toBe(true);
    });

    it('computeHiveStatistics filters only bees belonging to the target hive', () => {
      const h1 = makeHive('hive-1');
      const bees = [
        makeBee('bee-1', 'hive-1', { flightSpeed: 8, proboscisLength: 4, bodyWidth: 4, detectionRadius: 4 }),
        makeBee('bee-2', 'hive-2', { flightSpeed: 2, proboscisLength: 6, bodyWidth: 6, detectionRadius: 6 }),
      ];

      const stats = computeHiveStatistics(h1, bees);
      expect(stats.population).toBe(1);
      expect(stats.traits?.flightSpeed.mean).toBe(8);
      expect(stats.traits?.flightSpeed.stdDev).toBe(0);
    });
  });

  describe('createStatisticsRecorder', () => {
    it('records chronological snapshots, returns latest, and clears cleanly', () => {
      const recorder = createStatisticsRecorder();
      expect(recorder.getHistory()).toEqual([]);
      expect(recorder.getLatest()).toBeNull();

      const snap1 = makeSnapshot({
        flowers: [makeFlower('flower-1')],
        bees: [makeBee('bee-1', 'hive-1')],
        hives: [makeHive('hive-1')],
        stepCount: 2400,
      });
      const snap2 = makeSnapshot({
        flowers: [makeFlower('flower-1'), makeFlower('flower-2')],
        bees: [],
        hives: [makeHive('hive-1')],
        stepCount: 4800,
      });

      const entry1 = recorder.record(snap1, 1);
      const entry2 = recorder.record(snap2, 2);

      const history = recorder.getHistory();
      expect(history).toHaveLength(2);
      expect(history[0]).toBe(entry1);
      expect(history[1]).toBe(entry2);
      expect(history[0]?.day).toBe(1);
      expect(history[1]?.day).toBe(2);
      expect(recorder.getLatest()).toBe(entry2);
      expect(Object.isFrozen(history)).toBe(true);

      recorder.clear();
      expect(recorder.getHistory()).toEqual([]);
      expect(recorder.getLatest()).toBeNull();
    });
  });
});
