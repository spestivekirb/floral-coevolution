import { describe, expect, it } from 'vitest';
import { createSeededRng } from '../../src/simulation/core/rng.ts';

describe('createSeededRng', () => {
  it('produces identical sequences for the same numeric seed', () => {
    const rngA = createSeededRng(42);
    const rngB = createSeededRng(42);

    const seqA = Array.from({ length: 100 }, () => rngA.next());
    const seqB = Array.from({ length: 100 }, () => rngB.next());

    expect(seqA).toEqual(seqB);
  });

  it('produces identical sequences for the same string seed', () => {
    const rngA = createSeededRng('floral-coevolution-seed');
    const rngB = createSeededRng('floral-coevolution-seed');

    const seqA = Array.from({ length: 100 }, () => rngA.next());
    const seqB = Array.from({ length: 100 }, () => rngB.next());

    expect(seqA).toEqual(seqB);
  });

  it('produces distinct sequences for different seeds, including adjacent integers', () => {
    const rng0 = createSeededRng(0);
    const rng1 = createSeededRng(1);
    const rng2 = createSeededRng('seed-a');
    const rng3 = createSeededRng('seed-b');

    const seq0 = Array.from({ length: 20 }, () => rng0.next());
    const seq1 = Array.from({ length: 20 }, () => rng1.next());
    const seq2 = Array.from({ length: 20 }, () => rng2.next());
    const seq3 = Array.from({ length: 20 }, () => rng3.next());

    expect(seq0).not.toEqual(seq1);
    expect(seq2).not.toEqual(seq3);
  });

  it('keeps next() values within [0, 1)', () => {
    const rng = createSeededRng(12345);
    for (let i = 0; i < 1000; i += 1) {
      const value = rng.next();
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('keeps nextFloat(min, max) values within [min, max)', () => {
    const rng = createSeededRng(99);
    for (let i = 0; i < 500; i += 1) {
      const value = rng.nextFloat(-10, 25);
      expect(value).toBeGreaterThanOrEqual(-10);
      expect(value).toBeLessThan(25);
    }
    expect(rng.nextFloat(5, 5)).toBe(5);
  });

  it('covers inclusive integer bounds in nextInt(min, max)', () => {
    const rng = createSeededRng(7);
    const seen = new Set<number>();

    for (let i = 0; i < 500; i += 1) {
      const value = rng.nextInt(1, 5);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(5);
      seen.add(value);
    }

    expect(seen).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(rng.nextInt(3, 3)).toBe(3);
  });

  it('handles probability edge cases in nextBool', () => {
    const rng = createSeededRng(123);
    for (let i = 0; i < 50; i += 1) {
      expect(rng.nextBool(0)).toBe(false);
      expect(rng.nextBool(-0.1)).toBe(false);
      expect(rng.nextBool(1)).toBe(true);
      expect(rng.nextBool(1.1)).toBe(true);
    }
  });

  it('handles edge-case seeds deterministically without unwanted collisions', () => {
    const emptyA = createSeededRng('');
    const emptyB = createSeededRng('');
    expect(emptyA.next()).toBe(emptyB.next());

    const unicodeA = createSeededRng('🐝🌸');
    const unicodeB = createSeededRng('🐝🌸');
    expect(unicodeA.next()).toBe(unicodeB.next());

    const negZero = createSeededRng(-0);
    const posZero = createSeededRng(0);
    expect(negZero.next()).toBe(posZero.next());

    const negOne = createSeededRng(-1);
    const maxUint32 = createSeededRng(4294967295);
    expect(Array.from({ length: 10 }, () => negOne.next())).not.toEqual(
      Array.from({ length: 10 }, () => maxUint32.next()),
    );

    const floatA = createSeededRng(3.14159);
    const floatB = createSeededRng(3.14159);
    expect(floatA.next()).toBe(floatB.next());
  });

  it('handles single-element pick and single-positive-weight weightedPick', () => {
    const rng = createSeededRng('single-element');
    for (let i = 0; i < 20; i += 1) {
      expect(rng.pick(['only'])).toBe('only');
      expect(rng.weightedPick(['x', 'y', 'z'], [0, 5, 0])).toBe('y');
    }
  });

  it('picks items deterministically and respects weights in weightedPick', () => {
    const items = ['a', 'b', 'c'] as const;
    const weights = [0, 1, 9];

    const rngA = createSeededRng('weights-test');
    const rngB = createSeededRng('weights-test');

    const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 1000; i += 1) {
      const chosenA = rngA.weightedPick(items, weights);
      const chosenB = rngB.weightedPick(items, weights);
      expect(chosenA).toBe(chosenB);
      counts[chosenA] = (counts[chosenA] ?? 0) + 1;
    }

    expect(counts.a).toBe(0);
    expect(counts.b).toBeGreaterThan(50);
    expect(counts.c).toBeGreaterThan(counts.b);
  });

  it('throws on invalid seeds, ranges, overflow, or empty collections', () => {
    expect(() => createSeededRng(Number.NaN)).toThrow();
    expect(() => createSeededRng(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => createSeededRng(Number.NEGATIVE_INFINITY)).toThrow();

    const rng = createSeededRng(1);
    expect(() => rng.nextFloat(10, 5)).toThrow();
    expect(() => rng.nextFloat(-1e308, 1e308)).toThrow();
    expect(() => rng.nextInt(1.5, 5)).toThrow();
    expect(() => rng.nextInt(5, 2)).toThrow();
    expect(() => rng.nextInt(0, Number.MAX_SAFE_INTEGER)).toThrow();
    expect(() => rng.nextBool(Number.NaN)).toThrow();
    expect(() => rng.nextBool(Number.POSITIVE_INFINITY)).toThrow();
    expect(() => rng.nextBool(Number.NEGATIVE_INFINITY)).toThrow();
    expect(() => rng.pick([])).toThrow();
    expect(() => rng.weightedPick([], [])).toThrow();
    expect(() => rng.weightedPick(['a'], [1, 2])).toThrow();
    expect(() => rng.weightedPick(['a'], [-1])).toThrow();
    expect(() => rng.weightedPick(['a', 'b'], [0, 0])).toThrow();
    expect(() => rng.weightedPick(['a', 'b'], [1e308, 1e308])).toThrow();
  });
});
