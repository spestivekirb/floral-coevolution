import { describe, expect, it } from 'vitest';
import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
} from '../../../src/shared/config.ts';
import type { BeeGenome, FlowerGenome } from '../../../src/shared/types.ts';
import {
  assertValidBeeGenome,
  assertValidFlowerGenome,
  getBeePhysicalCost,
  getFlowerPhysicalCost,
  isValidBeeGenome,
  isValidFlowerGenome,
} from '../../../src/simulation/genetics/index.ts';

function makeValidBee(overrides?: Partial<BeeGenome>): BeeGenome {
  return {
    preferredColor: { r: 120, g: 80, b: 200 },
    colorSelectivity: 0.35,
    proboscisLength: 6,
    bodyWidth: 4,
    flightSpeed: 5,
    detectionRadius: 5,
    ...overrides,
  };
}

function makeValidFlower(overrides?: Partial<FlowerGenome>): FlowerGenome {
  return {
    color: { r: 220, g: 50, b: 140 },
    petalSize: 6,
    corollaDepth: 5,
    corollaWidth: 5,
    nectarProduction: 2,
    reproductiveInvestment: 0.5,
    ...overrides,
  };
}

describe('genetics validation and resource budgets (§6.2)', () => {
  it('computes exact bee physical resource cost', () => {
    const bee = makeValidBee({
      proboscisLength: 6,
      bodyWidth: 4,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    expect(getBeePhysicalCost(bee)).toBe(20);
    expect(isValidBeeGenome(bee)).toBe(true);
    expect(() => assertValidBeeGenome(bee)).not.toThrow();
  });

  it('computes exact weighted flower physical resource cost', () => {
    const flower = makeValidFlower({
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
    });
    expect(getFlowerPhysicalCost(flower)).toBe(20);
    expect(isValidFlowerGenome(flower)).toBe(true);
    expect(() => assertValidFlowerGenome(flower)).not.toThrow();
  });

  it('rejects bee genomes with invalid budget, trait bounds, RGB, or selectivity', () => {
    const invalidBees: BeeGenome[] = [
      // Budget != 20
      makeValidBee({ proboscisLength: 7 }),
      makeValidBee({ detectionRadius: 4 }),
      // Out-of-bounds physical traits (even when sum == 20)
      makeValidBee({ proboscisLength: 0, bodyWidth: 10, flightSpeed: 5, detectionRadius: 5 }),
      makeValidBee({ proboscisLength: 11, bodyWidth: 3, flightSpeed: 3, detectionRadius: 3 }),
      // Non-integer physical traits summing to 20
      makeValidBee({ proboscisLength: 5.5, bodyWidth: 4.5, flightSpeed: 5, detectionRadius: 5 }),
      // Invalid RGB
      makeValidBee({ preferredColor: { r: -1, g: 100, b: 100 } }),
      makeValidBee({ preferredColor: { r: 256, g: 100, b: 100 } }),
      makeValidBee({ preferredColor: { r: 100, g: 100.5, b: 100 } }),
      // Invalid color selectivity
      makeValidBee({ colorSelectivity: -0.01 }),
      makeValidBee({ colorSelectivity: 1.01 }),
      makeValidBee({ colorSelectivity: Number.NaN }),
    ];

    for (const bee of invalidBees) {
      expect(isValidBeeGenome(bee)).toBe(false);
      expect(() => assertValidBeeGenome(bee)).toThrow(/Invalid bee genome/);
    }
  });

  it('rejects flower genomes with invalid weighted budget, trait bounds, RGB, or reproductive investment', () => {
    const invalidFlowers: FlowerGenome[] = [
      // Weighted budget != 20 (nectar costs 2!)
      makeValidFlower({ petalSize: 5, corollaDepth: 5, corollaWidth: 5, nectarProduction: 3 }),
      makeValidFlower({ petalSize: 6, corollaDepth: 5, corollaWidth: 4, nectarProduction: 2 }),
      // Nectar out of [1, 3] even when weighted budget == 20
      makeValidFlower({ petalSize: 6, corollaDepth: 7, corollaWidth: 7, nectarProduction: 0 }),
      makeValidFlower({ petalSize: 4, corollaDepth: 4, corollaWidth: 4, nectarProduction: 4 }),
      // Physical traits out of [1, 10]
      makeValidFlower({ petalSize: 11, corollaDepth: 4, corollaWidth: 3, nectarProduction: 1 }),
      makeValidFlower({ petalSize: 0, corollaDepth: 9, corollaWidth: 9, nectarProduction: 1 }),
      // Non-integer physical traits
      makeValidFlower({ petalSize: 5.5, corollaDepth: 5.5, corollaWidth: 5, nectarProduction: 2 }),
      // Invalid RGB
      makeValidFlower({ color: { r: 0, g: -5, b: 0 } }),
      makeValidFlower({ color: { r: 0, g: 0, b: 256 } }),
      makeValidFlower({ color: { r: 12.2, g: 0, b: 0 } }),
      // Invalid reproductive investment
      makeValidFlower({ reproductiveInvestment: -0.001 }),
      makeValidFlower({ reproductiveInvestment: 1.001 }),
      makeValidFlower({ reproductiveInvestment: Number.POSITIVE_INFINITY }),
    ];

    for (const flower of invalidFlowers) {
      expect(isValidFlowerGenome(flower)).toBe(false);
      expect(() => assertValidFlowerGenome(flower)).toThrow(/Invalid flower genome/);
    }
  });

  it('respects custom SimulationConfig genetic constraints', () => {
    const customConfig = createSimulationConfig({
      genetics: {
        flower: {
          ...DEFAULT_SIMULATION_CONFIG.genetics.flower,
          physicalBudget: 24,
          nectarProductionCost: 3,
        },
      },
    });

    const flower = makeValidFlower({
      petalSize: 6,
      corollaDepth: 6,
      corollaWidth: 6,
      nectarProduction: 2,
    });
    expect(getFlowerPhysicalCost(flower, customConfig)).toBe(24);
    expect(isValidFlowerGenome(flower, customConfig)).toBe(true);
    expect(isValidFlowerGenome(flower, DEFAULT_SIMULATION_CONFIG)).toBe(false);
  });
});
