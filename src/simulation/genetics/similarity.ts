import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp } from '../../shared/math.ts';
import type {
  FlowerGenome,
  RgbColor,
  SimulationConfig,
} from '../../shared/types.ts';

const SQRT_3 = Math.sqrt(3);
const DEFAULT_MAX_RGB_DISTANCE = 255 * SQRT_3;

function normalizedDifference(a: number, b: number, span: number): number {
  if (span <= 0) {
    return 0;
  }
  return Math.abs(a - b) / span;
}

/**
 * Calculates normalized RGB colour similarity in [0, 1] per DESIGN.md §6.3:
 *   colourSimilarity = 1 - sqrt((Ra-Rb)^2 + (Ga-Gb)^2 + (Ba-Bb)^2) / (255 * sqrt(3))
 */
export function calculateColorSimilarity(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  const distance = Math.sqrt(dr * dr + dg * dg + db * db);
  return clamp(1 - distance / DEFAULT_MAX_RGB_DISTANCE, 0, 1);
}

/**
 * Calculates the root-mean-square normalized genetic distance between two
 * flower genomes across the six genetic categories defined in DESIGN.md §8.3:
 * RGB colour (combined), petal size, corolla depth, corolla width, nectar
 * production, and reproductive investment. Derived pollen production is
 * excluded so reproductive allocation is counted exactly once.
 */
export function calculateFlowerGeneticDistance(
  a: FlowerGenome,
  b: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const rgbSpan = config.genetics.rgbMax - config.genetics.rgbMin;
  const maxRgbDistance = rgbSpan * SQRT_3;
  const dr = a.color.r - b.color.r;
  const dg = a.color.g - b.color.g;
  const db = a.color.b - b.color.b;
  const dColor =
    maxRgbDistance <= 0
      ? 0
      : Math.sqrt(dr * dr + dg * dg + db * db) / maxRgbDistance;

  const fg = config.genetics.flower;
  const dPetal = normalizedDifference(
    a.petalSize,
    b.petalSize,
    fg.petalSizeMax - fg.petalSizeMin,
  );
  const dDepth = normalizedDifference(
    a.corollaDepth,
    b.corollaDepth,
    fg.corollaDepthMax - fg.corollaDepthMin,
  );
  const dWidth = normalizedDifference(
    a.corollaWidth,
    b.corollaWidth,
    fg.corollaWidthMax - fg.corollaWidthMin,
  );
  const dNectar = normalizedDifference(
    a.nectarProduction,
    b.nectarProduction,
    fg.nectarProductionMax - fg.nectarProductionMin,
  );
  const dReproduction = normalizedDifference(
    a.reproductiveInvestment,
    b.reproductiveInvestment,
    fg.reproductiveInvestmentMax - fg.reproductiveInvestmentMin,
  );

  const meanSquare =
    (dColor * dColor +
      dPetal * dPetal +
      dDepth * dDepth +
      dWidth * dWidth +
      dNectar * dNectar +
      dReproduction * dReproduction) /
    6;

  return clamp(Math.sqrt(meanSquare), 0, 1);
}

/**
 * Calculates normalized genetic similarity between two flower genomes:
 *   geneticSimilarity = 1 - geneticDistance
 */
export function calculateFlowerGeneticSimilarity(
  a: FlowerGenome,
  b: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  return clamp(1 - calculateFlowerGeneticDistance(a, b, config), 0, 1);
}

/**
 * Calculates base genetic compatibility between two flower genomes per
 * DESIGN.md §8.3:
 *   geneticCompatibility = min + (max - min) * geneticSimilarity
 * Default range: [0.2, 0.8].
 */
export function calculateFlowerGeneticCompatibility(
  a: FlowerGenome,
  b: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const { minGeneticCompatibility, maxGeneticCompatibility } =
    config.reproduction;
  const similarity = calculateFlowerGeneticSimilarity(a, b, config);
  return (
    minGeneticCompatibility +
    (maxGeneticCompatibility - minGeneticCompatibility) * similarity
  );
}
