import { describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { getPollenProduction } from '../../../src/shared/math.ts';
import type { BeeGenome } from '../../../src/shared/types.ts';
import { createSeededRng } from '../../../src/simulation/core/rng.ts';
import {
  generateBeeGenome,
  generateFlowerGenome,
  generateFounderBeeGenome,
  generateInitialWorkerGenome,
  getBeePhysicalCost,
  getFlowerPhysicalCost,
  isValidBeeGenome,
  isValidFlowerGenome,
} from '../../../src/simulation/genetics/index.ts';

function beePhysicalTransfer(a: BeeGenome, b: BeeGenome): number {
  const weightedL1 =
    Math.abs(a.proboscisLength - b.proboscisLength) +
    Math.abs(a.bodyWidth - b.bodyWidth) +
    Math.abs(a.flightSpeed - b.flightSpeed) +
    Math.abs(a.detectionRadius - b.detectionRadius);
  return weightedL1 / 2;
}

describe('genome generation (GEN-01 through GEN-09)', () => {
  it('GEN-01, GEN-03, GEN-04, GEN-07: generates 10,000 valid bee genomes with exact budget 20', () => {
    const rng = createSeededRng('gen-01-bees');
    const seenProboscis = new Set<number>();
    const seenBody = new Set<number>();
    const seenSpeed = new Set<number>();
    const seenDetection = new Set<number>();

    for (let i = 0; i < 10_000; i += 1) {
      const bee = generateBeeGenome(rng);
      expect(getBeePhysicalCost(bee)).toBe(20);
      expect(isValidBeeGenome(bee)).toBe(true);

      // GEN-03: integer physical trait bounds [1, 10]
      for (const value of [
        bee.proboscisLength,
        bee.bodyWidth,
        bee.flightSpeed,
        bee.detectionRadius,
      ]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(10);
      }

      // GEN-04: integer RGB bounds [0, 255]
      for (const channel of [
        bee.preferredColor.r,
        bee.preferredColor.g,
        bee.preferredColor.b,
      ]) {
        expect(Number.isInteger(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }

      // GEN-07: default initial colour selectivity range [0, 0.6]
      expect(bee.colorSelectivity).toBeGreaterThanOrEqual(
        DEFAULT_SIMULATION_CONFIG.genetics.bee.initialColorSelectivityMin,
      );
      expect(bee.colorSelectivity).toBeLessThanOrEqual(
        DEFAULT_SIMULATION_CONFIG.genetics.bee.initialColorSelectivityMax,
      );

      seenProboscis.add(bee.proboscisLength);
      seenBody.add(bee.bodyWidth);
      seenSpeed.add(bee.flightSpeed);
      seenDetection.add(bee.detectionRadius);
    }

    // All integer trait levels 1..10 should be sampled in 10,000 uniform draws
    expect(seenProboscis.size).toBe(10);
    expect(seenBody.size).toBe(10);
    expect(seenSpeed.size).toBe(10);
    expect(seenDetection.size).toBe(10);
  });

  it('GEN-07: supports sampling bee colour selectivity across the full [0, 1] range', () => {
    const rng = createSeededRng('gen-07-full-range');
    let sawAboveInitialMax = false;

    for (let i = 0; i < 500; i += 1) {
      const bee = generateBeeGenome(rng, DEFAULT_SIMULATION_CONFIG, {
        useInitialSelectivityRange: false,
      });
      expect(bee.colorSelectivity).toBeGreaterThanOrEqual(0);
      expect(bee.colorSelectivity).toBeLessThanOrEqual(1);
      if (bee.colorSelectivity > 0.6) {
        sawAboveInitialMax = true;
      }
    }

    expect(sawAboveInitialMax).toBe(true);
  });

  it('GEN-02, GEN-03, GEN-04, GEN-05, GEN-06: generates 10,000 valid flower genomes with exact weighted budget 20', () => {
    const rng = createSeededRng('gen-02-flowers');
    const seenNectar = new Set<number>();
    const seenPetal = new Set<number>();

    for (let i = 0; i < 10_000; i += 1) {
      const flower = generateFlowerGenome(rng);
      expect(getFlowerPhysicalCost(flower)).toBe(20);
      expect(isValidFlowerGenome(flower)).toBe(true);

      // GEN-03: physical trait integer bounds
      for (const value of [
        flower.petalSize,
        flower.corollaDepth,
        flower.corollaWidth,
      ]) {
        expect(Number.isInteger(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(1);
        expect(value).toBeLessThanOrEqual(10);
      }

      // GEN-05: nectar production bounds [1, 3]
      expect(Number.isInteger(flower.nectarProduction)).toBe(true);
      expect(flower.nectarProduction).toBeGreaterThanOrEqual(1);
      expect(flower.nectarProduction).toBeLessThanOrEqual(3);

      // GEN-04: integer RGB bounds [0, 255]
      for (const channel of [flower.color.r, flower.color.g, flower.color.b]) {
        expect(Number.isInteger(channel)).toBe(true);
        expect(channel).toBeGreaterThanOrEqual(0);
        expect(channel).toBeLessThanOrEqual(255);
      }

      // GEN-06: reproductive investment + pollen production == 1
      const pollen = getPollenProduction(flower.reproductiveInvestment);
      expect(flower.reproductiveInvestment).toBeGreaterThanOrEqual(0);
      expect(flower.reproductiveInvestment).toBeLessThanOrEqual(1);
      expect(pollen).toBeGreaterThanOrEqual(0);
      expect(pollen).toBeLessThanOrEqual(1);
      expect(flower.reproductiveInvestment + pollen).toBeCloseTo(1, 12);

      seenNectar.add(flower.nectarProduction);
      seenPetal.add(flower.petalSize);
    }

    expect(seenNectar).toEqual(new Set([1, 2, 3]));
    expect(seenPetal.size).toBe(10);
  });

  it('GEN-08: generates valid founder bee genomes within initial selectivity range', () => {
    const rng = createSeededRng('gen-08-founders');
    for (let i = 0; i < 500; i += 1) {
      const founder = generateFounderBeeGenome(rng);
      expect(isValidBeeGenome(founder)).toBe(true);
      expect(getBeePhysicalCost(founder)).toBe(20);
      expect(founder.colorSelectivity).toBeGreaterThanOrEqual(0);
      expect(founder.colorSelectivity).toBeLessThanOrEqual(0.6);
    }
  });

  it('GEN-09: initial workers only receive 0/1/2-point physical mutations, never 5-point, and never mutate founder', () => {
    const rng = createSeededRng('gen-09-initial-workers');
    const founder: BeeGenome = Object.freeze({
      preferredColor: Object.freeze({ r: 128, g: 128, b: 128 }),
      colorSelectivity: 0.3,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    const founderSnapshot = structuredClone(founder);

    const observedTransfers = new Set<number>();
    let sawPreferenceChange = false;

    for (let i = 0; i < 3_000; i += 1) {
      const worker = generateInitialWorkerGenome(founder, rng);
      expect(isValidBeeGenome(worker)).toBe(true);
      expect(getBeePhysicalCost(worker)).toBe(20);
      expect(worker.preferredColor).not.toBe(founder.preferredColor);

      const transfer = beePhysicalTransfer(founder, worker);
      expect([0, 1, 2]).toContain(transfer);
      expect(transfer).not.toBe(5);
      observedTransfers.add(transfer);

      if (
        worker.preferredColor.r !== founder.preferredColor.r ||
        worker.preferredColor.g !== founder.preferredColor.g ||
        worker.preferredColor.b !== founder.preferredColor.b ||
        worker.colorSelectivity !== founder.colorSelectivity
      ) {
        sawPreferenceChange = true;
      }
    }

    expect(observedTransfers).toEqual(new Set([0, 1, 2]));
    expect(sawPreferenceChange).toBe(true);
    expect(founder).toEqual(founderSnapshot);
  });

  it('produces identical genomes for identical PRNG seeds', () => {
    const rngA = createSeededRng('determinism-seed');
    const rngB = createSeededRng('determinism-seed');

    for (let i = 0; i < 50; i += 1) {
      expect(generateFlowerGenome(rngA)).toEqual(generateFlowerGenome(rngB));
      const founderA = generateFounderBeeGenome(rngA);
      const founderB = generateFounderBeeGenome(rngB);
      expect(founderA).toEqual(founderB);
      expect(generateInitialWorkerGenome(founderA, rngA)).toEqual(
        generateInitialWorkerGenome(founderB, rngB),
      );
    }
  });
});
