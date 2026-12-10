/**
 * Extended multi-seed headless simulation acceptance runs and performance
 * measurements (TEST_PLAN.md §13.2, §13.4, §14).
 *
 * Routine `npm test` runs a fast 10-day headless performance & telemetry check.
 * Full 5 seeds × 100 simulated days (1,200,000 total steps) runs whenever
 * `RUN_EXTENDED_ACCEPTANCE=1` is set in the environment:
 *
 *   RUN_EXTENDED_ACCEPTANCE=1 npx vitest run tests/acceptance/longDuration.test.ts
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createRealEngine,
  formatViolations,
} from '../fixtures/index.ts';

const STEPS_PER_DAY = 2400;
const DAY_DURATION_SECONDS = 120;

export const EXTENDED_ACCEPTANCE_SEEDS = [
  'acceptance-100d-seed-1',
  'acceptance-100d-seed-2',
  'acceptance-100d-seed-3',
  'acceptance-100d-seed-4',
  'acceptance-100d-seed-5',
] as const;

interface ExperimentSummary {
  readonly seed: string;
  readonly days: number;
  readonly totalSteps: number;
  readonly elapsedMs: number;
  readonly stepsPerSecond: number;
  readonly effectiveSpeedMultiplier: number;
  readonly finalFlowers: number;
  readonly finalBees: number;
  readonly peakFlowers: number;
  readonly peakBees: number;
  readonly totalFlowerBirths: number;
  readonly totalFlowerDeaths: number;
  readonly totalBeeBirths: number;
  readonly totalBeeDeaths: number;
  readonly totalStarvationDeaths: number;
  readonly totalExtractions: number;
  readonly totalPollinations: number;
  readonly totalSpaceFailures: number;
  readonly totalLimitFailures: number;
  readonly flowerExtinctDay: number | null;
  readonly beeExtinctDay: number | null;
}

function runHeadlessExperiment(
  seed: string,
  days: number,
  invariantCheckDaysInterval = 1,
): ExperimentSummary {
  const engine = createRealEngine({ seed });
  const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

  const initViolations = monitor.check(
    engine.getSnapshot(),
    engine.getStatisticsHistory(),
  );
  expect(initViolations, formatViolations(initViolations)).toEqual([]);

  let peakFlowers = engine.getSnapshot().flowers.size;
  let peakBees = engine.getSnapshot().bees.size;

  const startMs = performance.now();
  for (let day = 1; day <= days; day += 1) {
    // Step to darkness (1800), midnight (2100), and sunrise (2400) so nocturnal invariants
    // (0 dark pollinations, 0 post-midnight foraging, resting at hive, sunrise wake) are checked every cycle!
    engine.stepMany(1800);
    const darkStartSnap = engine.getSnapshot();
    const darkStartPollinations = darkStartSnap.dailyEvents.successfulPollinations;

    engine.stepMany(299); // stepOfDay 2099 (last pre-midnight dark step)
    const preMidnightSnap = engine.getSnapshot();
    expect(preMidnightSnap.dailyEvents.successfulPollinations).toBe(darkStartPollinations);

    engine.step(); // stepOfDay 2100 (exact midnight biological boundary)
    const midnightSnap = engine.getSnapshot();
    if (day % invariantCheckDaysInterval === 0 || day === days) {
      const midnightViolations = monitor.check(midnightSnap, engine.getStatisticsHistory());
      expect(midnightViolations, formatViolations(midnightViolations)).toEqual([]);
    }

    engine.stepMany(299); // stepOfDay 2399 (last post-midnight dark step)
    const preSunriseSnap = engine.getSnapshot();
    expect(preSunriseSnap.dailyEvents.successfulPollinations).toBe(0);

    engine.step(); // stepOfDay 0 (exact sunrise)
    const snap = engine.getSnapshot();
    if (snap.flowers.size > peakFlowers) peakFlowers = snap.flowers.size;
    if (snap.bees.size > peakBees) peakBees = snap.bees.size;

    if (day % invariantCheckDaysInterval === 0 || day === days) {
      const violations = monitor.check(snap, engine.getStatisticsHistory());
      expect(violations, formatViolations(violations)).toEqual([]);
    }
  }
  const elapsedMs = performance.now() - startMs;

  const history = engine.getStatisticsHistory();
  expect(history).toHaveLength(days + 1);

  let totalFlowerBirths = 0;
  let totalFlowerDeaths = 0;
  let totalBeeBirths = 0;
  let totalBeeDeaths = 0;
  let totalStarvationDeaths = 0;
  let totalExtractions = 0;
  let totalPollinations = 0;
  let totalSpaceFailures = 0;
  let totalLimitFailures = 0;
  let flowerExtinctDay: number | null = null;
  let beeExtinctDay: number | null = null;

  for (const record of history.slice(1)) {
    totalFlowerBirths += record.events.flowerBirths;
    totalFlowerDeaths += record.events.flowerDeaths;
    totalBeeBirths += record.events.beeBirths;
    totalBeeDeaths += record.events.beeDeaths;
    totalStarvationDeaths += record.events.beeStarvationDeaths;
    totalExtractions += record.events.successfulNectarExtractions;
    totalPollinations += record.events.successfulPollinations;
    totalSpaceFailures += record.events.flowerReproductionSpaceFailures;
    totalLimitFailures += record.events.beeReproductionLimitFailures;

    if (flowerExtinctDay === null && record.flowerPopulation === 0) {
      flowerExtinctDay = record.day;
    }
    if (beeExtinctDay === null && record.beePopulation === 0) {
      beeExtinctDay = record.day;
    }
  }

  const totalSteps = days * STEPS_PER_DAY;
  const elapsedSeconds = Math.max(elapsedMs / 1000, 1e-6);
  const simulatedSeconds = days * DAY_DURATION_SECONDS;
  const finalSnap = engine.getSnapshot();

  return {
    seed,
    days,
    totalSteps,
    elapsedMs,
    stepsPerSecond: totalSteps / elapsedSeconds,
    effectiveSpeedMultiplier: simulatedSeconds / elapsedSeconds,
    finalFlowers: finalSnap.flowers.size,
    finalBees: finalSnap.bees.size,
    peakFlowers,
    peakBees,
    totalFlowerBirths,
    totalFlowerDeaths,
    totalBeeBirths,
    totalBeeDeaths,
    totalStarvationDeaths,
    totalExtractions,
    totalPollinations,
    totalSpaceFailures,
    totalLimitFailures,
    flowerExtinctDay,
    beeExtinctDay,
  };
}

describe('Headless Performance Baseline (TEST_PLAN §14)', () => {
  it('executes 10 simulated days cleanly with valid invariants and positive throughput', () => {
    const summary = runHeadlessExperiment('perf-baseline-10d', 10, 1);

    expect(summary.totalSteps).toBe(24_000);
    expect(summary.stepsPerSecond).toBeGreaterThan(0);
    expect(summary.effectiveSpeedMultiplier).toBeGreaterThan(0);
    expect(summary.totalPollinations).toBe(summary.totalFlowerBirths);
  }, 30_000);
});

const envMap = (
  globalThis as { readonly process?: { readonly env?: Record<string, string | undefined> } }
).process?.env;
const runExtended = envMap?.RUN_EXTENDED_ACCEPTANCE === '1';

describe.runIf(runExtended)(
  'Extended Multi-Seed Acceptance Runs — 5 Seeds × 100 Days (TEST_PLAN §13.2)',
  () => {
    it.each(EXTENDED_ACCEPTANCE_SEEDS)(
      'preserves all continuous invariants across 100 simulated days (240,000 steps) for %s',
      (seed) => {
        const summary = runHeadlessExperiment(seed, 100, 1);

        expect(summary.totalSteps).toBe(240_000);
        expect(summary.totalPollinations).toBe(summary.totalFlowerBirths);

        // Emit structured telemetry for the acceptance report
        console.log(
          `[100d ${summary.seed}] ${summary.elapsedMs.toFixed(0)}ms ` +
            `(${Math.round(summary.stepsPerSecond)} steps/s, ${summary.effectiveSpeedMultiplier.toFixed(0)}x realtime) | ` +
            `final F=${summary.finalFlowers} B=${summary.finalBees} (peak F=${summary.peakFlowers} B=${summary.peakBees}) | ` +
            `births F=${summary.totalFlowerBirths} B=${summary.totalBeeBirths} | ` +
            `deaths F=${summary.totalFlowerDeaths} B=${summary.totalBeeDeaths} (starve=${summary.totalStarvationDeaths}) | ` +
            `ext=${summary.totalExtractions} poll=${summary.totalPollinations} spaceFail=${summary.totalSpaceFailures} limitFail=${summary.totalLimitFailures} | ` +
            `extinctDay F=${summary.flowerExtinctDay ?? 'none'} B=${summary.beeExtinctDay ?? 'none'}`,
        );
      },
      180_000,
    );
  },
);
