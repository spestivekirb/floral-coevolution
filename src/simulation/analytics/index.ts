/**
 * Framework-independent analytics and historical statistics subsystem.
 *
 * This module operates strictly on read-only simulation data and must never
 * import React, Three.js, Recharts, browser DOM APIs, or mutate world state.
 */

import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp, getPollenProduction } from '../../shared/math.ts';
import type {
  BeeTraitStatistics,
  ColorBin,
  DeepReadonly,
  EntityId,
  FlowerTraitStatistics,
  HiveStatisticsSnapshot,
  ReadonlyBee,
  ReadonlyDailyEventCounters,
  ReadonlyFlower,
  ReadonlyHive,
  RgbColor,
  SimulationConfig,
  SimulationSnapshot,
  StatisticsSnapshot,
  TraitStats,
} from '../../shared/types.ts';

/** Default RGB channel quantization step used when binning colour distributions. */
export const DEFAULT_COLOR_BUCKET_SIZE = 32;

/** Options for configuring a statistics recorder. */
export interface StatisticsRecorderOptions {
  readonly colorBucketSize?: number;
}

/** Stateful recorder storing chronological immutable StatisticsSnapshot records. */
export interface StatisticsRecorder {
  record(snapshot: SimulationSnapshot, dayNumber: number): StatisticsSnapshot;
  getHistory(): readonly StatisticsSnapshot[];
  getLatest(): StatisticsSnapshot | null;
  clear(): void;
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function normalizeZero(value: number): number {
  return Object.is(value, -0) ? 0 : value;
}

/**
 * Computes the exact arithmetic mean and population standard deviation
 * (`sqrt(sum((x - mean)^2) / N)`) of a numeric sequence.
 *
 * Population standard deviation is used because the simulation observes its
 * entire living population. Returns `{ mean: 0, stdDev: 0 }` for empty input
 * and `stdDev: 0` for single-element input.
 */
export function computeTraitStats(values: readonly number[]): TraitStats {
  const count = values.length;
  if (count === 0) {
    return Object.freeze({ mean: 0, stdDev: 0 });
  }

  let sum = 0;
  for (const value of values) {
    sum += value;
  }
  const mean = sum / count;

  if (count === 1) {
    return Object.freeze({ mean: normalizeZero(mean), stdDev: 0 });
  }

  let squaredDiffSum = 0;
  for (const value of values) {
    const diff = value - mean;
    squaredDiffSum += diff * diff;
  }

  const variance = Math.max(0, squaredDiffSum / count);
  const stdDev = Math.sqrt(variance);

  return Object.freeze({
    mean: normalizeZero(mean),
    stdDev: normalizeZero(stdDev),
  });
}

interface ColorBucketAccumulator {
  sumR: number;
  sumG: number;
  sumB: number;
  count: number;
}

/**
 * Aggregates RGB colours into quantized buckets while preserving distinct
 * multi-modal colour populations rather than collapsing them to a single mean.
 *
 * Each bin stores the rounded mean RGB of the colours placed in that bucket
 * and its count. Bins are sorted deterministically by descending count, then
 * ascending R, G, B.
 */
export function computeColorDistribution(
  colors: Iterable<RgbColor>,
  bucketSize: number = DEFAULT_COLOR_BUCKET_SIZE,
): readonly ColorBin[] {
  if (!Number.isFinite(bucketSize) || bucketSize <= 0) {
    throw new Error(
      `Invalid color bucketSize: ${bucketSize}. Must be a positive finite number.`,
    );
  }

  const buckets = new Map<string, ColorBucketAccumulator>();

  for (const color of colors) {
    const r = Math.round(clamp(color.r, 0, 255));
    const g = Math.round(clamp(color.g, 0, 255));
    const b = Math.round(clamp(color.b, 0, 255));

    const rBucket = Math.floor(r / bucketSize);
    const gBucket = Math.floor(g / bucketSize);
    const bBucket = Math.floor(b / bucketSize);
    const key = `${rBucket}:${gBucket}:${bBucket}`;

    const existing = buckets.get(key);
    if (existing !== undefined) {
      existing.sumR += r;
      existing.sumG += g;
      existing.sumB += b;
      existing.count += 1;
    } else {
      buckets.set(key, { sumR: r, sumG: g, sumB: b, count: 1 });
    }
  }

  const bins: ColorBin[] = [];
  for (const bucket of buckets.values()) {
    bins.push(
      Object.freeze({
        r: Math.round(bucket.sumR / bucket.count),
        g: Math.round(bucket.sumG / bucket.count),
        b: Math.round(bucket.sumB / bucket.count),
        count: bucket.count,
      }),
    );
  }

  bins.sort((a, b) => {
    if (b.count !== a.count) {
      return b.count - a.count;
    }
    if (a.r !== b.r) {
      return a.r - b.r;
    }
    if (a.g !== b.g) {
      return a.g - b.g;
    }
    return a.b - b.b;
  });

  return Object.freeze(bins);
}

/**
 * Computes population-level genetic trait statistics for living flowers,
 * including both stored `reproductiveInvestment` and derived `pollenProduction`.
 * Returns `null` when no living flowers are present.
 */
export function computeFlowerTraitStatistics(
  flowers: Iterable<ReadonlyFlower>,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): FlowerTraitStatistics | null {
  const red: number[] = [];
  const green: number[] = [];
  const blue: number[] = [];
  const petalSize: number[] = [];
  const corollaDepth: number[] = [];
  const corollaWidth: number[] = [];
  const nectarProduction: number[] = [];
  const reproductiveInvestment: number[] = [];
  const pollenProduction: number[] = [];

  for (const flower of flowers) {
    const { genome } = flower;
    red.push(genome.color.r);
    green.push(genome.color.g);
    blue.push(genome.color.b);
    petalSize.push(genome.petalSize);
    corollaDepth.push(genome.corollaDepth);
    corollaWidth.push(genome.corollaWidth);
    nectarProduction.push(genome.nectarProduction);
    reproductiveInvestment.push(genome.reproductiveInvestment);
    pollenProduction.push(
      getPollenProduction(genome.reproductiveInvestment, config),
    );
  }

  if (petalSize.length === 0) {
    return null;
  }

  return deepFreeze<FlowerTraitStatistics>({
    red: computeTraitStats(red),
    green: computeTraitStats(green),
    blue: computeTraitStats(blue),
    petalSize: computeTraitStats(petalSize),
    corollaDepth: computeTraitStats(corollaDepth),
    corollaWidth: computeTraitStats(corollaWidth),
    nectarProduction: computeTraitStats(nectarProduction),
    reproductiveInvestment: computeTraitStats(reproductiveInvestment),
    pollenProduction: computeTraitStats(pollenProduction),
  });
}

/**
 * Computes population-level genetic trait statistics for living bees.
 * Returns `null` when no living bees are present.
 */
export function computeBeeTraitStatistics(
  bees: Iterable<ReadonlyBee>,
): BeeTraitStatistics | null {
  const preferredRed: number[] = [];
  const preferredGreen: number[] = [];
  const preferredBlue: number[] = [];
  const colorSelectivity: number[] = [];
  const proboscisLength: number[] = [];
  const bodyWidth: number[] = [];
  const flightSpeed: number[] = [];
  const detectionRadius: number[] = [];

  for (const bee of bees) {
    const { genome } = bee;
    preferredRed.push(genome.preferredColor.r);
    preferredGreen.push(genome.preferredColor.g);
    preferredBlue.push(genome.preferredColor.b);
    colorSelectivity.push(genome.colorSelectivity);
    proboscisLength.push(genome.proboscisLength);
    bodyWidth.push(genome.bodyWidth);
    flightSpeed.push(genome.flightSpeed);
    detectionRadius.push(genome.detectionRadius);
  }

  if (proboscisLength.length === 0) {
    return null;
  }

  return deepFreeze<BeeTraitStatistics>({
    preferredRed: computeTraitStats(preferredRed),
    preferredGreen: computeTraitStats(preferredGreen),
    preferredBlue: computeTraitStats(preferredBlue),
    colorSelectivity: computeTraitStats(colorSelectivity),
    proboscisLength: computeTraitStats(proboscisLength),
    bodyWidth: computeTraitStats(bodyWidth),
    flightSpeed: computeTraitStats(flightSpeed),
    detectionRadius: computeTraitStats(detectionRadius),
  });
}

/**
 * Computes per-hive population, event, genetic, and preferred-colour statistics.
 */
export function computeHiveStatistics(
  hive: ReadonlyHive,
  bees: Iterable<ReadonlyBee>,
  colorBucketSize: number = DEFAULT_COLOR_BUCKET_SIZE,
): HiveStatisticsSnapshot {
  const hiveBees: ReadonlyBee[] = [];
  const preferredColors: RgbColor[] = [];

  for (const bee of bees) {
    if (bee.hiveId === hive.id) {
      hiveBees.push(bee);
      preferredColors.push(bee.genome.preferredColor);
    }
  }

  return deepFreeze<HiveStatisticsSnapshot>({
    hiveId: hive.id,
    population: hiveBees.length,
    dailyBirths: hive.dailyBirths,
    dailyDeaths: hive.dailyDeaths,
    totalDepositedNectar: hive.totalDepositedNectar,
    traits: computeBeeTraitStatistics(hiveBees),
    preferredColorDistribution: computeColorDistribution(
      preferredColors,
      colorBucketSize,
    ),
  });
}

function copyDailyEvents(
  events: ReadonlyDailyEventCounters,
): ReadonlyDailyEventCounters {
  return Object.freeze({
    flowerBirths: events.flowerBirths,
    flowerDeaths: events.flowerDeaths,
    beeBirths: events.beeBirths,
    beeDeaths: events.beeDeaths,
    beeStarvationDeaths: events.beeStarvationDeaths,
    totalNectarCollected: events.totalNectarCollected,
    successfulNectarExtractions: events.successfulNectarExtractions,
    failedNectarExtractions: events.failedNectarExtractions,
    successfulPollinations: events.successfulPollinations,
    flowerReproductionSpaceFailures: events.flowerReproductionSpaceFailures,
    beeReproductionLimitFailures: events.beeReproductionLimitFailures,
  });
}

/**
 * Computes a deep-frozen, immutable `StatisticsSnapshot` from a read-only
 * `SimulationSnapshot` at the specified simulated day number.
 *
 * Handles empty or extinct populations gracefully without producing `NaN` or
 * `Infinity`, and copies event counters so subsequent simulation steps cannot
 * mutate earlier historical records.
 */
export function computeStatisticsSnapshot(
  snapshot: SimulationSnapshot,
  dayNumber: number,
  colorBucketSize: number = DEFAULT_COLOR_BUCKET_SIZE,
): StatisticsSnapshot {
  const flowers = Array.from(snapshot.flowers.values());
  const bees = Array.from(snapshot.bees.values());

  const flowerColors = flowers.map((flower) => flower.genome.color);
  const beePreferredColors = bees.map((bee) => bee.genome.preferredColor);

  const beesByHive = new Map<EntityId, ReadonlyBee[]>();
  for (const bee of bees) {
    const list = beesByHive.get(bee.hiveId);
    if (list !== undefined) {
      list.push(bee);
    } else {
      beesByHive.set(bee.hiveId, [bee]);
    }
  }

  const hives: HiveStatisticsSnapshot[] = [];
  for (const hive of snapshot.hives.values()) {
    const hiveBees = beesByHive.get(hive.id) ?? [];
    hives.push(computeHiveStatistics(hive, hiveBees, colorBucketSize));
  }

  return deepFreeze<StatisticsSnapshot>({
    day: dayNumber,
    elapsedTime: snapshot.clock.elapsedTime,
    flowerPopulation: flowers.length,
    beePopulation: bees.length,
    flowerTraits: computeFlowerTraitStatistics(flowers, snapshot.config),
    beeTraits: computeBeeTraitStatistics(bees),
    flowerColorDistribution: computeColorDistribution(
      flowerColors,
      colorBucketSize,
    ),
    beePreferredColorDistribution: computeColorDistribution(
      beePreferredColors,
      colorBucketSize,
    ),
    hives,
    events: copyDailyEvents(snapshot.dailyEvents),
  });
}

/**
 * Creates a chronological recorder of immutable `StatisticsSnapshot` entries.
 */
export function createStatisticsRecorder(
  options: StatisticsRecorderOptions = {},
): StatisticsRecorder {
  const colorBucketSize = options.colorBucketSize ?? DEFAULT_COLOR_BUCKET_SIZE;
  if (!Number.isFinite(colorBucketSize) || colorBucketSize <= 0) {
    throw new Error(
      `Invalid colorBucketSize: ${colorBucketSize}. Must be a positive finite number.`,
    );
  }

  const history: StatisticsSnapshot[] = [];

  return {
    record(snapshot: SimulationSnapshot, dayNumber: number): StatisticsSnapshot {
      const entry = computeStatisticsSnapshot(
        snapshot,
        dayNumber,
        colorBucketSize,
      );
      history.push(entry);
      return entry;
    },
    getHistory(): readonly StatisticsSnapshot[] {
      return Object.freeze([...history]);
    },
    getLatest(): StatisticsSnapshot | null {
      return history.at(-1) ?? null;
    },
    clear(): void {
      history.length = 0;
    },
  };
}
