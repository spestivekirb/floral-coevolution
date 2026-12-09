import type { SimulationSeed } from '../../shared/types.ts';

/**
 * Deterministic pseudorandom number generator interface used by all
 * simulation subsystems. Simulation code must never call Math.random().
 */
export interface SeededRng {
  /** Original seed used to initialize this generator. */
  readonly seed: SimulationSeed;

  /** Returns a uniformly distributed float in [0, 1). */
  next(): number;

  /** Returns a uniformly distributed float in [min, max). */
  nextFloat(min: number, max: number): number;

  /** Returns a uniformly distributed integer in [min, max] (inclusive). */
  nextInt(min: number, max: number): number;

  /** Returns true with the given probability (default 0.5). */
  nextBool(probability?: number): boolean;

  /** Uniformly selects one element from a non-empty array. */
  pick<T>(items: readonly T[]): T;

  /**
   * Selects one element from a non-empty array according to non-negative
   * weights matching the length of items.
   */
  weightedPick<T>(items: readonly T[], weights: readonly number[]): T;
}

/**
 * Converts a numeric or string seed into a well-dispersed 32-bit unsigned
 * integer using FNV-1a (for strings) and a Murmur3-style avalanche finalizer.
 */
function normalizeSeed(seed: SimulationSeed): number {
  let h: number;

  if (typeof seed === 'number') {
    if (!Number.isFinite(seed)) {
      throw new Error('Simulation seed must be a finite number or string.');
    }
    if (Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff) {
      h = seed >>> 0;
    } else {
      // Hash negative, non-integer, or out-of-range finite numbers via canonical string.
      return normalizeSeed(String(seed));
    }
  } else {
    // 32-bit FNV-1a hash
    h = 2166136261;
    for (let i = 0; i < seed.length; i += 1) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h = h >>> 0;
  }

  // Avalanche mix so adjacent seeds (e.g. 0, 1, 2) produce uncorrelated streams.
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;

  return h >>> 0;
}

/**
 * Creates a deterministic SeededRng backed by the Mulberry32 PRNG.
 *
 * Mulberry32 uses only 32-bit integer arithmetic (`Math.imul` and bitwise
 * operations), guaranteeing identical output across JS runtimes and platforms.
 */
export function createSeededRng(seed: SimulationSeed): SeededRng {
  let state = normalizeSeed(seed);

  const next = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const nextFloat = (min: number, max: number): number => {
    if (
      !Number.isFinite(min) ||
      !Number.isFinite(max) ||
      min > max ||
      !Number.isFinite(max - min)
    ) {
      throw new Error(`Invalid float range: [${min}, ${max}].`);
    }
    if (min === max) {
      return min;
    }
    return min + next() * (max - min);
  };

  const nextInt = (min: number, max: number): number => {
    if (
      !Number.isSafeInteger(min) ||
      !Number.isSafeInteger(max) ||
      min > max ||
      !Number.isSafeInteger(max - min + 1)
    ) {
      throw new Error(`Invalid integer range: [${min}, ${max}].`);
    }
    if (min === max) {
      return min;
    }
    return min + Math.floor(next() * (max - min + 1));
  };

  const nextBool = (probability = 0.5): boolean => {
    if (!Number.isFinite(probability)) {
      throw new Error(`Invalid probability: ${probability}.`);
    }
    if (probability <= 0) {
      return false;
    }
    if (probability >= 1) {
      return true;
    }
    return next() < probability;
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array.');
    }
    const index = Math.floor(next() * items.length);
    return items[index] as T;
  };

  const weightedPick = <T>(
    items: readonly T[],
    weights: readonly number[],
  ): T => {
    if (items.length === 0) {
      throw new Error('Cannot weightedPick from an empty array.');
    }
    if (items.length !== weights.length) {
      throw new Error(
        `Items length (${items.length}) must match weights length (${weights.length}).`,
      );
    }

    let totalWeight = 0;
    for (let i = 0; i < weights.length; i += 1) {
      const w = weights[i] as number;
      if (!Number.isFinite(w) || w < 0) {
        throw new Error(`Invalid weight at index ${i}: ${w}.`);
      }
      totalWeight += w;
    }

    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new Error('Total weight must be a finite positive number.');
    }

    const threshold = next() * totalWeight;
    let cumulative = 0;
    for (let i = 0; i < items.length; i += 1) {
      cumulative += weights[i] as number;
      if (threshold < cumulative) {
        return items[i] as T;
      }
    }

    // Fallback for floating-point rounding at the upper boundary.
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if ((weights[i] as number) > 0) {
        return items[i] as T;
      }
    }

    return items[items.length - 1] as T;
  };

  return {
    seed,
    next,
    nextFloat,
    nextInt,
    nextBool,
    pick,
    weightedPick,
  };
}
