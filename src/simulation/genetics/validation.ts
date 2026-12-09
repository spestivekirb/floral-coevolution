import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  BeeGenome,
  FlowerGenome,
  RgbColor,
  SimulationConfig,
} from '../../shared/types.ts';

/**
 * Descriptor for a single integer physical trait participating in a weighted
 * resource budget. Used internally by generation, mutation, and crossover.
 */
export interface PhysicalTraitSpec {
  readonly name: string;
  readonly min: number;
  readonly max: number;
  readonly cost: number;
}

/** Returns the 4 bee physical trait specifications from configuration. */
export function getBeePhysicalTraitSpecs(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec] {
  const bg = config.genetics.bee;
  return [
    {
      name: 'proboscisLength',
      min: bg.proboscisLengthMin,
      max: bg.proboscisLengthMax,
      cost: bg.proboscisLengthCost,
    },
    {
      name: 'bodyWidth',
      min: bg.bodyWidthMin,
      max: bg.bodyWidthMax,
      cost: bg.bodyWidthCost,
    },
    {
      name: 'flightSpeed',
      min: bg.flightSpeedMin,
      max: bg.flightSpeedMax,
      cost: bg.flightSpeedCost,
    },
    {
      name: 'detectionRadius',
      min: bg.detectionRadiusMin,
      max: bg.detectionRadiusMax,
      cost: bg.detectionRadiusCost,
    },
  ];
}

/** Returns the 4 flower physical trait specifications from configuration. */
export function getFlowerPhysicalTraitSpecs(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec] {
  const fg = config.genetics.flower;
  return [
    {
      name: 'petalSize',
      min: fg.petalSizeMin,
      max: fg.petalSizeMax,
      cost: fg.petalSizeCost,
    },
    {
      name: 'corollaDepth',
      min: fg.corollaDepthMin,
      max: fg.corollaDepthMax,
      cost: fg.corollaDepthCost,
    },
    {
      name: 'corollaWidth',
      min: fg.corollaWidthMin,
      max: fg.corollaWidthMax,
      cost: fg.corollaWidthCost,
    },
    {
      name: 'nectarProduction',
      min: fg.nectarProductionMin,
      max: fg.nectarProductionMax,
      cost: fg.nectarProductionCost,
    },
  ];
}

/** Calculates the weighted physical resource cost of a bee genome. */
export function getBeePhysicalCost(
  genome: BeeGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const bg = config.genetics.bee;
  return (
    genome.proboscisLength * bg.proboscisLengthCost +
    genome.bodyWidth * bg.bodyWidthCost +
    genome.flightSpeed * bg.flightSpeedCost +
    genome.detectionRadius * bg.detectionRadiusCost
  );
}

/** Calculates the weighted physical resource cost of a flower genome. */
export function getFlowerPhysicalCost(
  genome: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const fg = config.genetics.flower;
  return (
    genome.petalSize * fg.petalSizeCost +
    genome.corollaDepth * fg.corollaDepthCost +
    genome.corollaWidth * fg.corollaWidthCost +
    genome.nectarProduction * fg.nectarProductionCost
  );
}

function validateRgbColor(
  color: RgbColor,
  label: string,
  config: SimulationConfig,
  errors: string[],
): void {
  const { rgbMin, rgbMax } = config.genetics;
  const channels: readonly [string, number][] = [
    ['r', color.r],
    ['g', color.g],
    ['b', color.b],
  ];
  for (const [channelName, value] of channels) {
    if (!Number.isInteger(value) || value < rgbMin || value > rgbMax) {
      errors.push(
        `${label}.${channelName} (${value}) must be an integer in [${rgbMin}, ${rgbMax}].`,
      );
    }
  }
}

function validateIntegerTrait(
  value: number,
  name: string,
  min: number,
  max: number,
  errors: string[],
): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    errors.push(`${name} (${value}) must be an integer in [${min}, ${max}].`);
  }
}

