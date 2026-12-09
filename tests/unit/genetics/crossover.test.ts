import { describe, expect, it } from 'vitest';
import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
} from '../../../src/shared/config.ts';
import type { BeeGenome, FlowerGenome } from '../../../src/shared/types.ts';
import { createSeededRng, type SeededRng } from '../../../src/simulation/core/rng.ts';
import {
  createBeeOffspringGenome,
  createFlowerOffspringGenome,
  crossoverFlowerGenomes,
  generateFlowerGenome,
  getBeePhysicalCost,
  getFlowerPhysicalCost,
  isValidBeeGenome,
  isValidFlowerGenome,
} from '../../../src/simulation/genetics/index.ts';

function createConstantRng(value: number): SeededRng {
  const next = (): number => value;
  return {
    seed: 'constant',
    next,
    nextFloat(min: number, max: number): number {
      return min === max ? min : min + value * (max - min);
    },
    nextInt(min: number, max: number): number {
      return min === max ? min : min + Math.floor(value * (max - min + 1));
    },
    nextBool(probability = 0.5): boolean {
      if (probability <= 0) return false;
      if (probability >= 1) return true;
      return value < probability;
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(value * items.length)];
    },
    weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
      const total = weights.reduce((acc, w) => acc + w, 0);
      const threshold = value * total;
      let cumulative = 0;
      for (let i = 0; i < items.length; i += 1) {
        cumulative += weights[i];
        if (threshold < cumulative) {
          return items[i];
        }
      }
      return items[items.length - 1];
    },
  };
}

function bruteForceMinimumWeightedSquaredDeviation(
  target: readonly [number, number, number, number],
): number {
  let best = Number.POSITIVE_INFINITY;
  for (let p = 1; p <= 10; p += 1) {
    for (let d = 1; d <= 10; d += 1) {
      for (let w = 1; w <= 10; w += 1) {
        for (let n = 1; n <= 3; n += 1) {
          if (p + d + w + 2 * n !== 20) {
            continue;
          }
          const dev =
            (p - target[0]) ** 2 +
            (d - target[1]) ** 2 +
            (w - target[2]) ** 2 +
            (2 * (n - target[3])) ** 2;
          if (dev < best) {
            best = dev;
          }
        }
      }
    }
  }
  return best;
}

