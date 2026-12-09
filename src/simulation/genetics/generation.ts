import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  BeeGenome,
  FlowerGenome,
  RgbColor,
  SimulationConfig,
} from '../../shared/types.ts';
import type { SeededRng } from '../core/rng.ts';
import { mutateBeeGenome } from './mutation.ts';
import {
  assertValidBeeGenome,
  getBeePhysicalTraitSpecs,
  getFlowerPhysicalTraitSpecs,
  type PhysicalTraitSpec,
} from './validation.ts';

/** Options controlling random bee genome generation. */
export interface GenerateBeeGenomeOptions {
  /**
   * When true (default), samples colour selectivity from the initial range
   * (`[initialColorSelectivityMin, initialColorSelectivityMax]`, default 0–0.6)
   * per DESIGN.md §5.3. When false, samples from the full permitted range.
   */
  readonly useInitialSelectivityRange?: boolean;
}

const MAX_ALLOCATION_TABLE_CACHE_ENTRIES = 64;
const allocationTableCache = new Map<string, number[][]>();

function getAllocationCacheKey(
  budget: number,
  specs: readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec],
): string {
  return `${budget}|${specs.map((s) => `${s.min},${s.max},${s.cost}`).join('|')}`;
}

/**
 * Builds (or retrieves from a small bounded cache) a DP counting table where
 * `dp[i][b]` is the number of valid integer assignments to traits `i..3` with
 * exact weighted sum `b`. Enables exact uniform sampling over all valid
 * resource allocations with zero rejection loops.
 */
function getAllocationCountTable(
  budget: number,
  specs: readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec],
): number[][] {
  const key = getAllocationCacheKey(budget, specs);
  const cached = allocationTableCache.get(key);
  if (cached !== undefined) {
    return cached;
  }

  const traitCount = specs.length;
  const dp: number[][] = Array.from({ length: traitCount + 1 }, () =>
    new Array<number>(budget + 1).fill(0),
  );
  dp[traitCount][0] = 1;

  for (let i = traitCount - 1; i >= 0; i -= 1) {
    const spec = specs[i];
    const currentLayer = dp[i];
    const nextLayer = dp[i + 1];
    for (let b = 0; b <= budget; b += 1) {
      let ways = 0;
      for (let v = spec.min; v <= spec.max; v += 1) {
        const cost = v * spec.cost;
        if (cost > b) {
          break;
        }
        ways += nextLayer[b - cost];
      }
      currentLayer[b] = ways;
    }
  }

  if (allocationTableCache.size >= MAX_ALLOCATION_TABLE_CACHE_ENTRIES) {
    const oldestKey = allocationTableCache.keys().next().value;
    if (oldestKey !== undefined) {
      allocationTableCache.delete(oldestKey);
    }
  }
  allocationTableCache.set(key, dp);
  return dp;
}

function sampleValidPhysicalAllocation(
  budget: number,
  specs: readonly [PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec, PhysicalTraitSpec],
  rng: SeededRng,
): readonly [number, number, number, number] {
  const dp = getAllocationCountTable(budget, specs);
  const totalSolutions = dp[0][budget] ?? 0;
  if (totalSolutions <= 0) {
    throw new Error(
      `No valid integer physical allocation exists for budget ${budget}.`,
    );
  }

  let remaining = budget;
  const allocation: [number, number, number, number] = [0, 0, 0, 0];

  for (let i = 0; i < specs.length; i += 1) {
    const spec = specs[i];
    const nextLayer = dp[i + 1];
    const candidates: number[] = [];
    const weights: number[] = [];

    for (let v = spec.min; v <= spec.max; v += 1) {
      const cost = v * spec.cost;
      if (cost > remaining) {
        break;
      }
      const ways = nextLayer[remaining - cost];
      if (ways > 0) {
        candidates.push(v);
        weights.push(ways);
      }
    }

    const chosen =
      candidates.length === 1
        ? candidates[0]
        : rng.weightedPick(candidates, weights);
    allocation[i] = chosen;
    remaining -= chosen * spec.cost;
  }

  return allocation;
}

function generateRandomRgbColor(
  rng: SeededRng,
  config: SimulationConfig,
): RgbColor {
  const { rgbMin, rgbMax } = config.genetics;
  return {
    r: rng.nextInt(rgbMin, rgbMax),
    g: rng.nextInt(rgbMin, rgbMax),
    b: rng.nextInt(rgbMin, rgbMax),
  };
}

/**
 * Generates a uniformly sampled valid flower genome satisfying all trait bounds
 * and weighted physical/reproductive resource budgets.
 */
export function generateFlowerGenome(
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerGenome {
  const fg = config.genetics.flower;
  const specs = getFlowerPhysicalTraitSpecs(config);
  const [petalSize, corollaDepth, corollaWidth, nectarProduction] =
    sampleValidPhysicalAllocation(fg.physicalBudget, specs, rng);

  const maxRepro = Math.min(fg.reproductiveInvestmentMax, fg.reproductiveBudget);
  const reproductiveInvestment = rng.nextFloat(
    fg.reproductiveInvestmentMin,
    maxRepro,
  );

  return {
    color: generateRandomRgbColor(rng, config),
    petalSize,
    corollaDepth,
    corollaWidth,
    nectarProduction,
    reproductiveInvestment,
  };
}

/**
 * Generates a uniformly sampled valid bee genome satisfying all trait bounds
 * and the physical resource budget.
 */
export function generateBeeGenome(
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
  options?: GenerateBeeGenomeOptions,
): BeeGenome {
  const bg = config.genetics.bee;
  const specs = getBeePhysicalTraitSpecs(config);
  const [proboscisLength, bodyWidth, flightSpeed, detectionRadius] =
    sampleValidPhysicalAllocation(bg.physicalBudget, specs, rng);

  const useInitialRange = options?.useInitialSelectivityRange ?? true;
  const minSelectivity = useInitialRange
    ? bg.initialColorSelectivityMin
    : bg.colorSelectivityMin;
  const maxSelectivity = useInitialRange
    ? bg.initialColorSelectivityMax
    : bg.colorSelectivityMax;

  return {
    preferredColor: generateRandomRgbColor(rng, config),
    colorSelectivity: rng.nextFloat(minSelectivity, maxSelectivity),
    proboscisLength,
    bodyWidth,
    flightSpeed,
    detectionRadius,
  };
}

/**
 * Generates an initial hive founder bee genome using the provisional initial
 * colour selectivity range per DESIGN.md §5.2–5.3.
 */
export function generateFounderBeeGenome(
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): BeeGenome {
  return generateBeeGenome(rng, config, { useInitialSelectivityRange: true });
}

/**
 * Generates an initial worker bee genome derived from its hive's founder genome
 * with minor random mutations only (0, 1, or 2-point physical mutations; large
 * 5-point mutations excluded per DESIGN.md §12.3). Never mutates the founder.
 */
export function generateInitialWorkerGenome(
  founderGenome: BeeGenome,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): BeeGenome {
  assertValidBeeGenome(founderGenome, config);
  return mutateBeeGenome(founderGenome, rng, config, {
    allowLargePhysicalMutation: false,
  });
}
