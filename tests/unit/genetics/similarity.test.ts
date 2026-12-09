import { describe, expect, it } from 'vitest';
import type { FlowerGenome, RgbColor } from '../../../src/shared/types.ts';
import { createSeededRng } from '../../../src/simulation/core/rng.ts';
import {
  calculateColorSimilarity,
  calculateFlowerGeneticCompatibility,
  calculateFlowerGeneticDistance,
  calculateFlowerGeneticSimilarity,
  generateFlowerGenome,
} from '../../../src/simulation/genetics/index.ts';

describe('colour similarity (§6.5)', () => {
  it('matches all independent numerical reference cases from TEST_PLAN.md §6.5', () => {
    expect(calculateColorSimilarity({ r: 0, g: 0, b: 0 }, { r: 0, g: 0, b: 0 })).toBe(1);
    expect(
      calculateColorSimilarity({ r: 255, g: 255, b: 255 }, { r: 255, g: 255, b: 255 }),
    ).toBe(1);
    expect(
      calculateColorSimilarity({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }),
    ).toBe(0);
    expect(
      calculateColorSimilarity({ r: 255, g: 0, b: 0 }, { r: 0, g: 0, b: 0 }),
    ).toBeCloseTo(0.42265, 5);
    expect(
      calculateColorSimilarity({ r: 255, g: 0, b: 0 }, { r: 0, g: 255, b: 0 }),
    ).toBeCloseTo(0.1835, 5);
  });

  it('is symmetric, bounded in [0, 1], and decreases monotonically with RGB distance', () => {
    const origin: RgbColor = { r: 0, g: 0, b: 0 };
    const s0 = calculateColorSimilarity(origin, { r: 0, g: 0, b: 0 });
    const s1 = calculateColorSimilarity(origin, { r: 64, g: 0, b: 0 });
    const s2 = calculateColorSimilarity(origin, { r: 128, g: 64, b: 0 });
    const s3 = calculateColorSimilarity(origin, { r: 255, g: 255, b: 255 });

    expect(s0).toBeGreaterThan(s1);
    expect(s1).toBeGreaterThan(s2);
    expect(s2).toBeGreaterThan(s3);

    const rng = createSeededRng('color-symmetry');
    for (let i = 0; i < 200; i += 1) {
      const a: RgbColor = {
        r: rng.nextInt(0, 255),
        g: rng.nextInt(0, 255),
        b: rng.nextInt(0, 255),
      };
      const b: RgbColor = {
        r: rng.nextInt(0, 255),
        g: rng.nextInt(0, 255),
        b: rng.nextInt(0, 255),
      };
      const ab = calculateColorSimilarity(a, b);
      const ba = calculateColorSimilarity(b, a);
      expect(ab).toBe(ba);
      expect(ab).toBeGreaterThanOrEqual(0);
      expect(ab).toBeLessThanOrEqual(1);
    }
  });
});

