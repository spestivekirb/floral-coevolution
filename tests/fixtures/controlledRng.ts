/**
 * Controlled deterministic SeededRng doubles for testing exact probability
 * branches and mutation categories without relying on uncontrolled randomness.
 */
import type { SimulationSeed } from '../../src/shared/types.ts';
import { createSeededRng, type SeededRng } from '../../src/simulation/core/rng.ts';

export interface ScriptedRngOptions {
  readonly seed?: SimulationSeed;
  /** Values returned sequentially by next() (in [0, 1)). */
  readonly nextValues?: readonly number[];
  /** Values returned sequentially by nextFloat(min, max). */
  readonly floatValues?: readonly number[];
  /** Values returned sequentially by nextInt(min, max). */
  readonly intValues?: readonly number[];
  /** Values returned sequentially by nextBool(probability). */
  readonly boolValues?: readonly boolean[];
  /** Index selections returned sequentially by pick / weightedPick. */
  readonly pickIndices?: readonly number[];
  /**
   * Behavior when a scripted queue is exhausted:
   * - 'fallback' (default): delegate to a deterministic SeededRng created from `seed`
   * - 'repeat-last': repeat the last entry in that queue
   * - 'throw': fail immediately if more draws occur than expected
   */
  readonly onExhausted?: 'fallback' | 'repeat-last' | 'throw';
}

export interface ControlledSeededRng extends SeededRng {
  readonly counts: {
    next: number;
    nextFloat: number;
    nextInt: number;
    nextBool: number;
    pick: number;
    weightedPick: number;
  };
}

function takeFromQueue<T>(
  queue: readonly T[] | undefined,
  indexRef: { value: number },
  onExhausted: 'fallback' | 'repeat-last' | 'throw',
  methodName: string,
  fallback: () => T,
): T {
  if (queue !== undefined && queue.length > 0) {
    if (indexRef.value < queue.length) {
      const value = queue[indexRef.value] as T;
      indexRef.value += 1;
      return value;
    }
    if (onExhausted === 'repeat-last') {
      return queue[queue.length - 1] as T;
    }
    if (onExhausted === 'throw') {
      throw new Error(`Scripted RNG exhausted for ${methodName}() after ${queue.length} draws.`);
    }
  } else if (onExhausted === 'throw' && queue !== undefined) {
    throw new Error(`Scripted RNG has empty queue for ${methodName}().`);
  }
  return fallback();
}

/**
 * Creates a SeededRng backed by explicit scripted return queues, falling back
 * to a deterministic Mulberry32 stream when a queue is not provided or runs out.
 */
