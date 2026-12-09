import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp } from '../../shared/math.ts';
import type {
  BeeGenome,
  FlowerGenome,
  RgbColor,
  SimulationConfig,
} from '../../shared/types.ts';
import type { SeededRng } from '../core/rng.ts';
import {
  assertValidBeeGenome,
  assertValidFlowerGenome,
  getBeePhysicalTraitSpecs,
  getFlowerPhysicalTraitSpecs,
  type PhysicalTraitSpec,
} from './validation.ts';

/** Options controlling bee genome mutation behaviour. */
export interface MutateBeeGenomeOptions {
  /** Whether large physical mutations (default 5 points) are allowed. Defaults to true. */
  readonly allowLargePhysicalMutation?: boolean;
}

/**
 * Selects the target physical mutation point magnitude (0, small, moderate, or
 * large) from the configured probability distribution.
 *
 * When `allowLarge` is false (e.g., initial worker generation per DESIGN.md
 * §12.3), the large mutation category is excluded and the remaining categories
 * are sampled proportionally.
 */
export function selectPhysicalMutationPoints(
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
  allowLarge = true,
): number {
  const { mutation } = config;
  const magnitudes: number[] = [
    0,
    mutation.smallPhysicalMutationPoints,
    mutation.moderatePhysicalMutationPoints,
  ];
  const weights: number[] = [
    mutation.noPhysicalMutationProbability,
    mutation.smallPhysicalMutationProbability,
    mutation.moderatePhysicalMutationProbability,
  ];

  if (allowLarge) {
    magnitudes.push(mutation.largePhysicalMutationPoints);
    weights.push(mutation.largePhysicalMutationProbability);
  }

  let totalWeight = 0;
  for (let i = 0; i < weights.length; i += 1) {
    totalWeight += weights[i] ?? 0;
  }
  if (totalWeight <= 0) {
    return 0;
  }

  return rng.weightedPick(magnitudes, weights);
}

/**
 * Computes exact counts of valid delta assignments for traits `i..k-1` such
 * that total weighted gain equals `g` and total weighted loss equals `l`.
 *
 * Because each trait takes a single integer delta within its clamped bounds,
 * any solution with `g === l === m` transfers exactly `m` weighted resource
 * points from decreasing traits to increasing traits (weighted L1 = 2m) with
 * zero cancellation and exact budget preservation.
 */
