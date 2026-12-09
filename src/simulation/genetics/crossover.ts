import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp } from '../../shared/math.ts';
import type {
  BeeGenome,
  FlowerGenome,
  SimulationConfig,
} from '../../shared/types.ts';
import type { SeededRng } from '../core/rng.ts';
import { mutateBeeGenome, mutateFlowerGenome } from './mutation.ts';
import {
  assertValidBeeGenome,
  assertValidFlowerGenome,
  getFlowerPhysicalTraitSpecs,
  type PhysicalTraitSpec,
} from './validation.ts';

const PROJECTION_TIE_EPSILON = 1e-9;

function blendValue(a: number, b: number, alpha: number): number {
  if (a === b) {
    return a;
  }
  return alpha * a + (1 - alpha) * b;
}

/**
 * Projects a continuous blended physical trait vector onto the valid integer
 * lattice satisfying `sum(cost_i * x_i) === budget` and `min_i <= x_i <= max_i`,
 * minimizing total weighted squared deviation from the continuous target.
 *
 * Ties within `PROJECTION_TIE_EPSILON` are broken uniformly via `rng` so no
 * trait direction is systematically biased.
 */
function projectPhysicalAllocation(
  target: readonly [number, number, number, number],
  budget: number,
  specs: readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec],
  rng: SeededRng,
): readonly [number, number, number, number] {
  const traitCount = specs.length;
  const minDev: number[][] = Array.from({ length: traitCount + 1 }, () =>
    new Array<number>(budget + 1).fill(Number.POSITIVE_INFINITY),
  );
  const optCount: number[][] = Array.from({ length: traitCount + 1 }, () =>
    new Array<number>(budget + 1).fill(0),
  );

  minDev[traitCount][0] = 0;
  optCount[traitCount][0] = 1;

  for (let i = traitCount - 1; i >= 0; i -= 1) {
    const spec = specs[i];
    const targetValue = target[i];
    const currentMinDev = minDev[i];
    const currentOptCount = optCount[i];
    const nextMinDev = minDev[i + 1];
    const nextOptCount = optCount[i + 1];

    for (let b = 0; b <= budget; b += 1) {
      let best = Number.POSITIVE_INFINITY;
      let count = 0;

      for (let v = spec.min; v <= spec.max; v += 1) {
        const cost = v * spec.cost;
        if (cost > b) {
          break;
        }
        const subDev = nextMinDev[b - cost];
        if (!Number.isFinite(subDev)) {
          continue;
        }
        const weightedDiff = (v - targetValue) * spec.cost;
        const candidateDev = weightedDiff * weightedDiff + subDev;

        if (candidateDev < best - PROJECTION_TIE_EPSILON) {
          best = candidateDev;
          count = nextOptCount[b - cost];
        } else if (Math.abs(candidateDev - best) <= PROJECTION_TIE_EPSILON) {
          count += nextOptCount[b - cost];
        }
      }

      currentMinDev[b] = best;
      currentOptCount[b] = count;
    }
  }

  if (!Number.isFinite(minDev[0][budget])) {
    throw new Error(
      `No valid integer projection exists for physical budget ${budget}.`,
    );
  }

  let remaining = budget;
  const result: [number, number, number, number] = [0, 0, 0, 0];

  for (let i = 0; i < traitCount; i += 1) {
    const spec = specs[i];
    const targetValue = target[i];
    const bestHere = minDev[i][remaining];
    const nextMinDev = minDev[i + 1];
    const nextOptCount = optCount[i + 1];

    const candidates: number[] = [];
    const weights: number[] = [];

    for (let v = spec.min; v <= spec.max; v += 1) {
      const cost = v * spec.cost;
      if (cost > remaining) {
        break;
      }
      const subDev = nextMinDev[remaining - cost];
      if (!Number.isFinite(subDev)) {
        continue;
      }
      const weightedDiff = (v - targetValue) * spec.cost;
      const candidateDev = weightedDiff * weightedDiff + subDev;
      if (Math.abs(candidateDev - bestHere) <= PROJECTION_TIE_EPSILON) {
        const ways = nextOptCount[remaining - cost];
        if (ways > 0) {
          candidates.push(v);
          weights.push(ways);
        }
      }
    }

    const chosen =
      candidates.length === 1
        ? candidates[0]
        : rng.weightedPick(candidates, weights);
    result[i] = chosen;
    remaining -= chosen * spec.cost;
  }

  return result;
}

/**
 * Produces an unmutated flower genome by blending two valid parental genomes
 * per DESIGN.md §11.2, using a shared blending coefficient for physical traits
 * followed by exact budget-preserving minimum-deviation integer projection.
 * Never mutates either parent genome.
 */
export function crossoverFlowerGenomes(
  parentA: FlowerGenome,
  parentB: FlowerGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerGenome {
  assertValidFlowerGenome(parentA, config);
  assertValidFlowerGenome(parentB, config);

  const { rgbMin, rgbMax } = config.genetics;
  const fg = config.genetics.flower;

  const alphaR = rng.next();
  const alphaG = rng.next();
  const alphaB = rng.next();
  const alphaPhysical = rng.next();
  const alphaReproduction = rng.next();

  const color = {
    r: clamp(
      Math.round(blendValue(parentA.color.r, parentB.color.r, alphaR)),
      rgbMin,
      rgbMax,
    ),
    g: clamp(
      Math.round(blendValue(parentA.color.g, parentB.color.g, alphaG)),
      rgbMin,
      rgbMax,
    ),
    b: clamp(
      Math.round(blendValue(parentA.color.b, parentB.color.b, alphaB)),
      rgbMin,
      rgbMax,
    ),
  };

  const blendedPhysical: readonly [number, number, number, number] = [
    blendValue(parentA.petalSize, parentB.petalSize, alphaPhysical),
    blendValue(parentA.corollaDepth, parentB.corollaDepth, alphaPhysical),
    blendValue(parentA.corollaWidth, parentB.corollaWidth, alphaPhysical),
    blendValue(
      parentA.nectarProduction,
      parentB.nectarProduction,
      alphaPhysical,
    ),
  ];

  const specs = getFlowerPhysicalTraitSpecs(config);
  const [petalSize, corollaDepth, corollaWidth, nectarProduction] =
    projectPhysicalAllocation(blendedPhysical, fg.physicalBudget, specs, rng);

  const maxRepro = Math.min(fg.reproductiveInvestmentMax, fg.reproductiveBudget);
  const reproductiveInvestment = clamp(
    blendValue(
      parentA.reproductiveInvestment,
      parentB.reproductiveInvestment,
      alphaReproduction,
    ),
    fg.reproductiveInvestmentMin,
    maxRepro,
  );

  return {
    color,
    petalSize,
    corollaDepth,
    corollaWidth,
    nectarProduction,
    reproductiveInvestment,
  };
}

/**
 * Creates a flower offspring genome by crossing over two valid parent genomes
 * and then applying flower genetic mutations. Never mutates either parent.
 */
export function createFlowerOffspringGenome(
  parentA: FlowerGenome,
  parentB: FlowerGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerGenome {
  const crossed = crossoverFlowerGenomes(parentA, parentB, rng, config);
  return mutateFlowerGenome(crossed, rng, config);
}

/**
 * Creates a bee offspring genome by copying its single depositing parent's
 * genome and applying random bee mutations (including large mutations).
 * Never mutates the parent genome.
 */
export function createBeeOffspringGenome(
  parentGenome: BeeGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): BeeGenome {
  assertValidBeeGenome(parentGenome, config);
  return mutateBeeGenome(parentGenome, rng, config, {
    allowLargePhysicalMutation: true,
  });
}
