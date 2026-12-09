/**
 * Specification-compliant genome fixtures and independent genome validators.
 *
 * Validators restate DESIGN.md §3, §4 and §5.3 directly so they can be used
 * to judge production genomes without trusting production validation code.
 */
import type { BeeGenome, FlowerGenome, RgbColor } from '../../src/shared/types.ts';
import type { SeededRng } from '../../src/simulation/core/rng.ts';
import { TRAIT_BOUNDS, oracleBeePhysicalCost, oracleFlowerPhysicalCost } from './specOracle.ts';

const FLOAT_TOLERANCE = 1e-9;

function isIntegerInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isFiniteInRange(value: unknown, min: number, max: number): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function checkRgb(color: RgbColor | undefined, label: string, errors: string[]): void {
  if (color === undefined || color === null || typeof color !== 'object') {
    errors.push(`${label} is missing`);
    return;
  }
  for (const channel of ['r', 'g', 'b'] as const) {
    if (!isIntegerInRange(color[channel], TRAIT_BOUNDS.rgb.min, TRAIT_BOUNDS.rgb.max)) {
      errors.push(`${label}.${channel}=${String(color[channel])} is not an integer in [0, 255]`);
    }
  }
}

/** Returns every DESIGN.md violation found in a flower genome (empty when valid). */
export function flowerGenomeViolations(genome: FlowerGenome): string[] {
  const errors: string[] = [];
  checkRgb(genome.color, 'color', errors);
  for (const trait of ['petalSize', 'corollaDepth', 'corollaWidth', 'nectarProduction'] as const) {
    const bounds = TRAIT_BOUNDS[trait];
    if (!isIntegerInRange(genome[trait], bounds.min, bounds.max)) {
      errors.push(
        `${trait}=${String(genome[trait])} is not an integer in [${bounds.min}, ${bounds.max}]`,
      );
    }
  }
  if (!isFiniteInRange(genome.reproductiveInvestment, 0, 1)) {
    errors.push(`reproductiveInvestment=${String(genome.reproductiveInvestment)} is not in [0, 1]`);
  }
  const cost = oracleFlowerPhysicalCost(genome);
  if (cost !== 20) {
    errors.push(`weighted physical budget=${cost}, expected exactly 20`);
  }
  return errors;
}

/** Returns every DESIGN.md violation found in a bee genome (empty when valid). */
export function beeGenomeViolations(genome: BeeGenome, selectivityMax = 1): string[] {
  const errors: string[] = [];
  checkRgb(genome.preferredColor, 'preferredColor', errors);
  for (const trait of ['proboscisLength', 'bodyWidth', 'flightSpeed', 'detectionRadius'] as const) {
    const bounds = TRAIT_BOUNDS[trait];
    if (!isIntegerInRange(genome[trait], bounds.min, bounds.max)) {
      errors.push(
        `${trait}=${String(genome[trait])} is not an integer in [${bounds.min}, ${bounds.max}]`,
      );
    }
  }
  if (!isFiniteInRange(genome.colorSelectivity, 0, selectivityMax)) {
    errors.push(
      `colorSelectivity=${String(genome.colorSelectivity)} is not in [0, ${selectivityMax}]`,
    );
  }
  const cost = oracleBeePhysicalCost(genome);
  if (cost !== 20) {
    errors.push(`physical budget=${cost}, expected exactly 20`);
  }
  return errors;
}

/** Pollen production + reproductive investment must equal the reproductive budget of 1. */
export function reproductiveAllocationSum(genome: FlowerGenome, pollenProduction: number): number {
  return genome.reproductiveInvestment + pollenProduction;
}