function getBeeGenomeValidationErrors(
  genome: BeeGenome,
  config: SimulationConfig,
): string[] {
  const errors: string[] = [];
  const bg = config.genetics.bee;

  validateRgbColor(genome.preferredColor, 'preferredColor', config, errors);

  if (
    !Number.isFinite(genome.colorSelectivity) ||
    genome.colorSelectivity < bg.colorSelectivityMin ||
    genome.colorSelectivity > bg.colorSelectivityMax
  ) {
    errors.push(
      `colorSelectivity (${genome.colorSelectivity}) must be a finite number in [${bg.colorSelectivityMin}, ${bg.colorSelectivityMax}].`,
    );
  }

  validateIntegerTrait(
    genome.proboscisLength,
    'proboscisLength',
    bg.proboscisLengthMin,
    bg.proboscisLengthMax,
    errors,
  );
  validateIntegerTrait(
    genome.bodyWidth,
    'bodyWidth',
    bg.bodyWidthMin,
    bg.bodyWidthMax,
    errors,
  );
  validateIntegerTrait(
    genome.flightSpeed,
    'flightSpeed',
    bg.flightSpeedMin,
    bg.flightSpeedMax,
    errors,
  );
  validateIntegerTrait(
    genome.detectionRadius,
    'detectionRadius',
    bg.detectionRadiusMin,
    bg.detectionRadiusMax,
    errors,
  );

  const cost = getBeePhysicalCost(genome, config);
  if (cost !== bg.physicalBudget) {
    errors.push(
      `Bee physical resource cost (${cost}) must equal physicalBudget (${bg.physicalBudget}).`,
    );
  }

  return errors;
}

function getFlowerGenomeValidationErrors(
  genome: FlowerGenome,
  config: SimulationConfig,
): string[] {
  const errors: string[] = [];
  const fg = config.genetics.flower;

  validateRgbColor(genome.color, 'color', config, errors);

  validateIntegerTrait(
    genome.petalSize,
    'petalSize',
    fg.petalSizeMin,
    fg.petalSizeMax,
    errors,
  );
  validateIntegerTrait(
    genome.corollaDepth,
    'corollaDepth',
    fg.corollaDepthMin,
    fg.corollaDepthMax,
    errors,
  );
  validateIntegerTrait(
    genome.corollaWidth,
    'corollaWidth',
    fg.corollaWidthMin,
    fg.corollaWidthMax,
    errors,
  );
  validateIntegerTrait(
    genome.nectarProduction,
    'nectarProduction',
    fg.nectarProductionMin,
    fg.nectarProductionMax,
    errors,
  );

  const maxRepro = Math.min(fg.reproductiveInvestmentMax, fg.reproductiveBudget);
  if (
    !Number.isFinite(genome.reproductiveInvestment) ||
    genome.reproductiveInvestment < fg.reproductiveInvestmentMin ||
    genome.reproductiveInvestment > maxRepro
  ) {
    errors.push(
      `reproductiveInvestment (${genome.reproductiveInvestment}) must be a finite number in [${fg.reproductiveInvestmentMin}, ${maxRepro}].`,
    );
  }

  const cost = getFlowerPhysicalCost(genome, config);
  if (cost !== fg.physicalBudget) {
    errors.push(
      `Flower physical resource cost (${cost}) must equal physicalBudget (${fg.physicalBudget}).`,
    );
  }

  return errors;
}

/** Returns true if the bee genome satisfies all trait bounds and budget invariants. */
export function isValidBeeGenome(
  genome: BeeGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  return getBeeGenomeValidationErrors(genome, config).length === 0;
}

/** Returns true if the flower genome satisfies all trait bounds and budget invariants. */
export function isValidFlowerGenome(
  genome: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  return getFlowerGenomeValidationErrors(genome, config).length === 0;
}

/** Throws an Error if the bee genome violates any genetic constraint. */
export function assertValidBeeGenome(
  genome: BeeGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): void {
  const errors = getBeeGenomeValidationErrors(genome, config);
  if (errors.length > 0) {
    throw new Error(`Invalid bee genome:\n- ${errors.join('\n- ')}`);
  }
}

/** Throws an Error if the flower genome violates any genetic constraint. */
export function assertValidFlowerGenome(
  genome: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): void {
  const errors = getFlowerGenomeValidationErrors(genome, config);
  if (errors.length > 0) {
    throw new Error(`Invalid flower genome:\n- ${errors.join('\n- ')}`);
  }
}
