/**
 * Independent specification oracle.
 *
 * Every formula in this module is transcribed directly from docs/DESIGN.md
 * (section references inline) and deliberately does NOT import production
 * helpers from `src/`. Tests compare production output against these values
 * so that expected outcomes are never derived from the implementation itself.
 *
 * Numeric literals are the DESIGN.md §19 defaults. Where a formula depends on
 * a configurable parameter, the default is used unless an explicit override
 * argument is supplied.
 */

/** DESIGN.md §19 defaults, restated independently of src/shared/config.ts. */
export const SPEC = Object.freeze({
  fieldWidth: 100,
  fieldLength: 100,
  dayDuration: 120,
  fixedTimestep: 0.05, // ARCHITECTURE.md §7.1
  stepsPerDay: 2400, // TEST_PLAN.md §7.2
  dawnDuration: 15, // DESIGN.md §2.3 V2
  daylightDuration: 60, // DESIGN.md §2.3 V2
  sunsetDuration: 15, // DESIGN.md §2.3 V2
  nightDuration: 30, // DESIGN.md §2.3 V2
  dawnEnd: 15,
  daylightEnd: 75,
  sunsetEnd: 90,
  darknessStartTime: 90, // DESIGN.md §2.3 (15 + 60 + 15)
  midnightTime: 105, // DESIGN.md §2.3 (90 + 30/2)
  midnightStepOfDay: 2100, // ARCHITECTURE.md §7.5 (105 / 0.05)
  handlingDuration: 1,
  referenceFlowerWidth: 2,
  maxSeedDispersalRadius: 5,
  flowerSpacingMargin: 0.1,
  initialFlowerPatches: 20,
  flowersPerPatch: 3,
  initialFlowers: 60,
  hiveCount: 3,
  initialBeesPerHive: 15,
  initialBees: 45,
  maxBeesPerHive: 50,
  maxDailyBirthsPerHive: 20,
  maxTotalBees: 150,
  maxTotalDailyBirths: 60,
  minPopulationCap: 1, // DESIGN.md §9.1 V2
  maxPopulationCap: 2000, // DESIGN.md §9.1 V2
  defaultMaxFlowers: 2000, // DESIGN.md §19 V2
  defaultMaxBees: 2000, // DESIGN.md §19 V2
  flowerLifespanDays: 3,
  flowerLifespanSeconds: 360,
  beeLifespanDays: 5,
  beeLifespanSeconds: 600,
  physicalBudget: 20,
  reproductiveBudget: 1,
  dailyNectarVisits: 4,
  returnThreshold: 5,
  dailyCollectionRestTarget: 5, // DESIGN.md §6.9, §7.4 V2
  beeReproductionCost: 5,
  beeReproductionProbability: 0.5,
  beeMinDailyNectar: 3,
  minCompatibility: 0.2,
  maxCompatibility: 0.8,
  colourWeight: 0.6,
  petalWeight: 0.4,
  flightSpeedMultiplier: 3.0, // V1 §3 (supersedes 1.0x MVP default)
  minFlightSpeed: 0.9, // (20 + 16*1) * 3.0 / 120
  maxFlightSpeed: 4.5, // (20 + 16*10) * 3.0 / 120
  minDetectionRadius: 5,
  maxDetectionRadius: 30,
  mutationNone: 0.2,
  mutationOnePoint: 0.5,
  mutationTwoPoint: 0.28,
  mutationFivePoint: 0.02,
  nonBudgetedMutationProbability: 0.2,
  maxRgbMutation: 15,
  maxSelectivityMutation: 0.05,
  maxReproductiveInvestmentMutation: 0.05,
  initialSelectivityMax: 0.6,
});

/** Trait bounds from DESIGN.md §3 and §4. */
export const TRAIT_BOUNDS = Object.freeze({
  rgb: { min: 0, max: 255 },
  petalSize: { min: 1, max: 10, cost: 1 },
  corollaDepth: { min: 1, max: 10, cost: 1 },
  corollaWidth: { min: 1, max: 10, cost: 1 },
  nectarProduction: { min: 1, max: 3, cost: 2 },
  reproductiveInvestment: { min: 0, max: 1 },
  proboscisLength: { min: 1, max: 10, cost: 1 },
  bodyWidth: { min: 1, max: 10, cost: 1 },
  flightSpeed: { min: 1, max: 10, cost: 1 },
  detectionRadius: { min: 1, max: 10, cost: 1 },
  colorSelectivity: { min: 0, max: 1 },
});

export interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

const MAX_RGB_DISTANCE = 255 * Math.sqrt(3);

/** DESIGN.md §6.3 — normalized RGB Euclidean similarity. */
export function oracleColourSimilarity(a: Rgb, b: Rgb): number {
  const distance = Math.sqrt((a.r - b.r) ** 2 + (a.g - b.g) ** 2 + (a.b - b.b) ** 2);
  return 1 - distance / MAX_RGB_DISTANCE;
}

/** Minimal structural flower genome used by the oracle (matches FlowerGenome fields). */
export interface OracleFlowerGenome {
  readonly color: Rgb;
  readonly petalSize: number;
  readonly corollaDepth: number;
  readonly corollaWidth: number;
  readonly nectarProduction: number;
  readonly reproductiveInvestment: number;
}

/** Minimal structural bee genome used by the oracle (matches BeeGenome fields). */
export interface OracleBeeGenome {
  readonly preferredColor: Rgb;
  readonly colorSelectivity: number;
  readonly proboscisLength: number;
  readonly bodyWidth: number;
  readonly flightSpeed: number;
  readonly detectionRadius: number;
}

/** DESIGN.md §8.3 — the six normalized category differences, in spec order. */
export function oracleFlowerCategoryDifferences(
  a: OracleFlowerGenome,
  b: OracleFlowerGenome,
): readonly [number, number, number, number, number, number] {
  const dColour =
    Math.sqrt(
      (a.color.r - b.color.r) ** 2 + (a.color.g - b.color.g) ** 2 + (a.color.b - b.color.b) ** 2,
    ) / MAX_RGB_DISTANCE;
  return [
    dColour,
    Math.abs(a.petalSize - b.petalSize) / 9,
    Math.abs(a.corollaDepth - b.corollaDepth) / 9,
    Math.abs(a.corollaWidth - b.corollaWidth) / 9,
    Math.abs(a.nectarProduction - b.nectarProduction) / 2,
    Math.abs(a.reproductiveInvestment - b.reproductiveInvestment),
  ];
}

/** DESIGN.md §8.3 — RMS genetic distance over six categories. */
export function oracleFlowerGeneticDistance(a: OracleFlowerGenome, b: OracleFlowerGenome): number {
  const diffs = oracleFlowerCategoryDifferences(a, b);
  const sumSquares = diffs.reduce((sum, d) => sum + d * d, 0);
  return Math.sqrt(sumSquares / 6);
}

/** DESIGN.md §8.3 — geneticSimilarity = 1 - geneticDistance. */
export function oracleFlowerGeneticSimilarity(a: OracleFlowerGenome, b: OracleFlowerGenome): number {
  return 1 - oracleFlowerGeneticDistance(a, b);
}

/** DESIGN.md §8.3 — geneticCompatibility = 0.2 + 0.6 × similarity. */
export function oracleFlowerGeneticCompatibility(
  a: OracleFlowerGenome,
  b: OracleFlowerGenome,
): number {
  return 0.2 + 0.6 * oracleFlowerGeneticSimilarity(a, b);
}

/** DESIGN.md §7.2 — depth compatibility. */
export function oracleDepthCompatibility(proboscisLength: number, corollaDepth: number): number {
  return Math.min(1, proboscisLength / corollaDepth);
}

/** DESIGN.md §7.2 — width compatibility. */
export function oracleWidthCompatibility(bodyWidth: number, corollaWidth: number): number {
  return 1 - Math.abs(bodyWidth - corollaWidth) / 9;
}

/** DESIGN.md §7.3 — nectar extraction probability. */
export function oracleNectarExtractionProbability(
  proboscisLength: number,
  bodyWidth: number,
  corollaDepth: number,
  corollaWidth: number,
): number {
  return (
    oracleDepthCompatibility(proboscisLength, corollaDepth) *
    oracleWidthCompatibility(bodyWidth, corollaWidth)
  );
}

