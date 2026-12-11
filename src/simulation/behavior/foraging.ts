import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { distance2D, getWorldDetectionRadius } from '../../shared/math.ts';
import type { Bee, Flower, SimulationConfig, Vec2 } from '../../shared/types.ts';
import type { SeededRng } from '../core/rng.ts';
import type { ColorSimilarityFn, EcologyStepContext } from '../ecology/contracts.ts';

/** Eligible flower paired with its raw attraction score. */
export interface FlowerAttractionEntry {
  readonly flower: Flower;
  readonly colorSimilarity: number;
  readonly attractionScore: number;
}

/** Eligible flower paired with its attraction score and normalized selection probability. */
export interface FlowerSelectionProbabilityEntry extends FlowerAttractionEntry {
  readonly probability: number;
}

/**
 * Determines whether a living flower is eligible for selection by a bee
 * according to DESIGN.md §6.4:
 * - Within the bee's world detection radius (inclusive boundary).
 * - Colour similarity >= bee's colour selectivity.
 * - Not already visited by this bee during the current biological day
 *   (`visitedFlowerIdsToday`).
 * - Nectar depletion does NOT exclude a flower.
 */
export function isFlowerEligible(
  bee: Bee,
  flower: Flower,
  calculateColorSimilarity: ColorSimilarityFn,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (bee.visitedFlowerIdsToday.has(flower.id)) {
    return false;
  }

  const worldDetectionRadius = getWorldDetectionRadius(
    bee.genome.detectionRadius,
    config,
  );
  if (distance2D(bee.position, flower.position) > worldDetectionRadius) {
    return false;
  }

  const colorSimilarity = calculateColorSimilarity(
    flower.genome.color,
    bee.genome.preferredColor,
  );
  return colorSimilarity >= bee.genome.colorSelectivity;
}

/**
 * Queries nearby living flowers via the step context and returns those
 * satisfying all flower detection eligibility rules (DESIGN.md §6.4).
 */
export function detectEligibleFlowers(
  bee: Bee,
  ctx: EcologyStepContext,
  calculateColorSimilarity: ColorSimilarityFn,
): Flower[] {
  const worldDetectionRadius = getWorldDetectionRadius(
    bee.genome.detectionRadius,
    ctx.config,
  );
  const candidates = ctx.queryFlowersInRadius(bee.position, worldDetectionRadius);
  const eligible: Flower[] = [];

  for (const flower of candidates) {
    // Guard against stale or dead flowers even if a spatial index hasn't flushed them.
    if (!ctx.world.flowers.has(flower.id)) {
      continue;
    }
    if (isFlowerEligible(bee, flower, calculateColorSimilarity, ctx.config)) {
      eligible.push(flower);
    }
  }

  return eligible;
}

/**
 * Calculates a flower's attraction score for a bee (DESIGN.md §6.5):
 *   attractionScore = colorAttractionWeight * colorSimilarity
 *                   + petalSizeAttractionWeight * (petalSize / petalSizeMax)
 * With default parameters: 0.6 * colorSimilarity + 0.4 * (petalSize / 10).
 */
export function calculateFlowerAttractionScore(
  bee: Bee,
  flower: Flower,
  calculateColorSimilarity: ColorSimilarityFn,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const colorSimilarity = calculateColorSimilarity(
    flower.genome.color,
    bee.genome.preferredColor,
  );
  const normalizedPetalSize =
    flower.genome.petalSize / config.genetics.flower.petalSizeMax;

  return (
    config.behavior.colorAttractionWeight * colorSimilarity +
    config.behavior.petalSizeAttractionWeight * normalizedPetalSize
  );
}

/**
 * Calculates attraction scores and normalized selection probabilities for a
 * list of eligible flowers (DESIGN.md §6.5).
 */
export function calculateFlowerSelectionProbabilities(
  bee: Bee,
  eligibleFlowers: readonly Flower[],
  calculateColorSimilarity: ColorSimilarityFn,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): FlowerSelectionProbabilityEntry[] {
  if (eligibleFlowers.length === 0) {
    return [];
  }

  const scored: FlowerAttractionEntry[] = eligibleFlowers.map((flower) => {
    const colorSimilarity = calculateColorSimilarity(
      flower.genome.color,
      bee.genome.preferredColor,
    );
    const normalizedPetalSize =
      flower.genome.petalSize / config.genetics.flower.petalSizeMax;
    const attractionScore =
      config.behavior.colorAttractionWeight * colorSimilarity +
      config.behavior.petalSizeAttractionWeight * normalizedPetalSize;

    return {
      flower,
      colorSimilarity,
      attractionScore,
    };
  });

  let totalScore = 0;
  for (const entry of scored) {
    totalScore += entry.attractionScore;
  }

  const uniformFallback = 1 / scored.length;
  return scored.map((entry) => ({
    ...entry,
    probability:
      totalScore > 0 ? entry.attractionScore / totalScore : uniformFallback,
  }));
}

/**
 * Probabilistically selects one target flower from the eligible set according
 * to normalized attraction weights (DESIGN.md §6.5).
 *
 * Returns null when no eligible flowers exist. A single eligible flower is
 * returned directly without competition.
 */
export function selectTargetFlower(
  bee: Bee,
  eligibleFlowers: readonly Flower[],
  calculateColorSimilarity: ColorSimilarityFn,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): Flower | null {
  if (eligibleFlowers.length === 0) {
    return null;
  }

  if (eligibleFlowers.length === 1) {
    return eligibleFlowers[0] as Flower;
  }

  const weights: number[] = [];
  let totalWeight = 0;
  for (const flower of eligibleFlowers) {
    const score = calculateFlowerAttractionScore(
      bee,
      flower,
      calculateColorSimilarity,
      config,
    );
    weights.push(score);
    totalWeight += score;
  }

  if (totalWeight <= 0) {
    return rng.pick(eligibleFlowers);
  }

  return rng.weightedPick(eligibleFlowers, weights);
}

/**
 * Picks a valid random exploration destination within the bounded field
 * [0, fieldWidth] x [0, fieldLength] using the simulation's seeded RNG.
 */
export function pickExplorationTarget(
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): Vec2 {
  return {
    x: rng.nextFloat(0, config.environment.fieldWidth),
    z: rng.nextFloat(0, config.environment.fieldLength),
  };
}