describe('flower genetic compatibility (GEN-30 through GEN-34)', () => {
  const baseFlower: FlowerGenome = {
    color: { r: 100, g: 120, b: 140 },
    petalSize: 6,
    corollaDepth: 5,
    corollaWidth: 5,
    nectarProduction: 2,
    reproductiveInvestment: 0.5,
  };

  it('GEN-30: identical flower genomes have distance 0, similarity 1, and compatibility 0.8', () => {
    expect(calculateFlowerGeneticDistance(baseFlower, baseFlower)).toBe(0);
    expect(calculateFlowerGeneticSimilarity(baseFlower, baseFlower)).toBe(1);
    expect(calculateFlowerGeneticCompatibility(baseFlower, baseFlower)).toBe(0.8);
  });

  it('GEN-31: genetic distance, similarity, and compatibility are symmetric', () => {
    const rng = createSeededRng('gen-31-symmetry');
    for (let i = 0; i < 300; i += 1) {
      const a = generateFlowerGenome(rng);
      const b = generateFlowerGenome(rng);
      expect(calculateFlowerGeneticDistance(a, b)).toBe(
        calculateFlowerGeneticDistance(b, a),
      );
      expect(calculateFlowerGeneticSimilarity(a, b)).toBe(
        calculateFlowerGeneticSimilarity(b, a),
      );
      expect(calculateFlowerGeneticCompatibility(a, b)).toBe(
        calculateFlowerGeneticCompatibility(b, a),
      );
    }
  });

  it('GEN-32: increasing genetic difference decreases genetic compatibility', () => {
    const closeFlower: FlowerGenome = {
      ...baseFlower,
      reproductiveInvestment: 0.6,
    };
    const mediumFlower: FlowerGenome = {
      ...baseFlower,
      color: { r: 200, g: 20, b: 140 },
      reproductiveInvestment: 0.8,
    };
    const distantFlower: FlowerGenome = {
      color: { r: 255, g: 0, b: 0 },
      petalSize: 1,
      corollaDepth: 10,
      corollaWidth: 3,
      nectarProduction: 3,
      reproductiveInvestment: 1.0,
    };

    const cIdentical = calculateFlowerGeneticCompatibility(baseFlower, baseFlower);
    const cClose = calculateFlowerGeneticCompatibility(baseFlower, closeFlower);
    const cMedium = calculateFlowerGeneticCompatibility(baseFlower, mediumFlower);
    const cDistant = calculateFlowerGeneticCompatibility(baseFlower, distantFlower);

    expect(cIdentical).toBeGreaterThan(cClose);
    expect(cClose).toBeGreaterThan(cMedium);
    expect(cMedium).toBeGreaterThan(cDistant);
  });

  it('GEN-33: compatibility remains within theoretical bounds [0.2, 0.8]', () => {
    // Theoretical extremes (formula-level check per DESIGN.md §8.3)
    const minExtreme: FlowerGenome = {
      color: { r: 0, g: 0, b: 0 },
      petalSize: 1,
      corollaDepth: 1,
      corollaWidth: 1,
      nectarProduction: 1,
      reproductiveInvestment: 0,
    };
    const maxExtreme: FlowerGenome = {
      color: { r: 255, g: 255, b: 255 },
      petalSize: 10,
      corollaDepth: 10,
      corollaWidth: 10,
      nectarProduction: 3,
      reproductiveInvestment: 1,
    };
    expect(calculateFlowerGeneticDistance(minExtreme, maxExtreme)).toBeCloseTo(1, 12);
    expect(calculateFlowerGeneticCompatibility(minExtreme, maxExtreme)).toBeCloseTo(
      0.2,
      12,
    );

    // Random valid genome pairs
    const rng = createSeededRng('gen-33-bounds');
    for (let i = 0; i < 500; i += 1) {
      const a = generateFlowerGenome(rng);
      const b = generateFlowerGenome(rng);
      const compat = calculateFlowerGeneticCompatibility(a, b);
      expect(compat).toBeGreaterThanOrEqual(0.2);
      expect(compat).toBeLessThanOrEqual(0.8);
    }
  });

  it('GEN-34: includes reproductive allocation exactly once and RGB as one combined category', () => {
    // Independent numerical example from TEST_PLAN.md §6.6
    const flowerRepro0: FlowerGenome = {
      ...baseFlower,
      reproductiveInvestment: 0,
    };
    const flowerRepro1: FlowerGenome = {
      ...baseFlower,
      reproductiveInvestment: 1,
    };

    const expectedDistance = Math.sqrt(1 / 6);
    const expectedCompatibility = 0.2 + 0.6 * (1 - expectedDistance);

    expect(calculateFlowerGeneticDistance(flowerRepro0, flowerRepro1)).toBeCloseTo(
      expectedDistance,
      12,
    );
    expect(calculateFlowerGeneticDistance(flowerRepro0, flowerRepro1)).toBeCloseTo(
      0.408248,
      6,
    );
    expect(
      calculateFlowerGeneticCompatibility(flowerRepro0, flowerRepro1),
    ).toBeCloseTo(expectedCompatibility, 12);
    expect(
      calculateFlowerGeneticCompatibility(flowerRepro0, flowerRepro1),
    ).toBeCloseTo(0.555051, 6);

    // RGB is also counted as ONE combined category (not 3 separate categories)
    const blackFlower: FlowerGenome = {
      ...baseFlower,
      color: { r: 0, g: 0, b: 0 },
    };
    const whiteFlower: FlowerGenome = {
      ...baseFlower,
      color: { r: 255, g: 255, b: 255 },
    };
    expect(calculateFlowerGeneticDistance(blackFlower, whiteFlower)).toBeCloseTo(
      expectedDistance,
      12,
    );
    expect(
      calculateFlowerGeneticCompatibility(blackFlower, whiteFlower),
    ).toBeCloseTo(expectedCompatibility, 12);
  });
});