/** DESIGN.md §3.3 — derived pollen production. */
export function oraclePollenProduction(reproductiveInvestment: number): number {
  return 1 - reproductiveInvestment;
}

/** DESIGN.md §8.2 — pollen pickup probability. */
export function oraclePollenPickupProbability(
  pollenProduction: number,
  bodyWidth: number,
  corollaWidth: number,
): number {
  return pollenProduction * oracleWidthCompatibility(bodyWidth, corollaWidth);
}

/** DESIGN.md §8.4 — conditional flower reproduction probability. */
export function oracleFlowerReproductionProbability(
  geneticCompatibility: number,
  receivingReproductiveInvestment: number,
  receivingWidthCompatibility: number,
): number {
  return geneticCompatibility * receivingReproductiveInvestment * receivingWidthCompatibility;
}

/** DESIGN.md §6.5 — attraction score. */
export function oracleAttractionScore(colourSimilarity: number, petalSize: number): number {
  return 0.6 * colourSimilarity + 0.4 * (petalSize / 10);
}

/** DESIGN.md §6.5 — normalized selection probabilities. */
export function oracleSelectionProbabilities(scores: readonly number[]): number[] {
  const total = scores.reduce((sum, s) => sum + s, 0);
  if (total <= 0) {
    throw new Error('Selection requires a positive total attraction score.');
  }
  return scores.map((s) => s / total);
}

/** DESIGN.md §6.2 + V1 §3 — daily uninterrupted travel distance with multiplier. */
export function oracleDailyTravelDistance(
  flightSpeedGene: number,
  multiplier: number = SPEC.flightSpeedMultiplier,
): number {
  return (20 + 16 * flightSpeedGene) * multiplier;
}

/** DESIGN.md §6.2 + V1 §3 — world flight speed (units per simulated second). */
export function oracleWorldFlightSpeed(
  flightSpeedGene: number,
  dayDuration: number = SPEC.dayDuration,
  multiplier: number = SPEC.flightSpeedMultiplier,
): number {
  return oracleDailyTravelDistance(flightSpeedGene, multiplier) / dayDuration;
}

/** V1 §5 — estimated direct return travel time to hive (simulated seconds). */
export function oracleEstimatedReturnTime(
  distance: number,
  flightSpeedGene: number,
  dayDuration: number = SPEC.dayDuration,
  multiplier: number = SPEC.flightSpeedMultiplier,
): number {
  return distance / oracleWorldFlightSpeed(flightSpeedGene, dayDuration, multiplier);
}

/** V1 §4 — remaining simulated seconds until darkness begins (0 during darkness). */
export function oracleTimeUntilDarkness(
  timeOfDay: number,
  darknessStartTime: number = SPEC.darknessStartTime,
  dayDuration: number = SPEC.dayDuration,
): number {
  const t = ((timeOfDay % dayDuration) + dayDuration) % dayDuration;
  return Math.max(0, darknessStartTime - t);
}

/** DESIGN.md §6.2 — world detection radius. */
export function oracleWorldDetectionRadius(detectionRadiusGene: number): number {
  return 5 + (25 * (detectionRadiusGene - 1)) / 9;
}

/** DESIGN.md §2.2 — flower width (full diameter). */
export function oracleFlowerWidth(petalSize: number): number {
  return 0.4 * petalSize;
}

/** DESIGN.md §8.6 — flower radius. */
export function oracleFlowerRadius(petalSize: number): number {
  return 0.2 * petalSize;
}

/** DESIGN.md §8.6 — minimum flower centre spacing. */
export function oracleMinimumFlowerSpacing(
  petalSizeA: number,
  petalSizeB: number,
  margin = SPEC.flowerSpacingMargin,
): number {
  return oracleFlowerRadius(petalSizeA) + oracleFlowerRadius(petalSizeB) + margin;
}

