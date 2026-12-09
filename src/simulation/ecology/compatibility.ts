import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp, getPollenProduction } from '../../shared/math.ts';
import type {
  BeeGenome,
  FlowerGenome,
  SimulationConfig,
} from '../../shared/types.ts';

/**
 * Calculates physical depth compatibility between a bee's proboscis and a
 * flower's corolla depth (DESIGN.md §7.2):
 *   depthCompatibility = min(1, proboscisLength / corollaDepth)
 */
export function calculateDepthCompatibility(
  proboscisLength: number,
  corollaDepth: number,
): number {
  if (corollaDepth <= 0) {
    return 1;
  }
  return clamp(Math.min(1, proboscisLength / corollaDepth), 0, 1);
}

/**
 * Calculates physical width compatibility between a bee's body width and a
 * flower's corolla width (DESIGN.md §7.2):
 *   widthCompatibility = 1 - abs(bodyWidth - corollaWidth) / widthSpan
 * Under default bounds [1, 10], widthSpan = 9.
 */
export function calculateWidthCompatibility(
  bodyWidth: number,
  corollaWidth: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const minWidth = Math.min(
    config.genetics.bee.bodyWidthMin,
    config.genetics.flower.corollaWidthMin,
  );
  const maxWidth = Math.max(
    config.genetics.bee.bodyWidthMax,
    config.genetics.flower.corollaWidthMax,
  );
  const span = maxWidth - minWidth;

  if (span <= 0) {
    return 1;
  }

  return clamp(1 - Math.abs(bodyWidth - corollaWidth) / span, 0, 1);
}

/**
 * Calculates nectar extraction probability (DESIGN.md §7.3):
 *   nectarExtractionProbability = depthCompatibility * widthCompatibility
 */
export function calculateNectarExtractionProbability(
  beeGenome: Pick<BeeGenome, 'proboscisLength' | 'bodyWidth'>,
  flowerGenome: Pick<FlowerGenome, 'corollaDepth' | 'corollaWidth'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const depthCompatibility = calculateDepthCompatibility(
    beeGenome.proboscisLength,
    flowerGenome.corollaDepth,
  );
  const widthCompatibility = calculateWidthCompatibility(
    beeGenome.bodyWidth,
    flowerGenome.corollaWidth,
    config,
  );
  return clamp(depthCompatibility * widthCompatibility, 0, 1);
}

/**
 * Calculates pollen pickup probability for a bee visiting a flower (DESIGN.md §8.2):
 *   pollenPickupProbability = pollenProduction * widthCompatibility
 */
export function calculatePollenPickupProbability(
  beeGenome: Pick<BeeGenome, 'bodyWidth'>,
  flowerGenome: Pick<FlowerGenome, 'corollaWidth' | 'reproductiveInvestment'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const pollenProduction = getPollenProduction(
    flowerGenome.reproductiveInvestment,
    config,
  );
  const widthCompatibility = calculateWidthCompatibility(
    beeGenome.bodyWidth,
    flowerGenome.corollaWidth,
    config,
  );
  return clamp(pollenProduction * widthCompatibility, 0, 1);
}

/**
 * Calculates conditional flower reproduction probability when a bee carrying
 * pollen from donor flower A visits receiving flower B (DESIGN.md §8.4):
 *   reproductionProbability = geneticCompatibility(A, B)
 *                           * reproductiveInvestment(B)
 *                           * widthCompatibility(bee, B)
 */
export function calculateFlowerReproductionProbability(
  donorGenome: FlowerGenome,
  receivingFlowerGenome: FlowerGenome,
  beeGenome: Pick<BeeGenome, 'bodyWidth'>,
  calculateFlowerGeneticCompatibility: (
    a: FlowerGenome,
    b: FlowerGenome,
    config?: SimulationConfig,
  ) => number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const geneticCompatibility = calculateFlowerGeneticCompatibility(
    donorGenome,
    receivingFlowerGenome,
    config,
  );
  const widthCompatibility = calculateWidthCompatibility(
    beeGenome.bodyWidth,
    receivingFlowerGenome.corollaWidth,
    config,
  );
  return clamp(
    geneticCompatibility *
      receivingFlowerGenome.reproductiveInvestment *
      widthCompatibility,
    0,
    1,
  );
}