describe('crossover and inheritance (GEN-23 through GEN-29)', () => {
  const parentA: FlowerGenome = Object.freeze({
    color: Object.freeze({ r: 20, g: 100, b: 240 }),
    petalSize: 8,
    corollaDepth: 6,
    corollaWidth: 4,
    nectarProduction: 1,
    reproductiveInvestment: 0.2,
  });

  const parentB: FlowerGenome = Object.freeze({
    color: Object.freeze({ r: 220, g: 40, b: 60 }),
    petalSize: 4,
    corollaDepth: 4,
    corollaWidth: 6,
    nectarProduction: 3,
    reproductiveInvestment: 0.8,
  });

  const parentBee: BeeGenome = Object.freeze({
    preferredColor: Object.freeze({ r: 50, g: 180, b: 90 }),
    colorSelectivity: 0.45,
    proboscisLength: 7,
    bodyWidth: 4,
    flightSpeed: 5,
    detectionRadius: 4,
  });

  it('GEN-23: bee offspring inherits parent genome before mutation', () => {
    const noMutationConfig = createSimulationConfig({
      mutation: {
        ...DEFAULT_SIMULATION_CONFIG.mutation,
        noPhysicalMutationProbability: 1,
        smallPhysicalMutationProbability: 0,
        moderatePhysicalMutationProbability: 0,
        largePhysicalMutationProbability: 0,
        nonBudgetedGeneMutationProbability: 0,
      },
    });
    const rng = createSeededRng('gen-23-no-mutation');
    const unmutatedChild = createBeeOffspringGenome(
      parentBee,
      rng,
      noMutationConfig,
    );
    expect(unmutatedChild).toEqual(parentBee);
    expect(unmutatedChild).not.toBe(parentBee);
    expect(unmutatedChild.preferredColor).not.toBe(parentBee.preferredColor);

    // With standard mutation config, offspring remains valid and can undergo large mutations
    const normalRng = createSeededRng('gen-23-with-mutation');
    let sawFivePoint = false;
    for (let i = 0; i < 1_000; i += 1) {
      const child = createBeeOffspringGenome(parentBee, normalRng);
      expect(isValidBeeGenome(child)).toBe(true);
      expect(getBeePhysicalCost(child)).toBe(20);
      const weightedL1 =
        Math.abs(child.proboscisLength - parentBee.proboscisLength) +
        Math.abs(child.bodyWidth - parentBee.bodyWidth) +
        Math.abs(child.flightSpeed - parentBee.flightSpeed) +
        Math.abs(child.detectionRadius - parentBee.detectionRadius);
      if (weightedL1 === 10) {
        sawFivePoint = true;
      }
    }
    expect(sawFivePoint).toBe(true);
  });

  it('GEN-24: flower crossover blends genetic traits from both parents', () => {
    const midpoint = crossoverFlowerGenomes(
      parentA,
      parentB,
      createConstantRng(0.5),
    );
    expect(isValidFlowerGenome(midpoint)).toBe(true);
    expect(midpoint.color).toEqual({ r: 120, g: 70, b: 150 });
    expect(midpoint.petalSize).toBe(6);
    expect(midpoint.corollaDepth).toBe(5);
    expect(midpoint.corollaWidth).toBe(5);
    expect(midpoint.nectarProduction).toBe(2);
    expect(midpoint.reproductiveInvestment).toBeCloseTo(0.5, 12);

    // Near alpha = 0 leans toward parentB; near alpha = 1 leans toward parentA
    const nearB = crossoverFlowerGenomes(parentA, parentB, createConstantRng(0));
    expect(nearB).toEqual(parentB);

    const nearA = crossoverFlowerGenomes(
      parentA,
      parentB,
      createConstantRng(0.999999),
    );
    expect(nearA.petalSize).toBe(parentA.petalSize);
    expect(nearA.corollaDepth).toBe(parentA.corollaDepth);
    expect(nearA.corollaWidth).toBe(parentA.corollaWidth);
    expect(nearA.nectarProduction).toBe(parentA.nectarProduction);
    expect(nearA.color).toEqual(parentA.color);
    expect(nearA.reproductiveInvestment).toBeCloseTo(
      parentA.reproductiveInvestment,
      5,
    );
  });

  it('GEN-25: unmutated crossover of identical parents preserves all traits exactly', () => {
    const rng = createSeededRng('gen-25-identical');
    for (let i = 0; i < 200; i += 1) {
      const parent = generateFlowerGenome(rng);
      const child = crossoverFlowerGenomes(parent, parent, rng);
      expect(child).toEqual(parent);
      expect(child).not.toBe(parent);
      expect(child.color).not.toBe(parent.color);
    }
  });

  it('GEN-26, GEN-27: crossover rounds integers validly and achieves exact optimal budget-20 projection', () => {
    const rng = createSeededRng('gen-26-27-projection');
    const alphas = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9];

    for (let i = 0; i < 100; i += 1) {
      const a = generateFlowerGenome(rng);
      const b = generateFlowerGenome(rng);
      for (const alpha of alphas) {
        const child = crossoverFlowerGenomes(a, b, createConstantRng(alpha));
        expect(isValidFlowerGenome(child)).toBe(true);
        expect(getFlowerPhysicalCost(child)).toBe(20);

        const target: readonly [number, number, number, number] = [
          a.petalSize === b.petalSize
            ? a.petalSize
            : alpha * a.petalSize + (1 - alpha) * b.petalSize,
          a.corollaDepth === b.corollaDepth
            ? a.corollaDepth
            : alpha * a.corollaDepth + (1 - alpha) * b.corollaDepth,
          a.corollaWidth === b.corollaWidth
            ? a.corollaWidth
            : alpha * a.corollaWidth + (1 - alpha) * b.corollaWidth,
          a.nectarProduction === b.nectarProduction
            ? a.nectarProduction
            : alpha * a.nectarProduction + (1 - alpha) * b.nectarProduction,
        ];

        const achievedDev =
          (child.petalSize - target[0]) ** 2 +
          (child.corollaDepth - target[1]) ** 2 +
          (child.corollaWidth - target[2]) ** 2 +
          (2 * (child.nectarProduction - target[3])) ** 2;
        const optimalDev = bruteForceMinimumWeightedSquaredDeviation(target);
        expect(achievedDev).toBeCloseTo(optimalDev, 9);
      }
    }
  });

  it('GEN-28: repeated crossover and offspring creation keep thousands of offspring genetically valid', () => {
    const rng = createSeededRng('gen-28-stress');
    let currentA = generateFlowerGenome(rng);
    let currentB = generateFlowerGenome(rng);

    for (let i = 0; i < 5_000; i += 1) {
      const crossed = crossoverFlowerGenomes(currentA, currentB, rng);
      expect(isValidFlowerGenome(crossed)).toBe(true);
      expect(getFlowerPhysicalCost(crossed)).toBe(20);

      const offspring = createFlowerOffspringGenome(currentA, currentB, rng);
      expect(isValidFlowerGenome(offspring)).toBe(true);
      expect(getFlowerPhysicalCost(offspring)).toBe(20);

      // Feed offspring back as parents to stress multi-generation inheritance
      currentA = currentB;
      currentB = offspring;
    }
  });

  it('GEN-29: neither parent genome is modified by crossover or offspring creation', () => {
    const rng = createSeededRng('gen-29-parent-protection');
    const snapshotA = structuredClone(parentA);
    const snapshotB = structuredClone(parentB);
    const snapshotBee = structuredClone(parentBee);

    const crossed = crossoverFlowerGenomes(parentA, parentB, rng);
    const flowerChild = createFlowerOffspringGenome(parentA, parentB, rng);
    const beeChild = createBeeOffspringGenome(parentBee, rng);

    expect(parentA).toEqual(snapshotA);
    expect(parentB).toEqual(snapshotB);
    expect(parentBee).toEqual(snapshotBee);
    expect(crossed.color).not.toBe(parentA.color);
    expect(crossed.color).not.toBe(parentB.color);
    expect(flowerChild.color).not.toBe(parentA.color);
    expect(flowerChild.color).not.toBe(parentB.color);
    expect(beeChild.preferredColor).not.toBe(parentBee.preferredColor);
  });

  it('rejects invalid parental genomes', () => {
    const rng = createSeededRng('invalid-parents');
    const invalidFlower: FlowerGenome = { ...parentA, petalSize: 10 };
    const invalidBee: BeeGenome = { ...parentBee, flightSpeed: 10 };

    expect(() => crossoverFlowerGenomes(invalidFlower, parentB, rng)).toThrow();
    expect(() => crossoverFlowerGenomes(parentA, invalidFlower, rng)).toThrow();
    expect(() => createFlowerOffspringGenome(invalidFlower, parentB, rng)).toThrow();
    expect(() => createBeeOffspringGenome(invalidBee, rng)).toThrow();
  });
});
