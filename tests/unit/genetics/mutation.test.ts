import { describe, expect, it } from 'vitest';
import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
} from '../../../src/shared/config.ts';
import { getPollenProduction } from '../../../src/shared/math.ts';
import type { BeeGenome, FlowerGenome } from '../../../src/shared/types.ts';
import { createSeededRng, type SeededRng } from '../../../src/simulation/core/rng.ts';
import {
  generateBeeGenome,
  generateFlowerGenome,
  getBeePhysicalCost,
  getFlowerPhysicalCost,
  isValidBeeGenome,
  isValidFlowerGenome,
  mutateBeeGenome,
  mutateBeePhysicalTraits,
  mutateFlowerGenome,
  mutateFlowerPhysicalTraits,
  selectPhysicalMutationPoints,
} from '../../../src/simulation/genetics/index.ts';

/**
 * Controlled SeededRng backed by a scripted sequence of [0, 1) draws so tests
 * can deterministically trigger exact mutation categories and branches.
 */
function createScriptedRng(values: readonly number[], fallback = 0.5): SeededRng {
  let index = 0;
  const next = (): number => {
    const value = index < values.length ? values[index] : fallback;
    index += 1;
    return value;
  };

  return {
    seed: 'scripted',
    next,
    nextFloat(min: number, max: number): number {
      return min === max ? min : min + next() * (max - min);
    },
    nextInt(min: number, max: number): number {
      return min === max ? min : min + Math.floor(next() * (max - min + 1));
    },
    nextBool(probability = 0.5): boolean {
      if (probability <= 0) return false;
      if (probability >= 1) return true;
      return next() < probability;
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(next() * items.length)];
    },
    weightedPick<T>(items: readonly T[], weights: readonly number[]): T {
      const total = weights.reduce((acc, w) => acc + w, 0);
      const threshold = next() * total;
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

function beeWeightedL1(a: BeeGenome, b: BeeGenome): number {
  return (
    Math.abs(a.proboscisLength - b.proboscisLength) +
    Math.abs(a.bodyWidth - b.bodyWidth) +
    Math.abs(a.flightSpeed - b.flightSpeed) +
    Math.abs(a.detectionRadius - b.detectionRadius)
  );
}

function flowerWeightedL1(
  a: FlowerGenome,
  b: FlowerGenome,
  nectarCost = DEFAULT_SIMULATION_CONFIG.genetics.flower.nectarProductionCost,
): number {
  return (
    Math.abs(a.petalSize - b.petalSize) +
    Math.abs(a.corollaDepth - b.corollaDepth) +
    Math.abs(a.corollaWidth - b.corollaWidth) +
    Math.abs(a.nectarProduction - b.nectarProduction) * nectarCost
  );
}

describe('mutation category selection (§6.3)', () => {
  it('selects every mutation category cleanly under controlled randomness', () => {
    expect(selectPhysicalMutationPoints(createScriptedRng([0.0]))).toBe(0);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.19]))).toBe(0);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.2]))).toBe(1);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.69]))).toBe(1);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.7]))).toBe(2);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.97]))).toBe(2);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.98]))).toBe(5);
    expect(selectPhysicalMutationPoints(createScriptedRng([0.999]))).toBe(5);
  });

  it('excludes large mutations when allowLarge is false', () => {
    const rng = createSeededRng('no-large-categories');
    const seen = new Set<number>();
    for (let i = 0; i < 2_000; i += 1) {
      const points = selectPhysicalMutationPoints(
        rng,
        DEFAULT_SIMULATION_CONFIG,
        false,
      );
      expect(points).not.toBe(5);
      seen.add(points);
    }
    expect(seen).toEqual(new Set([0, 1, 2]));
  });

  it('follows the 20% / 50% / 28% / 2% distribution across a large seeded sample', () => {
    const rng = createSeededRng('category-distribution');
    const total = 50_000;
    const counts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 5: 0 };

    for (let i = 0; i < total; i += 1) {
      const m = selectPhysicalMutationPoints(rng);
      counts[m] = (counts[m] ?? 0) + 1;
    }

    // Justified 4-sigma binomial tolerances for N = 50,000
    const expected: readonly [number, number][] = [
      [0, 0.2],
      [1, 0.5],
      [2, 0.28],
      [5, 0.02],
    ];
    for (const [magnitude, p] of expected) {
      const observed = counts[magnitude] / total;
      const fourSigma = 4 * Math.sqrt((p * (1 - p)) / total);
      expect(Math.abs(observed - p)).toBeLessThanOrEqual(fourSigma);
    }
  });
});