function mutatePhysicalVector(
  values: readonly [number, number, number, number],
  specs: readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec],
  targetPoints: number,
  rng: SeededRng,
): readonly [number, number, number, number] {
  if (!Number.isInteger(targetPoints) || targetPoints < 0) {
    throw new Error(
      `targetPoints (${targetPoints}) must be a non-negative integer.`,
    );
  }

  if (targetPoints === 0) {
    return [values[0], values[1], values[2], values[3]];
  }

  const traitCount = specs.length;
  let totalGainHeadroom = 0;
  let totalLossSlack = 0;
  for (let i = 0; i < traitCount; i += 1) {
    const spec = specs[i];
    const current = values[i];
    totalGainHeadroom += (spec.max - current) * spec.cost;
    totalLossSlack += (current - spec.min) * spec.cost;
  }

  const maxM = Math.min(targetPoints, totalGainHeadroom, totalLossSlack);
  if (maxM <= 0) {
    return [values[0], values[1], values[2], values[3]];
  }

  const stride = maxM + 1;
  // dp[i][g * stride + l] = number of valid delta assignments to traits i..traitCount-1
  // achieving exact weighted gain g and exact weighted loss l.
  const dp: number[][] = Array.from({ length: traitCount + 1 }, () =>
    new Array<number>(stride * stride).fill(0),
  );
  dp[traitCount][0] = 1;

  for (let i = traitCount - 1; i >= 0; i -= 1) {
    const spec = specs[i];
    const current = values[i];
    const cost = spec.cost;
    const maxStep = Math.floor(maxM / cost);
    const minDelta = Math.max(spec.min - current, -maxStep);
    const maxDelta = Math.min(spec.max - current, maxStep);
    const currentLayer = dp[i];
    const nextLayer = dp[i + 1];

    for (let g = 0; g <= maxM; g += 1) {
      const rowOffset = g * stride;
      for (let l = 0; l <= maxM; l += 1) {
        let ways = 0;
        for (let d = minDelta; d <= maxDelta; d += 1) {
          if (d > 0) {
            const deltaCost = d * cost;
            if (deltaCost <= g) {
              ways += nextLayer[(g - deltaCost) * stride + l];
            }
          } else if (d < 0) {
            const deltaCost = -d * cost;
            if (deltaCost <= l) {
              ways += nextLayer[g * stride + (l - deltaCost)];
            }
          } else {
            ways += nextLayer[rowOffset + l];
          }
        }
        currentLayer[rowOffset + l] = ways;
      }
    }
  }

  // Pick exact target magnitude if feasible; otherwise fall back to largest
  // feasible smaller magnitude per DESIGN.md §12.1.
  let chosenM = 0;
  const rootLayer = dp[0];
  for (let m = maxM; m >= 1; m -= 1) {
    if (rootLayer[m * stride + m] > 0) {
      chosenM = m;
      break;
    }
  }

  if (chosenM === 0) {
    return [values[0], values[1], values[2], values[3]];
  }

  // Uniformly sample one valid delta vector among all solutions at magnitude chosenM.
  let remGain = chosenM;
  let remLoss = chosenM;
  const result: [number, number, number, number] = [
    values[0],
    values[1],
    values[2],
    values[3],
  ];

  for (let i = 0; i < traitCount; i += 1) {
    const spec = specs[i];
    const current = values[i];
    const cost = spec.cost;
    const maxLossStep = Math.floor(remLoss / cost);
    const maxGainStep = Math.floor(remGain / cost);
    const minDelta = Math.max(spec.min - current, -maxLossStep);
    const maxDelta = Math.min(spec.max - current, maxGainStep);
    const nextLayer = dp[i + 1];

    const deltas: number[] = [];
    const weights: number[] = [];

    for (let d = minDelta; d <= maxDelta; d += 1) {
      let nextG = remGain;
      let nextL = remLoss;
      if (d > 0) {
        nextG -= d * cost;
      } else if (d < 0) {
        nextL -= -d * cost;
      }
      const w = nextLayer[nextG * stride + nextL];
      if (w > 0) {
        deltas.push(d);
        weights.push(w);
      }
    }

    const chosenDelta =
      deltas.length === 1 ? deltas[0] : rng.weightedPick(deltas, weights);
    result[i] = current + chosenDelta;

    if (chosenDelta > 0) {
      remGain -= chosenDelta * cost;
    } else if (chosenDelta < 0) {
      remLoss -= -chosenDelta * cost;
    }
  }

  return result;
}

/**
 * Mutates only the physical resource traits of a bee genome by transferring
 * `targetPoints` weighted resource points (falling back to the largest valid
 * smaller magnitude when infeasible). Never mutates the input genome.
 */
export function mutateBeePhysicalTraits(
  genome: BeeGenome,
  targetPoints: number,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): BeeGenome {
  assertValidBeeGenome(genome, config);
  const specs = getBeePhysicalTraitSpecs(config);
  const [proboscisLength, bodyWidth, flightSpeed, detectionRadius] =
    mutatePhysicalVector(
      [
        genome.proboscisLength,
        genome.bodyWidth,
        genome.flightSpeed,
        genome.detectionRadius,
      ],
      specs,
      targetPoints,
      rng,
    );

  return {
    preferredColor: {
      r: genome.preferredColor.r,
      g: genome.preferredColor.g,
      b: genome.preferredColor.b,
    },
    colorSelectivity: genome.colorSelectivity,
    proboscisLength,
    bodyWidth,
    flightSpeed,
    detectionRadius,
  };
}

/**
 * Mutates only the physical resource traits of a flower genome by transferring
 * `targetPoints` weighted resource points (accounting for weighted nectar cost
 * and falling back to the largest valid smaller magnitude when infeasible).
 * Never mutates the input genome.
 */