/** DESIGN.md §2.3 — cosmetic day phase for a time within the day. */
export function oracleDayPhase(timeOfDay: number): 'dawn' | 'daylight' | 'sunset' | 'night' {
  const t = ((timeOfDay % SPEC.dayDuration) + SPEC.dayDuration) % SPEC.dayDuration;
  if (t < SPEC.dawnEnd) return 'dawn';
  if (t < SPEC.daylightEnd) return 'daylight';
  if (t < SPEC.sunsetEnd) return 'sunset';
  return 'night';
}

/** DESIGN.md §2.3 & ARCHITECTURE.md §6.3 — midnight-based display time from integer step offset. */
export function oracleTimeSinceMidnight(
  stepOfDay: number,
  stepsPerDay: number = SPEC.stepsPerDay,
  midnightStepOfDay: number = SPEC.midnightStepOfDay,
  fixedTimestep: number = SPEC.fixedTimestep,
): number {
  const normalizedStep = ((stepOfDay % stepsPerDay) + stepsPerDay) % stepsPerDay;
  const offsetSteps = (normalizedStep - midnightStepOfDay + stepsPerDay) % stepsPerDay;
  return offsetSteps * fixedTimestep;
}

/** Formats elapsed seconds since midnight as MM:SS (flooring sub-second fractions). */
export function oracleFormatClockMMSS(seconds: number): string {
  const totalSeconds = Math.max(0, Math.floor(seconds + 1e-9));
  const minutes = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** DESIGN.md §3.2 — weighted flower physical cost. */
export function oracleFlowerPhysicalCost(g: OracleFlowerGenome): number {
  return g.petalSize + g.corollaDepth + g.corollaWidth + 2 * g.nectarProduction;
}

/** DESIGN.md §4.2 — bee physical cost. */
export function oracleBeePhysicalCost(g: OracleBeeGenome): number {
  return g.proboscisLength + g.bodyWidth + g.flightSpeed + g.detectionRadius;
}

/**
 * DESIGN.md §12.1 — number of weighted resource points transferred between two
 * bee physical allocations (total weighted decrease, which equals total
 * weighted increase when the budget is preserved).
 */
export function oracleBeeTransferredPoints(parent: OracleBeeGenome, child: OracleBeeGenome): number {
  const deltas = [
    child.proboscisLength - parent.proboscisLength,
    child.bodyWidth - parent.bodyWidth,
    child.flightSpeed - parent.flightSpeed,
    child.detectionRadius - parent.detectionRadius,
  ];
  return deltas.reduce((sum, d) => sum + Math.max(0, d), 0);
}

/**
 * DESIGN.md §12.1 — weighted resource points transferred between two flower
 * physical allocations (nectar production costs 2 points per level).
 */
export function oracleFlowerTransferredPoints(
  parent: OracleFlowerGenome,
  child: OracleFlowerGenome,
): number {
  const weightedDeltas = [
    child.petalSize - parent.petalSize,
    child.corollaDepth - parent.corollaDepth,
    child.corollaWidth - parent.corollaWidth,
    2 * (child.nectarProduction - parent.nectarProduction),
  ];
  return weightedDeltas.reduce((sum, d) => sum + Math.max(0, d), 0);
}

/** Weighted L1 distance; equals 2 × transferred points when budgets match (TEST_PLAN §6.3). */
export function oracleFlowerWeightedL1(parent: OracleFlowerGenome, child: OracleFlowerGenome): number {
  return (
    Math.abs(child.petalSize - parent.petalSize) +
    Math.abs(child.corollaDepth - parent.corollaDepth) +
    Math.abs(child.corollaWidth - parent.corollaWidth) +
    2 * Math.abs(child.nectarProduction - parent.nectarProduction)
  );
}

/** Weighted L1 distance for bees; equals 2 × transferred points when budgets match. */
export function oracleBeeWeightedL1(parent: OracleBeeGenome, child: OracleBeeGenome): number {
  return (
    Math.abs(child.proboscisLength - parent.proboscisLength) +
    Math.abs(child.bodyWidth - parent.bodyWidth) +
    Math.abs(child.flightSpeed - parent.flightSpeed) +
    Math.abs(child.detectionRadius - parent.detectionRadius)
  );
}

/**
 * DESIGN.md §9 — bee reproduction credit arithmetic for one deposit.
 * Returns the number of reproduction attempts and remaining personal credit.
 */
export function oracleBeeReproductionAttempts(
  existingCredit: number,
  deposited: number,
  cost = SPEC.beeReproductionCost,
): { attempts: number; remainingCredit: number } {
  const total = existingCredit + deposited;
  const attempts = Math.floor(total / cost);
  return { attempts, remainingCredit: total - attempts * cost };
}

/** Population standard deviation (TEST_PLAN §10.3 convention). */
export function oraclePopulationStdDev(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const mean = values.reduce((s, v) => s + v, 0) / values.length;
  return Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length);
}