export function createScriptedRng(options: ScriptedRngOptions = {}): ControlledSeededRng {
  const seed = options.seed ?? 'scripted-rng';
  const fallbackRng = createSeededRng(seed);
  const onExhausted = options.onExhausted ?? 'fallback';

  const idxNext = { value: 0 };
  const idxFloat = { value: 0 };
  const idxInt = { value: 0 };
  const idxBool = { value: 0 };
  const idxPick = { value: 0 };

  const counts = {
    next: 0,
    nextFloat: 0,
    nextInt: 0,
    nextBool: 0,
    pick: 0,
    weightedPick: 0,
  };

  const next = (): number => {
    counts.next += 1;
    const val = takeFromQueue(options.nextValues, idxNext, onExhausted, 'next', () =>
      fallbackRng.next(),
    );
    if (!Number.isFinite(val) || val < 0 || val >= 1) {
      throw new Error(`Scripted next() value must be in [0, 1), got ${val}.`);
    }
    return val;
  };

  const nextFloat = (min: number, max: number): number => {
    counts.nextFloat += 1;
    if (!Number.isFinite(min) || !Number.isFinite(max) || min > max) {
      throw new Error(`Invalid float range: [${min}, ${max}].`);
    }
    if (min === max) {
      return min;
    }
    if (options.floatValues !== undefined) {
      return takeFromQueue(options.floatValues, idxFloat, onExhausted, 'nextFloat', () =>
        fallbackRng.nextFloat(min, max),
      );
    }
    if (options.nextValues !== undefined) {
      return min + next() * (max - min);
    }
    return fallbackRng.nextFloat(min, max);
  };

  const nextInt = (min: number, max: number): number => {
    counts.nextInt += 1;
    if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) {
      throw new Error(`Invalid integer range: [${min}, ${max}].`);
    }
    if (min === max) {
      return min;
    }
    if (options.intValues !== undefined) {
      return takeFromQueue(options.intValues, idxInt, onExhausted, 'nextInt', () =>
        fallbackRng.nextInt(min, max),
      );
    }
    if (options.nextValues !== undefined) {
      return min + Math.floor(next() * (max - min + 1));
    }
    return fallbackRng.nextInt(min, max);
  };

  const nextBool = (probability = 0.5): boolean => {
    counts.nextBool += 1;
    if (!Number.isFinite(probability)) {
      throw new Error(`Invalid probability: ${probability}.`);
    }
    if (probability <= 0) {
      return false;
    }
    if (probability >= 1) {
      return true;
    }
    if (options.boolValues !== undefined) {
      return takeFromQueue(options.boolValues, idxBool, onExhausted, 'nextBool', () =>
        fallbackRng.nextBool(probability),
      );
    }
    if (options.nextValues !== undefined) {
      return next() < probability;
    }
    return fallbackRng.nextBool(probability);
  };

  const pick = <T>(items: readonly T[]): T => {
    counts.pick += 1;
    if (items.length === 0) {
      throw new Error('Cannot pick from an empty array.');
    }
    if (options.pickIndices !== undefined) {
      const idx = takeFromQueue(options.pickIndices, idxPick, onExhausted, 'pick', () =>
        Math.floor(fallbackRng.next() * items.length),
      );
      const clamped = Math.max(0, Math.min(items.length - 1, idx));
      return items[clamped] as T;
    }
    if (options.nextValues !== undefined) {
      return items[Math.floor(next() * items.length)] as T;
    }
    return fallbackRng.pick(items);
  };

  const weightedPick = <T>(items: readonly T[], weights: readonly number[]): T => {
    counts.weightedPick += 1;
    if (items.length === 0 || items.length !== weights.length) {
      throw new Error('Invalid weightedPick arguments.');
    }
    let totalWeight = 0;
    for (const w of weights) {
      if (!Number.isFinite(w) || w < 0) {
        throw new Error(`Invalid weight: ${w}.`);
      }
      totalWeight += w;
    }
    if (!Number.isFinite(totalWeight) || totalWeight <= 0) {
      throw new Error('Total weight must be positive.');
    }
    if (options.pickIndices !== undefined) {
      const idx = takeFromQueue(options.pickIndices, idxPick, onExhausted, 'weightedPick', () => 0);
      return items[Math.max(0, Math.min(items.length - 1, idx))] as T;
    }
    const draw = options.nextValues !== undefined ? next() : fallbackRng.next();
    const threshold = draw * totalWeight;
    let cumulative = 0;
    for (let i = 0; i < items.length; i += 1) {
      cumulative += weights[i] as number;
      if (threshold < cumulative) {
        return items[i] as T;
      }
    }
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if ((weights[i] as number) > 0) {
        return items[i] as T;
      }
    }
    return items[items.length - 1] as T;
  };

  return {
    seed,
    counts,
    next,
    nextFloat,
    nextInt,
    nextBool,
    pick,
    weightedPick,
  };
}

/**
 * Convenience RNG whose next() always returns a constant value in [0, 1).
 * Useful for forcing exact threshold outcomes (e.g. 0.0 -> always succeed when P>0,
 * 0.999999 -> always fail when P<1, or exact mutation-category thresholds).
 */
export function createConstantRng(value: number, seed: SimulationSeed = 'constant-rng'): ControlledSeededRng {
  return createScriptedRng({
    seed,
    nextValues: [value],
    onExhausted: 'repeat-last',
  });
}