export function mutateFlowerPhysicalTraits(
  genome: FlowerGenome,
  targetPoints: number,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerGenome {
  assertValidFlowerGenome(genome, config);
  const specs = getFlowerPhysicalTraitSpecs(config);
  const [petalSize, corollaDepth, corollaWidth, nectarProduction] =
    mutatePhysicalVector(
      [
        genome.petalSize,
        genome.corollaDepth,
        genome.corollaWidth,
        genome.nectarProduction,
      ],
      specs,
      targetPoints,
      rng,
    );

  return {
    color: {
      r: genome.color.r,
      g: genome.color.g,
      b: genome.color.b,
    },
    petalSize,
    corollaDepth,
    corollaWidth,
    nectarProduction,
    reproductiveInvestment: genome.reproductiveInvestment,
  };
}

function mutateRgbChannel(
  value: number,
  rng: SeededRng,
  config: SimulationConfig,
): number {
  const { nonBudgetedGeneMutationProbability, maxRgbMutationDelta } =
    config.mutation;
  if (!rng.nextBool(nonBudgetedGeneMutationProbability) || maxRgbMutationDelta === 0) {
    return value;
  }
  const magnitude = rng.nextInt(1, maxRgbMutationDelta);
  const sign = rng.nextBool(0.5) ? 1 : -1;
  return clamp(
    value + sign * magnitude,
    config.genetics.rgbMin,
    config.genetics.rgbMax,
  );
}

function mutateRgbColor(
  color: RgbColor,
  rng: SeededRng,
  config: SimulationConfig,
): RgbColor {
  return {
    r: mutateRgbChannel(color.r, rng, config),
    g: mutateRgbChannel(color.g, rng, config),
    b: mutateRgbChannel(color.b, rng, config),
  };
}

function mutateContinuousTrait(
  value: number,
  min: number,
  max: number,
  maxDelta: number,
  rng: SeededRng,
  config: SimulationConfig,
): number {
  const { nonBudgetedGeneMutationProbability } = config.mutation;
  if (!rng.nextBool(nonBudgetedGeneMutationProbability) || maxDelta === 0) {
    return value;
  }
  const delta = rng.nextFloat(-maxDelta, maxDelta);
  return clamp(value + delta, min, max);
}

/**
 * Applies physical resource mutation and independent non-budgeted preference
 * mutations to a bee genome. Never mutates the input genome.
 */
export function mutateBeeGenome(
  genome: BeeGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
  options?: MutateBeeGenomeOptions,
): BeeGenome {
  assertValidBeeGenome(genome, config);
  const allowLarge = options?.allowLargePhysicalMutation ?? true;
  const targetPoints = selectPhysicalMutationPoints(rng, config, allowLarge);
  const physicalMutated = mutateBeePhysicalTraits(
    genome,
    targetPoints,
    rng,
    config,
  );

  const preferredColor = mutateRgbColor(
    physicalMutated.preferredColor,
    rng,
    config,
  );
  const bg = config.genetics.bee;
  const colorSelectivity = mutateContinuousTrait(
    physicalMutated.colorSelectivity,
    bg.colorSelectivityMin,
    bg.colorSelectivityMax,
    config.mutation.maxColorSelectivityMutationDelta,
    rng,
    config,
  );

  return {
    preferredColor,
    colorSelectivity,
    proboscisLength: physicalMutated.proboscisLength,
    bodyWidth: physicalMutated.bodyWidth,
    flightSpeed: physicalMutated.flightSpeed,
    detectionRadius: physicalMutated.detectionRadius,
  };
}

/**
 * Applies physical resource mutation and independent non-budgeted colour and
 * reproductive investment mutations to a flower genome. Never mutates the
 * input genome.
 */
export function mutateFlowerGenome(
  genome: FlowerGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerGenome {
  assertValidFlowerGenome(genome, config);
  const targetPoints = selectPhysicalMutationPoints(rng, config, true);
  const physicalMutated = mutateFlowerPhysicalTraits(
    genome,
    targetPoints,
    rng,
    config,
  );

  const color = mutateRgbColor(physicalMutated.color, rng, config);
  const fg = config.genetics.flower;
  const maxRepro = Math.min(fg.reproductiveInvestmentMax, fg.reproductiveBudget);
  const reproductiveInvestment = mutateContinuousTrait(
    physicalMutated.reproductiveInvestment,
    fg.reproductiveInvestmentMin,
    maxRepro,
    config.mutation.maxReproductiveInvestmentMutationDelta,
    rng,
    config,
  );

  return {
    color,
    petalSize: physicalMutated.petalSize,
    corollaDepth: physicalMutated.corollaDepth,
    corollaWidth: physicalMutated.corollaWidth,
    nectarProduction: physicalMutated.nectarProduction,
    reproductiveInvestment,
  };
}
