/**
 * Continuous simulation invariant verification across multi-seed short
 * regression runs (TEST_PLAN.md §12, §13.1: 5 seeds × 10 days) and
 * ecological stress scenarios (TEST_PLAN.md §13.3).
 */
import { describe, expect, it } from 'vitest';
import type { DeepPartial, SimulationConfig } from '../../src/shared/types.ts';
import {
  ContinuousInvariantMonitor,
  createRealEngine,
  formatViolations,
} from '../fixtures/index.ts';

const SHORT_REGRESSION_SEEDS = [
  'regression-seed-1',
  'regression-seed-2',
  'regression-seed-3',
  'regression-seed-4',
  'regression-seed-5',
] as const;

const STEPS_PER_DAY = 2400;

function runWithContinuousInvariants(
  seed: string | number,
  days: number,
  _checkIntervalSteps: number,
  config?: DeepPartial<SimulationConfig>,
) {
  const engine = createRealEngine({ seed, config });
  const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

  const initialViolations = monitor.check(
    engine.getSnapshot(),
    engine.getStatisticsHistory(),
  );
  expect(initialViolations, formatViolations(initialViolations)).toEqual([]);

  for (let day = 1; day <= days; day += 1) {
    // Mid-day checkpoint (stepOfDay = 1200)
    engine.stepMany(1200);
    const midSnap = engine.getSnapshot();
    expect(
      monitor.check(midSnap, engine.getStatisticsHistory()),
      formatViolations(monitor.check(midSnap, engine.getStatisticsHistory())),
    ).toEqual([]);

    // Darkness onset (stepOfDay = 1800)
    engine.stepMany(600);
    const darkStartSnap = engine.getSnapshot();
    const darkStartPollinations = darkStartSnap.dailyEvents.successfulPollinations;
    expect(
      monitor.check(darkStartSnap, engine.getStatisticsHistory()),
      formatViolations(monitor.check(darkStartSnap, engine.getStatisticsHistory())),
    ).toEqual([]);

    // Last pre-midnight dark step (stepOfDay = 2099): successfulPollinations is monotonic within bio day,
    // so equality here mathematically proves zero pollinations across all 300 pre-midnight dark steps.
    engine.stepMany(299);
    const preMidnightSnap = engine.getSnapshot();
    expect(preMidnightSnap.dailyEvents.successfulPollinations).toBe(darkStartPollinations);

    // Exact midnight biological boundary (stepOfDay = 2100)
    engine.step();
    const midnightSnap = engine.getSnapshot();
    const midnightViolations = monitor.check(midnightSnap, engine.getStatisticsHistory());
    expect(midnightViolations, formatViolations(midnightViolations)).toEqual([]);

    // Last post-midnight dark step (stepOfDay = 2399): proves zero post-midnight pollinations & zero foraging
    engine.stepMany(299);
    const preSunriseSnap = engine.getSnapshot();
    expect(preSunriseSnap.dailyEvents.successfulPollinations).toBe(0);
    const preSunriseViolations = monitor.check(preSunriseSnap, engine.getStatisticsHistory());
    expect(preSunriseViolations, formatViolations(preSunriseViolations)).toEqual([]);

    // Exact sunrise (stepOfDay = 0): proves every resting bee woke up
    engine.step();
    const sunriseSnap = engine.getSnapshot();
    const sunriseViolations = monitor.check(sunriseSnap, engine.getStatisticsHistory());
    expect(sunriseViolations, formatViolations(sunriseViolations)).toEqual([]);
  }

  return {
    snapshot: engine.getSnapshot(),
    history: engine.getStatisticsHistory(),
  };
}

describe('Continuous Simulation Invariants — Short Multi-Seed Regression (TEST_PLAN §12 & §13.1)', () => {
  it.each(SHORT_REGRESSION_SEEDS)(
    'preserves all 20 continuous invariants over 10 simulated days (24,000 steps) for %s',
    (seed) => {
      const { snapshot, history } = runWithContinuousInvariants(seed, 10, 600);

      expect(snapshot.clock.day).toBe(11);
      expect(snapshot.clock.stepCount).toBe(10 * STEPS_PER_DAY);
      expect(snapshot.clock.stepOfDay).toBe(0);
      expect(history).toHaveLength(11); // Day 0 + Days 1..10
    },
    30_000,
  );
});

describe('Continuous Simulation Invariants — Ecological Stress Scenarios (TEST_PLAN §13.3)', () => {
  const stressScenarios: readonly {
    readonly name: string;
    readonly seed: string;
    readonly days: number;
    readonly config: DeepPartial<SimulationConfig>;
  }[] = [
    {
      name: 'high flower density & tight dispersal',
      seed: 'stress-high-flower-density',
      days: 3,
      config: {
        population: { initialFlowerPatches: 40, flowersPerInitialPatch: 3 },
        placement: { maxSeedDispersalRadius: 3 },
      },
    },
    {
      name: 'hives near maximum living population (48/50) with frequent reproduction',
      seed: 'stress-hive-cap-frequent-repro',
      days: 3,
      config: {
        population: { initialBeesPerHive: 48, maxBeesPerHive: 50, maxDailyBirthsPerHive: 20 },
        nectar: { beeReturnToHiveThreshold: 2 },
        reproduction: { beeReproductionCost: 2, beeReproductionProbability: 1 },
      },
    },
    {
      name: 'crowded offspring placement in compact field',
      seed: 'stress-crowded-placement',
      days: 3,
      config: {
        environment: { fieldWidth: 40, fieldLength: 40 },
        population: { initialFlowerPatches: 12, flowersPerInitialPatch: 3, hiveCount: 2, initialBeesPerHive: 20 },
      },
    },
    {
      name: 'scarce nectar & strict survival threshold',
      seed: 'stress-scarce-nectar',
      days: 3,
      config: {
        nectar: { dailyNectarVisitsPerFlower: 1 },
        lifespan: { beeMinDailyNectar: 5 },
      },
    },
    {
      name: 'highly selective bee populations',
      seed: 'stress-high-selectivity',
      days: 3,
      config: {
        genetics: {
          bee: { initialColorSelectivityMin: 0.9, initialColorSelectivityMax: 0.99 },
        },
      },
    },
    {
      name: 'low flower genetic compatibility',
      seed: 'stress-low-compatibility',
      days: 3,
      config: {
        reproduction: { minGeneticCompatibility: 0.05, maxGeneticCompatibility: 0.2 },
      },
    },
    {
      name: 'complete population extinction (zero initial flowers)',
      seed: 'stress-extinction',
      days: 3,
      config: {
        population: { initialFlowerPatches: 0 },
      },
    },
  ];

  it.each(stressScenarios)(
    'preserves all continuous invariants under stress scenario: $name',
    ({ seed, days, config }) => {
      const { snapshot, history } = runWithContinuousInvariants(
        seed,
        days,
        400,
        config,
      );
      expect(snapshot.clock.day).toBe(days + 1);
      expect(history).toHaveLength(days + 1);
    },
    20_000,
  );
});