export function isReproductiveAllocationValid(genome: FlowerGenome, pollenProduction: number): boolean {
  return Math.abs(reproductiveAllocationSum(genome, pollenProduction) - 1) <= FLOAT_TOLERANCE;
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------

/** TEST_PLAN §6.2 example valid flower genome (6 + 5 + 5 + 2×2 = 20). */
export const REFERENCE_FLOWER_GENOME: FlowerGenome = Object.freeze({
  color: Object.freeze({ r: 200, g: 60, b: 120 }),
  petalSize: 6,
  corollaDepth: 5,
  corollaWidth: 5,
  nectarProduction: 2,
  reproductiveInvestment: 0.5,
});

/** TEST_PLAN §6.2 example valid bee genome (6 + 4 + 5 + 5 = 20). */
export const REFERENCE_BEE_GENOME: BeeGenome = Object.freeze({
  preferredColor: Object.freeze({ r: 200, g: 60, b: 120 }),
  colorSelectivity: 0.3,
  proboscisLength: 6,
  bodyWidth: 4,
  flightSpeed: 5,
  detectionRadius: 5,
});

/** A centred bee genome where every mutation magnitude (1, 2, 5) is feasible. */
export const CENTRED_BEE_GENOME: BeeGenome = Object.freeze({
  preferredColor: Object.freeze({ r: 128, g: 128, b: 128 }),
  colorSelectivity: 0.5,
  proboscisLength: 5,
  bodyWidth: 5,
  flightSpeed: 5,
  detectionRadius: 5,
});

/** A centred flower genome where every mutation magnitude (1, 2, 5) is feasible. */
export const CENTRED_FLOWER_GENOME: FlowerGenome = Object.freeze({
  color: Object.freeze({ r: 128, g: 128, b: 128 }),
  petalSize: 5,
  corollaDepth: 5,
  corollaWidth: 6,
  nectarProduction: 2,
  reproductiveInvestment: 0.5,
});

/** Boundary-heavy bee genomes (each still exactly 20 points). */
export const BOUNDARY_BEE_GENOMES: readonly BeeGenome[] = Object.freeze([
  makeBeeGenome({ proboscisLength: 10, bodyWidth: 8, flightSpeed: 1, detectionRadius: 1 }),
  makeBeeGenome({ proboscisLength: 1, bodyWidth: 1, flightSpeed: 8, detectionRadius: 10 }),
  makeBeeGenome({ proboscisLength: 10, bodyWidth: 1, flightSpeed: 1, detectionRadius: 8 }),
  makeBeeGenome({
    proboscisLength: 1,
    bodyWidth: 10,
    flightSpeed: 1,
    detectionRadius: 8,
    colorSelectivity: 1,
    preferredColor: { r: 0, g: 255, b: 0 },
  }),
  makeBeeGenome({ colorSelectivity: 0, preferredColor: { r: 255, g: 255, b: 255 } }),
]);

/** Boundary-heavy flower genomes (each weighted total exactly 20). */
export const BOUNDARY_FLOWER_GENOMES: readonly FlowerGenome[] = Object.freeze([
  makeFlowerGenome({ petalSize: 10, corollaDepth: 7, corollaWidth: 1, nectarProduction: 1 }),
  makeFlowerGenome({ petalSize: 1, corollaDepth: 10, corollaWidth: 7, nectarProduction: 1 }),
  makeFlowerGenome({ petalSize: 4, corollaDepth: 1, corollaWidth: 9, nectarProduction: 3 }),
  makeFlowerGenome({ petalSize: 10, corollaDepth: 3, corollaWidth: 1, nectarProduction: 3 }),
  makeFlowerGenome({ petalSize: 1, corollaDepth: 3, corollaWidth: 10, nectarProduction: 3 }),
  makeFlowerGenome({ reproductiveInvestment: 0, color: { r: 0, g: 0, b: 0 } }),
  makeFlowerGenome({ reproductiveInvestment: 1, color: { r: 255, g: 255, b: 255 } }),
]);

/**
 * Builds a flower genome from overrides on top of REFERENCE_FLOWER_GENOME.
 * Throws when the result violates DESIGN.md unless `allowInvalid` is set, so
 * that fixtures can never silently contain invalid organisms.
 */
export function makeFlowerGenome(
  overrides: Partial<Omit<FlowerGenome, 'color'>> & { color?: RgbColor } = {},
  allowInvalid = false,
): FlowerGenome {
  const genome: FlowerGenome = {
    ...REFERENCE_FLOWER_GENOME,
    ...overrides,
    color: { ...(overrides.color ?? REFERENCE_FLOWER_GENOME.color) },
  };
  if (!allowInvalid) {
    const errors = flowerGenomeViolations(genome);
    if (errors.length > 0) {
      throw new Error(`Invalid flower fixture: ${errors.join('; ')}`);
    }
  }
  return genome;
}

/** Builds a bee genome from overrides on top of REFERENCE_BEE_GENOME (validated). */
export function makeBeeGenome(
  overrides: Partial<Omit<BeeGenome, 'preferredColor'>> & { preferredColor?: RgbColor } = {},
  allowInvalid = false,
): BeeGenome {
  const genome: BeeGenome = {
    ...REFERENCE_BEE_GENOME,
    ...overrides,
    preferredColor: { ...(overrides.preferredColor ?? REFERENCE_BEE_GENOME.preferredColor) },
  };
  if (!allowInvalid) {
    const errors = beeGenomeViolations(genome);
    if (errors.length > 0) {
      throw new Error(`Invalid bee fixture: ${errors.join('; ')}`);
    }
  }
  return genome;
}

/** Deliberately invalid genomes for rejection tests (each breaks exactly one rule). */
export const INVALID_FLOWER_GENOMES: readonly { reason: string; genome: FlowerGenome }[] = [
  { reason: 'budget 21', genome: makeFlowerGenome({ petalSize: 7 }, true) },
  { reason: 'budget 19', genome: makeFlowerGenome({ petalSize: 5 }, true) },
  {
    reason: 'petal size 0',
    genome: makeFlowerGenome({ petalSize: 0, corollaDepth: 10, corollaWidth: 6 }, true),
  },
  {
    reason: 'petal size 11',
    genome: makeFlowerGenome({ petalSize: 11, corollaDepth: 4, corollaWidth: 1 }, true),
  },
  {
    reason: 'nectar 4',
    genome: makeFlowerGenome(
      { petalSize: 4, corollaDepth: 4, corollaWidth: 4, nectarProduction: 4 },
      true,
    ),
  },
  {
    reason: 'nectar 0',
    genome: makeFlowerGenome(
      { petalSize: 10, corollaDepth: 5, corollaWidth: 5, nectarProduction: 0 },
      true,
    ),
  },
  { reason: 'non-integer petal', genome: makeFlowerGenome({ petalSize: 5.5, corollaDepth: 4.5 }, true) },
  { reason: 'RGB 256', genome: makeFlowerGenome({ color: { r: 256, g: 0, b: 0 } }, true) },
  { reason: 'RGB -1', genome: makeFlowerGenome({ color: { r: 0, g: -1, b: 0 } }, true) },
  { reason: 'RGB non-integer', genome: makeFlowerGenome({ color: { r: 0, g: 0, b: 1.5 } }, true) },
  { reason: 'RI 1.01', genome: makeFlowerGenome({ reproductiveInvestment: 1.01 }, true) },
  { reason: 'RI -0.01', genome: makeFlowerGenome({ reproductiveInvestment: -0.01 }, true) },
  { reason: 'RI NaN', genome: makeFlowerGenome({ reproductiveInvestment: Number.NaN }, true) },
];

export const INVALID_BEE_GENOMES: readonly { reason: string; genome: BeeGenome }[] = [
  { reason: 'budget 21', genome: makeBeeGenome({ proboscisLength: 7 }, true) },
  { reason: 'budget 19', genome: makeBeeGenome({ proboscisLength: 5 }, true) },
  {
    reason: 'flight speed 0',
    genome: makeBeeGenome({ flightSpeed: 0, proboscisLength: 10, bodyWidth: 5 }, true),
  },
  {
    reason: 'detection 11',
    genome: makeBeeGenome(
      { detectionRadius: 11, proboscisLength: 4, bodyWidth: 4, flightSpeed: 1 },
      true,
    ),
  },
  { reason: 'non-integer trait', genome: makeBeeGenome({ bodyWidth: 4.5, flightSpeed: 4.5 }, true) },
  { reason: 'RGB 300', genome: makeBeeGenome({ preferredColor: { r: 300, g: 0, b: 0 } }, true) },
  { reason: 'selectivity 1.2', genome: makeBeeGenome({ colorSelectivity: 1.2 }, true) },
  { reason: 'selectivity -0.1', genome: makeBeeGenome({ colorSelectivity: -0.1 }, true) },
  { reason: 'selectivity NaN', genome: makeBeeGenome({ colorSelectivity: Number.NaN }, true) },
];

// ---------------------------------------------------------------------------
// Exhaustive enumeration of valid physical allocations
// ---------------------------------------------------------------------------

export interface BeePhysical {
  readonly proboscisLength: number;
  readonly bodyWidth: number;
  readonly flightSpeed: number;
  readonly detectionRadius: number;
}

export interface FlowerPhysical {
  readonly petalSize: number;
  readonly corollaDepth: number;
  readonly corollaWidth: number;
  readonly nectarProduction: number;
}

/** Every integer bee allocation with traits in [1, 10] summing to 20. */
export function enumerateValidBeePhysicals(): BeePhysical[] {
  const results: BeePhysical[] = [];
  for (let p = 1; p <= 10; p += 1) {
    for (let b = 1; b <= 10; b += 1) {
      for (let f = 1; f <= 10; f += 1) {
        const d = 20 - p - b - f;
        if (d >= 1 && d <= 10) {
          results.push({ proboscisLength: p, bodyWidth: b, flightSpeed: f, detectionRadius: d });
        }
      }
    }
  }
  return results;
}

/** Every integer flower allocation with weighted total exactly 20. */
export function enumerateValidFlowerPhysicals(): FlowerPhysical[] {
  const results: FlowerPhysical[] = [];
  for (let n = 1; n <= 3; n += 1) {
    for (let p = 1; p <= 10; p += 1) {
      for (let d = 1; d <= 10; d += 1) {
        const w = 20 - 2 * n - p - d;
        if (w >= 1 && w <= 10) {
          results.push({ petalSize: p, corollaDepth: d, corollaWidth: w, nectarProduction: n });
        }
      }
    }
  }
  return results;
}

/**
 * Independent random valid genome generators (fixture-side, using the
 * supplied seeded RNG) for producing large varied inputs to production
 * functions such as crossover and mutation.
 */
export function randomValidFlowerGenome(rng: SeededRng, physicals = VALID_FLOWER_PHYSICALS): FlowerGenome {
  const physical = rng.pick(physicals);
  return {
    color: { r: rng.nextInt(0, 255), g: rng.nextInt(0, 255), b: rng.nextInt(0, 255) },
    ...physical,
    reproductiveInvestment: rng.next(),
  };
}

export function randomValidBeeGenome(rng: SeededRng, physicals = VALID_BEE_PHYSICALS): BeeGenome {
  const physical = rng.pick(physicals);
  return {
    preferredColor: { r: rng.nextInt(0, 255), g: rng.nextInt(0, 255), b: rng.nextInt(0, 255) },
    colorSelectivity: rng.next(),
    ...physical,
  };
}

export const VALID_BEE_PHYSICALS: readonly BeePhysical[] = Object.freeze(enumerateValidBeePhysicals());
export const VALID_FLOWER_PHYSICALS: readonly FlowerPhysical[] = Object.freeze(
  enumerateValidFlowerPhysicals(),
);

// ---------------------------------------------------------------------------
// Immutability helpers (GEN-22, GEN-29, FND-11)
// ---------------------------------------------------------------------------

/** Recursively freezes a value so any attempted mutation throws in strict mode. */
export function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** Deep structural copy suitable for before/after immutability comparison. */
export function deepCopy<T>(value: T): T {
  return structuredClone(value);
}