// ---------------------------------------------------------------------------
// Independent expected-value tables (hand-calculated; see inline derivations)
// ---------------------------------------------------------------------------

/** TEST_PLAN §6.5 colour similarity table. */
export const COLOUR_SIMILARITY_TABLE: readonly { a: Rgb; b: Rgb; expected: number }[] = [
  { a: { r: 0, g: 0, b: 0 }, b: { r: 0, g: 0, b: 0 }, expected: 1 },
  { a: { r: 255, g: 255, b: 255 }, b: { r: 255, g: 255, b: 255 }, expected: 1 },
  { a: { r: 0, g: 0, b: 0 }, b: { r: 255, g: 255, b: 255 }, expected: 0 },
  // 1 - 255 / (255√3) = 1 - 1/√3
  { a: { r: 255, g: 0, b: 0 }, b: { r: 0, g: 0, b: 0 }, expected: 0.42264973081037416 },
  // 1 - √2·255 / (255√3) = 1 - √(2/3)
  { a: { r: 255, g: 0, b: 0 }, b: { r: 0, g: 255, b: 0 }, expected: 0.18350341907227385 },
];

/** V1 §3 revised flight speed table at default 3.0× multiplier (gene → units/s, distance/day, reference widths/day). */
export const FLIGHT_SPEED_TABLE: readonly {
  gene: number;
  unitsPerSecond: number;
  distancePerDay: number;
  referenceWidthsPerDay: number;
}[] = [
  { gene: 1, unitsPerSecond: 108 / 120, distancePerDay: 108, referenceWidthsPerDay: 54 },
  { gene: 2, unitsPerSecond: 156 / 120, distancePerDay: 156, referenceWidthsPerDay: 78 },
  { gene: 3, unitsPerSecond: 204 / 120, distancePerDay: 204, referenceWidthsPerDay: 102 },
  { gene: 4, unitsPerSecond: 252 / 120, distancePerDay: 252, referenceWidthsPerDay: 126 },
  { gene: 5, unitsPerSecond: 300 / 120, distancePerDay: 300, referenceWidthsPerDay: 150 },
  { gene: 6, unitsPerSecond: 348 / 120, distancePerDay: 348, referenceWidthsPerDay: 174 },
  { gene: 7, unitsPerSecond: 396 / 120, distancePerDay: 396, referenceWidthsPerDay: 198 },
  { gene: 8, unitsPerSecond: 444 / 120, distancePerDay: 444, referenceWidthsPerDay: 222 },
  { gene: 9, unitsPerSecond: 492 / 120, distancePerDay: 492, referenceWidthsPerDay: 246 },
  { gene: 10, unitsPerSecond: 540 / 120, distancePerDay: 540, referenceWidthsPerDay: 270 },
];

/** DESIGN.md §6.2 detection radius: 5 + 25(g-1)/9 for every gene value. */
export const DETECTION_RADIUS_TABLE: readonly { gene: number; worldRadius: number }[] = Array.from(
  { length: 10 },
  (_, i) => ({ gene: i + 1, worldRadius: 5 + (25 * i) / 9 }),
);

/** DESIGN.md §2.2 flower width table. */
export const FLOWER_WIDTH_TABLE: readonly { petalSize: number; width: number; radius: number }[] =
  Array.from({ length: 10 }, (_, i) => ({
    petalSize: i + 1,
    width: 0.4 * (i + 1),
    radius: 0.2 * (i + 1),
  }));