describe('physical and non-budgeted mutations (GEN-10 through GEN-22)', () => {
  const balancedBee: BeeGenome = Object.freeze({
    preferredColor: Object.freeze({ r: 100, g: 150, b: 200 }),
    colorSelectivity: 0.4,
    proboscisLength: 5,
    bodyWidth: 5,
    flightSpeed: 5,
    detectionRadius: 5,
  });

  const balancedFlower: FlowerGenome = Object.freeze({
    color: Object.freeze({ r: 100, g: 150, b: 200 }),
    petalSize: 6,
    corollaDepth: 5,
    corollaWidth: 5,
    nectarProduction: 2,
    reproductiveInvestment: 0.5,
  });

  it('GEN-10: no physical mutation preserves physical traits exactly', () => {
    const rng = createSeededRng('gen-10');
    const mutatedBee = mutateBeePhysicalTraits(balancedBee, 0, rng);
    expect(beeWeightedL1(balancedBee, mutatedBee)).toBe(0);
    expect(mutatedBee).toEqual(balancedBee);

    const mutatedFlower = mutateFlowerPhysicalTraits(balancedFlower, 0, rng);
    expect(flowerWeightedL1(balancedFlower, mutatedFlower)).toBe(0);
    expect(mutatedFlower).toEqual(balancedFlower);

    // Also via full genome mutation with scripted 0-point physical + no non-budgeted rolls
    const noMutationRng = createScriptedRng([0.05, 0.9, 0.9, 0.9, 0.9]);
    expect(mutateBeeGenome(balancedBee, noMutationRng)).toEqual(balancedBee);

    const noMutationFlowerRng = createScriptedRng([0.05, 0.9, 0.9, 0.9, 0.9]);
    expect(mutateFlowerGenome(balancedFlower, noMutationFlowerRng)).toEqual(
      balancedFlower,
    );
  });

  it('GEN-11, GEN-12, GEN-13: transfers exact M weighted resource points (weighted L1 = 2M) for M = 1, 2, 5', () => {
    const rng = createSeededRng('gen-11-12-13');

    for (const magnitude of [1, 2, 5]) {
      for (let i = 0; i < 300; i += 1) {
        const bee = generateBeeGenome(rng);
        const mutatedBee = mutateBeePhysicalTraits(bee, magnitude, rng);
        expect(isValidBeeGenome(mutatedBee)).toBe(true);
        expect(getBeePhysicalCost(mutatedBee)).toBe(20);
        expect(beeWeightedL1(bee, mutatedBee)).toBe(2 * magnitude);

        const flower = generateFlowerGenome(rng);
        const mutatedFlower = mutateFlowerPhysicalTraits(flower, magnitude, rng);
        expect(isValidFlowerGenome(mutatedFlower)).toBe(true);
        expect(getFlowerPhysicalCost(mutatedFlower)).toBe(20);
        expect(flowerWeightedL1(flower, mutatedFlower)).toBe(2 * magnitude);
      }
    }
  });

  it('GEN-14: preserves bounds and budget when mutating extreme boundary genomes', () => {
    const rng = createSeededRng('gen-14-boundaries');
    const boundaryBees: BeeGenome[] = [
      { ...balancedBee, proboscisLength: 10, bodyWidth: 8, flightSpeed: 1, detectionRadius: 1 },
      { ...balancedBee, proboscisLength: 1, bodyWidth: 1, flightSpeed: 8, detectionRadius: 10 },
      { ...balancedBee, proboscisLength: 10, bodyWidth: 1, flightSpeed: 8, detectionRadius: 1 },
    ];
    const boundaryFlowers: FlowerGenome[] = [
      { ...balancedFlower, petalSize: 10, corollaDepth: 7, corollaWidth: 1, nectarProduction: 1 },
      { ...balancedFlower, petalSize: 10, corollaDepth: 3, corollaWidth: 1, nectarProduction: 3 },
      { ...balancedFlower, petalSize: 1, corollaDepth: 3, corollaWidth: 10, nectarProduction: 3 },
      { ...balancedFlower, petalSize: 1, corollaDepth: 10, corollaWidth: 7, nectarProduction: 1 },
    ];

    for (const bee of boundaryBees) {
      for (const m of [1, 2, 5]) {
        for (let i = 0; i < 50; i += 1) {
          const out = mutateBeePhysicalTraits(bee, m, rng);
          expect(isValidBeeGenome(out)).toBe(true);
          expect(getBeePhysicalCost(out)).toBe(20);
          expect(beeWeightedL1(bee, out)).toBe(2 * m);
        }
      }
    }

    for (const flower of boundaryFlowers) {
      for (const m of [1, 2, 5]) {
        for (let i = 0; i < 50; i += 1) {
          const out = mutateFlowerPhysicalTraits(flower, m, rng);
          expect(isValidFlowerGenome(out)).toBe(true);
          expect(getFlowerPhysicalCost(out)).toBe(20);
          expect(flowerWeightedL1(flower, out)).toBe(2 * m);
        }
      }
    }
  });

  it('GEN-15: one-point flower mutation never changes nectarProduction', () => {
    const rng = createSeededRng('gen-15-one-point-nectar');
    for (let i = 0; i < 1_000; i += 1) {
      const flower = generateFlowerGenome(rng);
      const mutated = mutateFlowerPhysicalTraits(flower, 1, rng);
      expect(isValidFlowerGenome(mutated)).toBe(true);
      expect(mutated.nectarProduction).toBe(flower.nectarProduction);
      expect(flowerWeightedL1(flower, mutated)).toBe(2);
    }
  });

  it('GEN-16: nectar production increase deducts corresponding weighted resource points from other traits', () => {
    const rng = createSeededRng('gen-16-nectar-increase');
    const lowNectarFlower: FlowerGenome = {
      ...balancedFlower,
      petalSize: 6,
      corollaDepth: 6,
      corollaWidth: 6,
      nectarProduction: 1,
    };

    let sawTwoPointIncrease = false;
    let sawFivePointDoubleIncrease = false;

    for (let i = 0; i < 500; i += 1) {
      const m2 = mutateFlowerPhysicalTraits(lowNectarFlower, 2, rng);
      expect(isValidFlowerGenome(m2)).toBe(true);
      expect(flowerWeightedL1(lowNectarFlower, m2)).toBe(4);
      if (m2.nectarProduction === 2) {
        sawTwoPointIncrease = true;
        const nonNectarSumBefore =
          lowNectarFlower.petalSize +
          lowNectarFlower.corollaDepth +
          lowNectarFlower.corollaWidth;
        const nonNectarSumAfter =
          m2.petalSize + m2.corollaDepth + m2.corollaWidth;
        expect(nonNectarSumBefore - nonNectarSumAfter).toBe(2);
      }

      const m5 = mutateFlowerPhysicalTraits(lowNectarFlower, 5, rng);
      expect(isValidFlowerGenome(m5)).toBe(true);
      expect(flowerWeightedL1(lowNectarFlower, m5)).toBe(10);
      if (m5.nectarProduction === 3) {
        sawFivePointDoubleIncrease = true;
        const nonNectarSumBefore =
          lowNectarFlower.petalSize +
          lowNectarFlower.corollaDepth +
          lowNectarFlower.corollaWidth;
        const nonNectarSumAfter =
          m5.petalSize + m5.corollaDepth + m5.corollaWidth;
        expect(nonNectarSumBefore - nonNectarSumAfter).toBe(4);
      }
    }

    expect(sawTwoPointIncrease).toBe(true);
    expect(sawFivePointDoubleIncrease).toBe(true);
  });

  it('GEN-17: nectar production decrease redistributes freed weighted points to other traits', () => {
    const rng = createSeededRng('gen-17-nectar-decrease');
    const highNectarFlower: FlowerGenome = {
      ...balancedFlower,
      petalSize: 5,
      corollaDepth: 5,
      corollaWidth: 4,
      nectarProduction: 3,
    };

    let sawTwoPointDecrease = false;
    let sawFivePointDoubleDecrease = false;

    for (let i = 0; i < 500; i += 1) {
      const m2 = mutateFlowerPhysicalTraits(highNectarFlower, 2, rng);
      expect(isValidFlowerGenome(m2)).toBe(true);
      expect(flowerWeightedL1(highNectarFlower, m2)).toBe(4);
      if (m2.nectarProduction === 2) {
        sawTwoPointDecrease = true;
        const nonNectarBefore =
          highNectarFlower.petalSize +
          highNectarFlower.corollaDepth +
          highNectarFlower.corollaWidth;
        const nonNectarAfter = m2.petalSize + m2.corollaDepth + m2.corollaWidth;
        expect(nonNectarAfter - nonNectarBefore).toBe(2);
      }

      const m5 = mutateFlowerPhysicalTraits(highNectarFlower, 5, rng);
      expect(isValidFlowerGenome(m5)).toBe(true);
      expect(flowerWeightedL1(highNectarFlower, m5)).toBe(10);
      if (m5.nectarProduction === 1) {
        sawFivePointDoubleDecrease = true;
        const nonNectarBefore =
          highNectarFlower.petalSize +
          highNectarFlower.corollaDepth +
          highNectarFlower.corollaWidth;
        const nonNectarAfter = m5.petalSize + m5.corollaDepth + m5.corollaWidth;
        expect(nonNectarAfter - nonNectarBefore).toBe(4);
      }
    }

    expect(sawTwoPointDecrease).toBe(true);
    expect(sawFivePointDoubleDecrease).toBe(true);
  });

  it('GEN-18: falls back cleanly to largest feasible smaller mutation when target magnitude is impossible', () => {
    const rng = createSeededRng('gen-18-fallback');

    // Tight bee bounds [4, 6] around (5, 5, 5, 5): max feasible transfer is 2 (two traits +1, two traits -1)
    const tightBeeConfig = createSimulationConfig({
      genetics: {
        bee: {
          ...DEFAULT_SIMULATION_CONFIG.genetics.bee,
          proboscisLengthMin: 4,
          proboscisLengthMax: 6,
          bodyWidthMin: 4,
          bodyWidthMax: 6,
          flightSpeedMin: 4,
          flightSpeedMax: 6,
          detectionRadiusMin: 4,
          detectionRadiusMax: 6,
        },
      },
    });

    for (let i = 0; i < 50; i += 1) {
      const mutated = mutateBeePhysicalTraits(balancedBee, 5, rng, tightBeeConfig);
      expect(isValidBeeGenome(mutated, tightBeeConfig)).toBe(true);
      expect(getBeePhysicalCost(mutated, tightBeeConfig)).toBe(20);
      expect(beeWeightedL1(balancedBee, mutated)).toBe(4); // falls back from 5 -> 2
    }

    // Completely locked bounds [5, 5] for all bee traits: max feasible transfer is 0
    const lockedBeeConfig = createSimulationConfig({
      genetics: {
        bee: {
          ...DEFAULT_SIMULATION_CONFIG.genetics.bee,
          proboscisLengthMin: 5,
          proboscisLengthMax: 5,
          bodyWidthMin: 5,
          bodyWidthMax: 5,
          flightSpeedMin: 5,
          flightSpeedMax: 5,
          detectionRadiusMin: 5,
          detectionRadiusMax: 5,
        },
      },
    });
    const lockedOut = mutateBeePhysicalTraits(balancedBee, 5, rng, lockedBeeConfig);
    expect(lockedOut).toEqual(balancedBee);

    // Flower where nectar is fixed at 2 and other traits are [5, 6] with (6, 5, 5, 2):
    // max transfer is 1 (6 -> 5 and one of 5 -> 6).
    const tightFlowerConfig = createSimulationConfig({
      environment: {
        ...DEFAULT_SIMULATION_CONFIG.environment,
        referencePetalSize: 5,
      },
      genetics: {
        flower: {
          ...DEFAULT_SIMULATION_CONFIG.genetics.flower,
          petalSizeMin: 5,
          petalSizeMax: 6,
          corollaDepthMin: 5,
          corollaDepthMax: 6,
          corollaWidthMin: 5,
          corollaWidthMax: 6,
          nectarProductionMin: 2,
          nectarProductionMax: 2,
        },
      },
    });
    const tightFlowerMutated = mutateFlowerPhysicalTraits(
      balancedFlower,
      5,
      rng,
      tightFlowerConfig,
    );
    expect(isValidFlowerGenome(tightFlowerMutated, tightFlowerConfig)).toBe(true);
    expect(flowerWeightedL1(balancedFlower, tightFlowerMutated)).toBe(2); // falls back from 5 -> 1
  });

  it('GEN-19: RGB mutation stays within ±15 per channel and clamps to integer [0, 255]', () => {
    const rng = createSeededRng('gen-19-rgb');
    const alwaysMutateNonBudgeted = createSimulationConfig({
      mutation: {
        ...DEFAULT_SIMULATION_CONFIG.mutation,
        noPhysicalMutationProbability: 1,
        smallPhysicalMutationProbability: 0,
        moderatePhysicalMutationProbability: 0,
        largePhysicalMutationProbability: 0,
        nonBudgetedGeneMutationProbability: 1,
      },
    });

    const cornerColors = [
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 255, b: 255 },
      { r: 128, g: 5, b: 250 },
    ];

    for (const color of cornerColors) {
      const flower: FlowerGenome = { ...balancedFlower, color };
      const bee: BeeGenome = { ...balancedBee, preferredColor: color };

      for (let i = 0; i < 200; i += 1) {
        const mf = mutateFlowerGenome(flower, rng, alwaysMutateNonBudgeted);
        expect(isValidFlowerGenome(mf, alwaysMutateNonBudgeted)).toBe(true);
        expect(Math.abs(mf.color.r - color.r)).toBeLessThanOrEqual(15);
        expect(Math.abs(mf.color.g - color.g)).toBeLessThanOrEqual(15);
        expect(Math.abs(mf.color.b - color.b)).toBeLessThanOrEqual(15);

        const mb = mutateBeeGenome(bee, rng, alwaysMutateNonBudgeted);
        expect(isValidBeeGenome(mb, alwaysMutateNonBudgeted)).toBe(true);
        expect(Math.abs(mb.preferredColor.r - color.r)).toBeLessThanOrEqual(15);
        expect(Math.abs(mb.preferredColor.g - color.g)).toBeLessThanOrEqual(15);
        expect(Math.abs(mb.preferredColor.b - color.b)).toBeLessThanOrEqual(15);
      }
    }
  });

  it('GEN-20: bee selectivity mutation stays within ±0.05 and full [0, 1] range', () => {
    const rng = createSeededRng('gen-20-selectivity');
    const alwaysMutate = createSimulationConfig({
      mutation: {
        ...DEFAULT_SIMULATION_CONFIG.mutation,
        noPhysicalMutationProbability: 1,
        smallPhysicalMutationProbability: 0,
        moderatePhysicalMutationProbability: 0,
        largePhysicalMutationProbability: 0,
        nonBudgetedGeneMutationProbability: 1,
      },
    });

    for (const start of [0, 0.6, 1]) {
      const bee: BeeGenome = { ...balancedBee, colorSelectivity: start };
      let sawAboveInitialRange = false;

      for (let i = 0; i < 200; i += 1) {
        const mutated = mutateBeeGenome(bee, rng, alwaysMutate);
        expect(isValidBeeGenome(mutated, alwaysMutate)).toBe(true);
        expect(mutated.colorSelectivity).toBeGreaterThanOrEqual(0);
        expect(mutated.colorSelectivity).toBeLessThanOrEqual(1);
        expect(Math.abs(mutated.colorSelectivity - start)).toBeLessThanOrEqual(
          0.05 + 1e-12,
        );
        if (mutated.colorSelectivity > 0.6) {
          sawAboveInitialRange = true;
        }
      }

      if (start === 0.6) {
        expect(sawAboveInitialRange).toBe(true);
      }
    }
  });

  it('GEN-21: reproductive investment mutation stays within ±0.05, [0, 1], and preserves pollen+repro=1', () => {
    const rng = createSeededRng('gen-21-repro');
    const alwaysMutate = createSimulationConfig({
      mutation: {
        ...DEFAULT_SIMULATION_CONFIG.mutation,
        noPhysicalMutationProbability: 1,
        smallPhysicalMutationProbability: 0,
        moderatePhysicalMutationProbability: 0,
        largePhysicalMutationProbability: 0,
        nonBudgetedGeneMutationProbability: 1,
      },
    });

    for (const start of [0, 0.5, 1]) {
      const flower: FlowerGenome = {
        ...balancedFlower,
        reproductiveInvestment: start,
      };
      for (let i = 0; i < 200; i += 1) {
        const mutated = mutateFlowerGenome(flower, rng, alwaysMutate);
        expect(isValidFlowerGenome(mutated, alwaysMutate)).toBe(true);
        expect(mutated.reproductiveInvestment).toBeGreaterThanOrEqual(0);
        expect(mutated.reproductiveInvestment).toBeLessThanOrEqual(1);
        expect(
          Math.abs(mutated.reproductiveInvestment - start),
        ).toBeLessThanOrEqual(0.05 + 1e-12);
        expect(
          mutated.reproductiveInvestment +
            getPollenProduction(mutated.reproductiveInvestment, alwaysMutate),
        ).toBeCloseTo(1, 12);
      }
    }
  });

  it('GEN-22: mutation never modifies the parent genome or shares mutable nested color references', () => {
    const rng = createSeededRng('gen-22-immutability');
    const beeCopy = structuredClone(balancedBee);
    const flowerCopy = structuredClone(balancedFlower);

    const mutatedBee = mutateBeeGenome(balancedBee, rng);
    const mutatedFlower = mutateFlowerGenome(balancedFlower, rng);

    expect(balancedBee).toEqual(beeCopy);
    expect(balancedFlower).toEqual(flowerCopy);
    expect(mutatedBee.preferredColor).not.toBe(balancedBee.preferredColor);
    expect(mutatedFlower.color).not.toBe(balancedFlower.color);
  });

  it('rejects invalid input genomes and invalid targetPoints', () => {
    const rng = createSeededRng('invalid-inputs');
    const invalidBee: BeeGenome = { ...balancedBee, proboscisLength: 9 };
    const invalidFlower: FlowerGenome = { ...balancedFlower, nectarProduction: 3 };

    expect(() => mutateBeePhysicalTraits(invalidBee, 1, rng)).toThrow();
    expect(() => mutateFlowerPhysicalTraits(invalidFlower, 1, rng)).toThrow();
    expect(() => mutateBeeGenome(invalidBee, rng)).toThrow();
    expect(() => mutateFlowerGenome(invalidFlower, rng)).toThrow();
    expect(() => mutateBeePhysicalTraits(balancedBee, -1, rng)).toThrow();
    expect(() => mutateFlowerPhysicalTraits(balancedFlower, 1.5, rng)).toThrow();
  });
});
