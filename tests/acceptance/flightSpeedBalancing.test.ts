/**
 * V1 §16 Comparative Flight Speed Balancing Experiment.
 *
 * Evaluates flightSpeedMultiplier ∈ {1.0, 2.0, 3.0, 4.0} across multiple
 * deterministic seeds without modifying the authorized default of 3.0.
 *
 * Routine `npm test` runs a fast 5-day smoke comparison (1.0x vs 3.0x).
 * The full 4-multiplier × 5-seed × 30-day comparative matrix executes when
 * `RUN_EXTENDED_ACCEPTANCE=1` is set:
 *
 *   RUN_EXTENDED_ACCEPTANCE=1 npx vitest run tests/acceptance/flightSpeedBalancing.test.ts
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../src/shared/config.ts';
import {
  ContinuousInvariantMonitor,
  createRealEngine,
  formatViolations,
} from '../fixtures/index.ts';

const BALANCING_SEEDS = [
  'balance-seed-1',
  'balance-seed-2',
  'balance-seed-3',
  'balance-seed-4',
  'balance-seed-5',
] as const;

const MULTIPLIERS = [1.0, 2.0, 3.0, 4.0] as const;

interface SeedBalancingMetrics {
  readonly multiplier: number;
  readonly seed: string;
  readonly days: number;
  readonly finalFlowers: number;
  readonly finalBees: number;
  readonly survivingHives: number;
  readonly peakFlowers: number;
  readonly peakBees: number;
  readonly totalFlowerBirths: number;
  readonly totalBeeBirths: number;
  readonly totalBeeDeaths: number;
  readonly totalStarvationDeaths: number;
  readonly totalNectarCollected: number;
  readonly totalExtractions: number;
  readonly meanMidnightRestingRate: number;
  readonly meanMidnightReturningRate: number;
  readonly flowersSurvived: boolean;
  readonly beesSurvived: boolean;
}

function runBalancingSeed(
  multiplier: number,
  seed: string,
  days: number,
): SeedBalancingMetrics {
  const engine = createRealEngine({
    seed,
    config: { behavior: { flightSpeedMultiplier: multiplier } },
  });
  const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

  let peakFlowers = engine.getSnapshot().flowers.size;
  let peakBees = engine.getSnapshot().bees.size;
  let midnightRestingRateSum = 0;
  let midnightReturningRateSum = 0;
  let midnightSamplesWithBees = 0;

  for (let day = 1; day <= days; day += 1) {
    // Advance to exact midnight (stepOfDay 2100)
    engine.stepMany(2100);
    const midnightSnap = engine.getSnapshot();
    const violations = monitor.check(midnightSnap, engine.getStatisticsHistory());
    expect(violations, formatViolations(violations)).toEqual([]);

    if (midnightSnap.bees.size > 0) {
      let resting = 0;
      let returning = 0;
      for (const bee of midnightSnap.bees.values()) {
        if (bee.state === 'resting_in_hive') resting += 1;
        else if (bee.state === 'returning_to_hive_for_night') returning += 1;
      }
      midnightRestingRateSum += resting / midnightSnap.bees.size;
      midnightReturningRateSum += returning / midnightSnap.bees.size;
      midnightSamplesWithBees += 1;
    }

    // Advance to sunrise (stepOfDay 0)
    engine.stepMany(300);
    const sunriseSnap = engine.getSnapshot();
    if (sunriseSnap.flowers.size > peakFlowers) peakFlowers = sunriseSnap.flowers.size;
    if (sunriseSnap.bees.size > peakBees) peakBees = sunriseSnap.bees.size;

    const sunriseViolations = monitor.check(sunriseSnap, engine.getStatisticsHistory());
    expect(sunriseViolations, formatViolations(sunriseViolations)).toEqual([]);
  }

  const history = engine.getStatisticsHistory();
  let totalFlowerBirths = 0;
  let totalBeeBirths = 0;
  let totalBeeDeaths = 0;
  let totalStarvationDeaths = 0;
  let totalNectarCollected = 0;
  let totalExtractions = 0;

  for (const record of history.slice(1)) {
    totalFlowerBirths += record.events.flowerBirths;
    totalBeeBirths += record.events.beeBirths;
    totalBeeDeaths += record.events.beeDeaths;
    totalStarvationDeaths += record.events.beeStarvationDeaths;
    totalNectarCollected += record.events.totalNectarCollected;
    totalExtractions += record.events.successfulNectarExtractions;
  }

  const finalSnap = engine.getSnapshot();
  const latest = engine.getLatestStatistics()!;
  const survivingHives = latest.hives.filter((h) => h.population > 0).length;

  return {
    multiplier,
    seed,
    days,
    finalFlowers: finalSnap.flowers.size,
    finalBees: finalSnap.bees.size,
    survivingHives,
    peakFlowers,
    peakBees,
    totalFlowerBirths,
    totalBeeBirths,
    totalBeeDeaths,
    totalStarvationDeaths,
    totalNectarCollected,
    totalExtractions,
    meanMidnightRestingRate:
      midnightSamplesWithBees > 0
        ? midnightRestingRateSum / midnightSamplesWithBees
        : 0,
    meanMidnightReturningRate:
      midnightSamplesWithBees > 0
        ? midnightReturningRateSum / midnightSamplesWithBees
        : 0,
    flowersSurvived: finalSnap.flowers.size > 0,
    beesSurvived: finalSnap.bees.size > 0,
  };
}

describe('V1 §16 — Flight Speed Balancing Smoke Check', () => {
  it('preserves default 3.0x multiplier and runs valid comparative telemetry across 1.0x and 3.0x', () => {
    expect(DEFAULT_SIMULATION_CONFIG.behavior.flightSpeedMultiplier).toBe(3.0);
    const m1 = runBalancingSeed(1.0, 'balance-smoke', 5);
    const m3 = runBalancingSeed(3.0, 'balance-smoke', 5);
    expect(m1.days).toBe(5);
    expect(m3.days).toBe(5);
    expect(m3.totalNectarCollected).toBeGreaterThanOrEqual(0);
  }, 20_000);
});

const envMap = (
  globalThis as { readonly process?: { readonly env?: Record<string, string | undefined> } }
).process?.env;
const runExtended = envMap?.RUN_EXTENDED_ACCEPTANCE === '1';

describe.runIf(runExtended)(
  'V1 §16 — Comparative Flight Speed Balancing Matrix (1.0x / 2.0x / 3.0x / 4.0x × 5 Seeds × 30 Days)',
  () => {
    it.each(MULTIPLIERS)(
      'evaluates ecological balancing and strict nocturnal invariants at %sx flight speed multiplier',
      (multiplier) => {
        const results = BALANCING_SEEDS.map((seed) =>
          runBalancingSeed(multiplier, seed, 30),
        );

        const n = results.length;
        const avg = (fn: (r: SeedBalancingMetrics) => number) =>
          results.reduce((s, r) => s + fn(r), 0) / n;

        const beeSurvivalRate = results.filter((r) => r.beesSurvived).length / n;
        const flowerSurvivalRate = results.filter((r) => r.flowersSurvived).length / n;
        const totalDeaths = results.reduce((s, r) => s + r.totalBeeDeaths, 0);
        const totalStarves = results.reduce((s, r) => s + r.totalStarvationDeaths, 0);
        const starvationShare = totalDeaths > 0 ? totalStarves / totalDeaths : 0;

        console.log(
          `[BALANCE ${multiplier.toFixed(1)}x | 5 seeds × 30d] ` +
            `survival B=${(beeSurvivalRate * 100).toFixed(0)}% F=${(flowerSurvivalRate * 100).toFixed(0)}% hives=${avg((r) => r.survivingHives).toFixed(1)}/3 | ` +
            `meanFinal F=${avg((r) => r.finalFlowers).toFixed(0)} B=${avg((r) => r.finalBees).toFixed(0)} (peak F=${avg((r) => r.peakFlowers).toFixed(0)} B=${avg((r) => r.peakBees).toFixed(0)}) | ` +
            `meanBirths F=${avg((r) => r.totalFlowerBirths).toFixed(0)} B=${avg((r) => r.totalBeeBirths).toFixed(0)} | ` +
            `starve=${avg((r) => r.totalStarvationDeaths).toFixed(0)} (${(starvationShare * 100).toFixed(1)}% of deaths) | ` +
            `nectar=${avg((r) => r.totalNectarCollected).toFixed(0)} | ` +
            `midnightRest=${(avg((r) => r.meanMidnightRestingRate) * 100).toFixed(1)}% midnightReturn=${(avg((r) => r.meanMidnightReturningRate) * 100).toFixed(1)}%`,
        );

        expect(results).toHaveLength(n);
      },
      180_000,
    );
  },
);