/** TEST_PLAN §8.3 nectar extraction table. */
export const NECTAR_EXTRACTION_TABLE: readonly {
  proboscis: number;
  bodyWidth: number;
  corollaDepth: number;
  corollaWidth: number;
  expected: number;
}[] = [
  { proboscis: 5, bodyWidth: 5, corollaDepth: 5, corollaWidth: 5, expected: 1 },
  { proboscis: 10, bodyWidth: 5, corollaDepth: 5, corollaWidth: 5, expected: 1 },
  { proboscis: 5, bodyWidth: 5, corollaDepth: 10, corollaWidth: 5, expected: 0.5 },
  // D = 6/8 = 0.75; W = 1 - 3/9 = 2/3; P = 0.5
  { proboscis: 6, bodyWidth: 4, corollaDepth: 8, corollaWidth: 7, expected: 0.5 },
  { proboscis: 5, bodyWidth: 1, corollaDepth: 5, corollaWidth: 10, expected: 0 },
  { proboscis: 1, bodyWidth: 5, corollaDepth: 10, corollaWidth: 5, expected: 0.1 },
];

/** TEST_PLAN §8.6 bee reproduction credit table (zero existing credit unless stated). */
export const BEE_REPRODUCTION_CREDIT_TABLE: readonly {
  existingCredit: number;
  deposited: number;
  attempts: number;
  remainingCredit: number;
}[] = [
  { existingCredit: 0, deposited: 4, attempts: 0, remainingCredit: 4 }, // ECO-54
  { existingCredit: 0, deposited: 5, attempts: 1, remainingCredit: 0 }, // ECO-55
  { existingCredit: 0, deposited: 7, attempts: 1, remainingCredit: 2 }, // ECO-56
  { existingCredit: 0, deposited: 12, attempts: 2, remainingCredit: 2 }, // ECO-57
  { existingCredit: 3, deposited: 7, attempts: 2, remainingCredit: 0 }, // ECO-59
  { existingCredit: 4, deposited: 5, attempts: 1, remainingCredit: 4 }, // ECO-59
];

/**
 * Hand-calculated compatibility example (validator-derived, not in TEST_PLAN):
 *   A = rgb(255,0,0), petal 10, depth 1, width 5, nectar 2, RI 0.2  (cost 10+1+5+4 = 20)
 *   B = rgb(0,0,0),   petal 1, depth 10, width 5, nectar 2, RI 0.7  (cost 1+10+5+4 = 20)
 *   d = [1/√3, 1, 1, 0, 0, 0.5]; Σd² = 1/3 + 1 + 1 + 0.25 = 2.583333…
 *   distance = √(2.583333…/6) = 0.6561673228343176
 *   compatibility = 0.2 + 0.6 × (1 − 0.6561673228343176) = 0.4062996062994095
 */
export const COMPATIBILITY_EXAMPLES: readonly {
  name: string;
  a: OracleFlowerGenome;
  b: OracleFlowerGenome;
  distance: number;
  compatibility: number;
}[] = [
  {
    name: 'identical genomes (GEN-30)',
    a: {
      color: { r: 120, g: 40, b: 200 },
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.5,
    },
    b: {
      color: { r: 120, g: 40, b: 200 },
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.5,
    },
    distance: 0,
    compatibility: 0.8,
  },
  {
    name: 'reproductive investment 0 vs 1 only (GEN-34, TEST_PLAN §6.6)',
    a: {
      color: { r: 10, g: 20, b: 30 },
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0,
    },
    b: {
      color: { r: 10, g: 20, b: 30 },
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 1,
    },
    distance: 0.408248290463863,
    compatibility: 0.5550510257216822,
  },
  {
    name: 'mixed differences (validator hand calculation)',
    a: {
      color: { r: 255, g: 0, b: 0 },
      petalSize: 10,
      corollaDepth: 1,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.2,
    },
    b: {
      color: { r: 0, g: 0, b: 0 },
      petalSize: 1,
      corollaDepth: 10,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.7,
    },
    distance: 0.6561673228343176,
    compatibility: 0.4062996062994095,
  },
];
