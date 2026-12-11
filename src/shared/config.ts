import type {
  ConfigValidationResult,
  DeepPartial,
  DerivedSimulationConfig,
  SimulationConfig,
} from './types.ts';

const FLOAT_EPSILON = 1e-9;

/** Minimum allowed value for global maxFlowers / maxBees population caps. */
export const MIN_POPULATION_CAP = 1;

/** Maximum allowed value for global maxFlowers / maxBees population caps. */
export const MAX_POPULATION_CAP = 2000;

/** Default global population cap for both flowers and bees (DESIGN.md §9.1). */
export const DEFAULT_POPULATION_CAP = 2000;

/** Returns true iff `value` is a valid whole-number global population cap in [1, 2000]. */
export function isValidPopulationCap(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_POPULATION_CAP &&
    value <= MAX_POPULATION_CAP
  );
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * Default simulation configuration matching docs/DESIGN.md and docs/ARCHITECTURE.md.
 */
export const DEFAULT_SIMULATION_CONFIG: SimulationConfig = deepFreeze({
  environment: {
    fieldWidth: 100,
    fieldLength: 100,
    minTerrainElevation: 0,
    maxTerrainElevation: 3,
    petalSizeToWidthFactor: 0.4,
    referencePetalSize: 5,
    hiveRadius: 1.5,
  },
  time: {
    fixedTimestep: 0.05,
    dayDuration: 120,
    dawnDuration: 15,
    daylightDuration: 60,
    sunsetDuration: 15,
    nightDuration: 30,
    supportedSpeeds: [1, 2, 5, 10, 25, 50, 100],
  },
  population: {
    initialFlowerPatches: 20,
    flowersPerInitialPatch: 3,
    hiveCount: 3,
    initialBeesPerHive: 15,
    maxBeesPerHive: 50,
    maxDailyBirthsPerHive: 20,
    maxFlowers: DEFAULT_POPULATION_CAP,
    maxBees: DEFAULT_POPULATION_CAP,
  },
  genetics: {
    rgbMin: 0,
    rgbMax: 255,
    flower: {
      physicalBudget: 20,
      reproductiveBudget: 1,
      petalSizeMin: 1,
      petalSizeMax: 10,
      petalSizeCost: 1,
      corollaDepthMin: 1,
      corollaDepthMax: 10,
      corollaDepthCost: 1,
      corollaWidthMin: 1,
      corollaWidthMax: 10,
      corollaWidthCost: 1,
      nectarProductionMin: 1,
      nectarProductionMax: 3,
      nectarProductionCost: 2,
      reproductiveInvestmentMin: 0,
      reproductiveInvestmentMax: 1,
    },
    bee: {
      physicalBudget: 20,
      proboscisLengthMin: 1,
      proboscisLengthMax: 10,
      proboscisLengthCost: 1,
      bodyWidthMin: 1,
      bodyWidthMax: 10,
      bodyWidthCost: 1,
      flightSpeedMin: 1,
      flightSpeedMax: 10,
      flightSpeedCost: 1,
      detectionRadiusMin: 1,
      detectionRadiusMax: 10,
      detectionRadiusCost: 1,
      colorSelectivityMin: 0,
      colorSelectivityMax: 1,
      initialColorSelectivityMin: 0,
      initialColorSelectivityMax: 0.6,
    },
  },
  mutation: {
    noPhysicalMutationProbability: 0.2,
    smallPhysicalMutationProbability: 0.5,
    moderatePhysicalMutationProbability: 0.28,
    largePhysicalMutationProbability: 0.02,
    smallPhysicalMutationPoints: 1,
    moderatePhysicalMutationPoints: 2,
    largePhysicalMutationPoints: 5,
    nonBudgetedGeneMutationProbability: 0.2,
    maxRgbMutationDelta: 15,
    maxColorSelectivityMutationDelta: 0.05,
    maxReproductiveInvestmentMutationDelta: 0.05,
  },
  behavior: {
    flowerHandlingDuration: 1,
    colorAttractionWeight: 0.6,
    petalSizeAttractionWeight: 0.4,
    dailyTravelDistanceBase: 20,
    dailyTravelDistancePerSpeedLevel: 16,
    flightSpeedMultiplier: 3.0,
    minWorldDetectionRadius: 5,
    maxWorldDetectionRadius: 30,
  },
  nectar: {
    dailyNectarVisitsPerFlower: 4,
    beeReturnToHiveThreshold: 5,
    beeDailyCollectionRestTarget: 5,
  },
  reproduction: {
    minGeneticCompatibility: 0.2,
    maxGeneticCompatibility: 0.8,
    beeReproductionCost: 5,
    beeReproductionProbability: 0.5,
  },
  lifespan: {
    flowerLifespanDays: 3,
    beeMaxLifespanDays: 5,
    beeMinDailyNectar: 3,
  },
  placement: {
    maxSeedDispersalRadius: 5,
    flowerSpacingMargin: 0.1,
    maxPlacementAttempts: 32,
    initialPatchSpreadRadius: 5,
  },
});

function isFinitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function isProbability(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 1;
}

function isNonNegativeInteger(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0;
}

/**
 * Validates a SimulationConfig against all structural and biological invariants.
 */
export function validateSimulationConfig(
  config: SimulationConfig,
): ConfigValidationResult {
  const errors: string[] = [];

  // Environment
  const { environment } = config;
  if (!isFinitePositive(environment.fieldWidth)) {
    errors.push('environment.fieldWidth must be a positive finite number.');
  }
  if (!isFinitePositive(environment.fieldLength)) {
    errors.push('environment.fieldLength must be a positive finite number.');
  }
  if (
    !Number.isFinite(environment.minTerrainElevation) ||
    !Number.isFinite(environment.maxTerrainElevation) ||
    environment.minTerrainElevation > environment.maxTerrainElevation
  ) {
    errors.push(
      'environment.minTerrainElevation must be <= environment.maxTerrainElevation.',
    );
  }
  if (!isFinitePositive(environment.petalSizeToWidthFactor)) {
    errors.push('environment.petalSizeToWidthFactor must be positive.');
  }
  if (!isFinitePositive(environment.referencePetalSize)) {
    errors.push('environment.referencePetalSize must be positive.');
  }
  if (!isFinitePositive(environment.hiveRadius)) {
    errors.push('environment.hiveRadius must be positive.');
  }

  // Time
  const { time } = config;
  if (!isFinitePositive(time.fixedTimestep)) {
    errors.push('time.fixedTimestep must be positive.');
  }
  if (!isFinitePositive(time.dayDuration)) {
    errors.push('time.dayDuration must be positive.');
  }
  if (
    !isFiniteNonNegative(time.dawnDuration) ||
    !isFiniteNonNegative(time.daylightDuration) ||
    !isFiniteNonNegative(time.sunsetDuration) ||
    !isFiniteNonNegative(time.nightDuration)
  ) {
    errors.push('time lighting phase durations must be non-negative.');
  }
  const phaseSum =
    time.dawnDuration +
    time.daylightDuration +
    time.sunsetDuration +
    time.nightDuration;
  if (
    !Number.isFinite(phaseSum) ||
    Math.abs(phaseSum - time.dayDuration) > FLOAT_EPSILON
  ) {
    errors.push(
      `time lighting phase durations must sum to time.dayDuration (${time.dayDuration}), got ${phaseSum}.`,
    );
  }
  if (isFinitePositive(time.fixedTimestep) && isFinitePositive(time.dayDuration)) {
    if (time.fixedTimestep > time.dayDuration) {
      errors.push('time.fixedTimestep must not exceed time.dayDuration.');
    } else {
      const stepsPerDay = time.dayDuration / time.fixedTimestep;
      const roundedSteps = Math.round(stepsPerDay);
      if (
        !Number.isSafeInteger(roundedSteps) ||
        roundedSteps < 1 ||
        Math.abs(stepsPerDay - roundedSteps) > FLOAT_EPSILON ||
        Math.abs(roundedSteps * time.fixedTimestep - time.dayDuration) > FLOAT_EPSILON
      ) {
        errors.push(
          `time.dayDuration (${time.dayDuration}) must be an exact integer multiple of time.fixedTimestep (${time.fixedTimestep}).`,
        );
      }
    }
  }
  if (
    time.supportedSpeeds.length === 0 ||
    time.supportedSpeeds.some((speed) => !isFinitePositive(speed))
  ) {
    errors.push(
      'time.supportedSpeeds must contain at least one finite positive speed.',
    );
  }

  // Population
  const { population } = config;
  if (!isNonNegativeInteger(population.initialFlowerPatches)) {
    errors.push('population.initialFlowerPatches must be a non-negative integer.');
  }
  if (!isPositiveInteger(population.flowersPerInitialPatch)) {
    errors.push('population.flowersPerInitialPatch must be a positive integer.');
  }
  if (!isPositiveInteger(population.hiveCount)) {
    errors.push('population.hiveCount must be a positive integer.');
  }
  if (!isNonNegativeInteger(population.initialBeesPerHive)) {
    errors.push('population.initialBeesPerHive must be a non-negative integer.');
  }
  if (!isPositiveInteger(population.maxBeesPerHive)) {
    errors.push('population.maxBeesPerHive must be a positive integer.');
  }
  if (population.initialBeesPerHive > population.maxBeesPerHive) {
    errors.push(
      'population.initialBeesPerHive must not exceed population.maxBeesPerHive.',
    );
  }
  if (!isNonNegativeInteger(population.maxDailyBirthsPerHive)) {
    errors.push(
      'population.maxDailyBirthsPerHive must be a non-negative integer.',
    );
  }
  if (!isValidPopulationCap(population.maxFlowers)) {
    errors.push(
      `population.maxFlowers must be an integer between ${MIN_POPULATION_CAP} and ${MAX_POPULATION_CAP}.`,
    );
  }
  if (!isValidPopulationCap(population.maxBees)) {
    errors.push(
      `population.maxBees must be an integer between ${MIN_POPULATION_CAP} and ${MAX_POPULATION_CAP}.`,
    );
  }

  // Genetics
  const { genetics } = config;
  if (
    !Number.isInteger(genetics.rgbMin) ||
    !Number.isInteger(genetics.rgbMax) ||
    genetics.rgbMin < 0 ||
    genetics.rgbMax > 255 ||
    genetics.rgbMin > genetics.rgbMax
  ) {
    errors.push('genetics RGB bounds must be integers within [0, 255] with min <= max.');
  }

  const fg = genetics.flower;
  if (!isPositiveInteger(fg.physicalBudget)) {
    errors.push('genetics.flower.physicalBudget must be a positive integer.');
  }
  if (!isFinitePositive(fg.reproductiveBudget)) {
    errors.push('genetics.flower.reproductiveBudget must be positive.');
  }
  if (
    !isPositiveInteger(fg.petalSizeMin) ||
    !isPositiveInteger(fg.petalSizeMax) ||
    fg.petalSizeMin > fg.petalSizeMax ||
    !isPositiveInteger(fg.petalSizeCost)
  ) {
    errors.push('genetics.flower petalSize bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(fg.corollaDepthMin) ||
    !isPositiveInteger(fg.corollaDepthMax) ||
    fg.corollaDepthMin > fg.corollaDepthMax ||
    !isPositiveInteger(fg.corollaDepthCost)
  ) {
    errors.push('genetics.flower corollaDepth bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(fg.corollaWidthMin) ||
    !isPositiveInteger(fg.corollaWidthMax) ||
    fg.corollaWidthMin > fg.corollaWidthMax ||
    !isPositiveInteger(fg.corollaWidthCost)
  ) {
    errors.push('genetics.flower corollaWidth bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(fg.nectarProductionMin) ||
    !isPositiveInteger(fg.nectarProductionMax) ||
    fg.nectarProductionMin > fg.nectarProductionMax ||
    !isPositiveInteger(fg.nectarProductionCost)
  ) {
    errors.push('genetics.flower nectarProduction bounds and cost must be valid positive integers.');
  }
  const flowerMinCost =
    fg.petalSizeMin * fg.petalSizeCost +
    fg.corollaDepthMin * fg.corollaDepthCost +
    fg.corollaWidthMin * fg.corollaWidthCost +
    fg.nectarProductionMin * fg.nectarProductionCost;
  const flowerMaxCost =
    fg.petalSizeMax * fg.petalSizeCost +
    fg.corollaDepthMax * fg.corollaDepthCost +
    fg.corollaWidthMax * fg.corollaWidthCost +
    fg.nectarProductionMax * fg.nectarProductionCost;
  if (
    !Number.isFinite(flowerMinCost) ||
    !Number.isFinite(flowerMaxCost) ||
    fg.physicalBudget < flowerMinCost ||
    fg.physicalBudget > flowerMaxCost
  ) {
    errors.push(
      `genetics.flower.physicalBudget (${fg.physicalBudget}) is unreachable within trait cost bounds [${flowerMinCost}, ${flowerMaxCost}].`,
    );
  }
  if (
    !isProbability(fg.reproductiveInvestmentMin) ||
    !isProbability(fg.reproductiveInvestmentMax) ||
    fg.reproductiveInvestmentMin > fg.reproductiveInvestmentMax ||
    fg.reproductiveInvestmentMax > fg.reproductiveBudget
  ) {
    errors.push(
      'genetics.flower reproductiveInvestment bounds must be within [0, reproductiveBudget] with min <= max.',
    );
  }
  if (
    !isPositiveInteger(environment.referencePetalSize) ||
    environment.referencePetalSize < fg.petalSizeMin ||
    environment.referencePetalSize > fg.petalSizeMax
  ) {
    errors.push(
      'environment.referencePetalSize must be an integer within flower petalSize bounds.',
    );
  }

  const bg = genetics.bee;
  if (!isPositiveInteger(bg.physicalBudget)) {
    errors.push('genetics.bee.physicalBudget must be a positive integer.');
  }
  if (
    !isPositiveInteger(bg.proboscisLengthMin) ||
    !isPositiveInteger(bg.proboscisLengthMax) ||
    bg.proboscisLengthMin > bg.proboscisLengthMax ||
    !isPositiveInteger(bg.proboscisLengthCost)
  ) {
    errors.push('genetics.bee proboscisLength bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(bg.bodyWidthMin) ||
    !isPositiveInteger(bg.bodyWidthMax) ||
    bg.bodyWidthMin > bg.bodyWidthMax ||
    !isPositiveInteger(bg.bodyWidthCost)
  ) {
    errors.push('genetics.bee bodyWidth bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(bg.flightSpeedMin) ||
    !isPositiveInteger(bg.flightSpeedMax) ||
    bg.flightSpeedMin > bg.flightSpeedMax ||
    !isPositiveInteger(bg.flightSpeedCost)
  ) {
    errors.push('genetics.bee flightSpeed bounds and cost must be valid positive integers.');
  }
  if (
    !isPositiveInteger(bg.detectionRadiusMin) ||
    !isPositiveInteger(bg.detectionRadiusMax) ||
    bg.detectionRadiusMin > bg.detectionRadiusMax ||
    !isPositiveInteger(bg.detectionRadiusCost)
  ) {
    errors.push('genetics.bee detectionRadius bounds and cost must be valid positive integers.');
  }
  const beeMinCost =
    bg.proboscisLengthMin * bg.proboscisLengthCost +
    bg.bodyWidthMin * bg.bodyWidthCost +
    bg.flightSpeedMin * bg.flightSpeedCost +
    bg.detectionRadiusMin * bg.detectionRadiusCost;
  const beeMaxCost =
    bg.proboscisLengthMax * bg.proboscisLengthCost +
    bg.bodyWidthMax * bg.bodyWidthCost +
    bg.flightSpeedMax * bg.flightSpeedCost +
    bg.detectionRadiusMax * bg.detectionRadiusCost;
  if (
    !Number.isFinite(beeMinCost) ||
    !Number.isFinite(beeMaxCost) ||
    bg.physicalBudget < beeMinCost ||
    bg.physicalBudget > beeMaxCost
  ) {
    errors.push(
      `genetics.bee.physicalBudget (${bg.physicalBudget}) is unreachable within trait cost bounds [${beeMinCost}, ${beeMaxCost}].`,
    );
  }
  if (
    !isProbability(bg.colorSelectivityMin) ||
    !isProbability(bg.colorSelectivityMax) ||
    bg.colorSelectivityMin > bg.colorSelectivityMax
  ) {
    errors.push(
      'genetics.bee colorSelectivity bounds must be within [0, 1] with min <= max.',
    );
  }
  if (
    !isProbability(bg.initialColorSelectivityMin) ||
    !isProbability(bg.initialColorSelectivityMax) ||
    bg.initialColorSelectivityMin < bg.colorSelectivityMin ||
    bg.initialColorSelectivityMax > bg.colorSelectivityMax ||
    bg.initialColorSelectivityMin > bg.initialColorSelectivityMax
  ) {
    errors.push(
      'genetics.bee initialColorSelectivity bounds must be finite probabilities within colorSelectivity bounds.',
    );
  }

  // Mutation
  const { mutation } = config;
  if (
    !isProbability(mutation.noPhysicalMutationProbability) ||
    !isProbability(mutation.smallPhysicalMutationProbability) ||
    !isProbability(mutation.moderatePhysicalMutationProbability) ||
    !isProbability(mutation.largePhysicalMutationProbability)
  ) {
    errors.push('mutation physical probabilities must each be in [0, 1].');
  }
  const physicalMutationProbSum =
    mutation.noPhysicalMutationProbability +
    mutation.smallPhysicalMutationProbability +
    mutation.moderatePhysicalMutationProbability +
    mutation.largePhysicalMutationProbability;
  if (
    !Number.isFinite(physicalMutationProbSum) ||
    Math.abs(physicalMutationProbSum - 1) > FLOAT_EPSILON
  ) {
    errors.push(
      `mutation physical probabilities must sum to 1, got ${physicalMutationProbSum}.`,
    );
  }
  if (
    !isPositiveInteger(mutation.smallPhysicalMutationPoints) ||
    !isPositiveInteger(mutation.moderatePhysicalMutationPoints) ||
    !isPositiveInteger(mutation.largePhysicalMutationPoints)
  ) {
    errors.push('mutation physical point magnitudes must be positive integers.');
  }
  if (!isProbability(mutation.nonBudgetedGeneMutationProbability)) {
    errors.push('mutation.nonBudgetedGeneMutationProbability must be in [0, 1].');
  }
  if (
    !isNonNegativeInteger(mutation.maxRgbMutationDelta) ||
    !isFiniteNonNegative(mutation.maxColorSelectivityMutationDelta) ||
    !isFiniteNonNegative(mutation.maxReproductiveInvestmentMutationDelta)
  ) {
    errors.push('mutation maximum deltas must be valid non-negative values.');
  }

  // Behavior
  const { behavior } = config;
  if (!isFiniteNonNegative(behavior.flowerHandlingDuration)) {
    errors.push('behavior.flowerHandlingDuration must be non-negative.');
  }
  if (
    !isProbability(behavior.colorAttractionWeight) ||
    !isProbability(behavior.petalSizeAttractionWeight) ||
    Math.abs(
      behavior.colorAttractionWeight + behavior.petalSizeAttractionWeight - 1,
    ) > FLOAT_EPSILON
  ) {
    errors.push(
      'behavior.colorAttractionWeight and behavior.petalSizeAttractionWeight must be in [0, 1] and sum to 1.',
    );
  }
  if (
    !isFiniteNonNegative(behavior.dailyTravelDistanceBase) ||
    !isFinitePositive(behavior.dailyTravelDistancePerSpeedLevel)
  ) {
    errors.push('behavior daily travel distance parameters must be valid.');
  }
  if (!isFinitePositive(behavior.flightSpeedMultiplier)) {
    errors.push('behavior.flightSpeedMultiplier must be a positive finite number.');
  }
  if (
    !isFinitePositive(behavior.minWorldDetectionRadius) ||
    !isFinitePositive(behavior.maxWorldDetectionRadius) ||
    behavior.minWorldDetectionRadius > behavior.maxWorldDetectionRadius
  ) {
    errors.push(
      'behavior world detection radius bounds must be positive with min <= max.',
    );
  }

  // Nectar
  const { nectar } = config;
  if (!isPositiveInteger(nectar.dailyNectarVisitsPerFlower)) {
    errors.push('nectar.dailyNectarVisitsPerFlower must be a positive integer.');
  }
  if (!isFinitePositive(nectar.beeReturnToHiveThreshold)) {
    errors.push('nectar.beeReturnToHiveThreshold must be positive.');
  }
  if (!isFinitePositive(nectar.beeDailyCollectionRestTarget)) {
    errors.push(
      'nectar.beeDailyCollectionRestTarget must be a positive finite number.',
    );
  }

  // Reproduction
  const { reproduction } = config;
  if (
    !isProbability(reproduction.minGeneticCompatibility) ||
    !isProbability(reproduction.maxGeneticCompatibility) ||
    reproduction.minGeneticCompatibility > reproduction.maxGeneticCompatibility
  ) {
    errors.push(
      'reproduction genetic compatibility bounds must be in [0, 1] with min <= max.',
    );
  }
  if (!isFinitePositive(reproduction.beeReproductionCost)) {
    errors.push('reproduction.beeReproductionCost must be positive.');
  }
  if (!isProbability(reproduction.beeReproductionProbability)) {
    errors.push('reproduction.beeReproductionProbability must be in [0, 1].');
  }

  // Lifespan
  const { lifespan } = config;
  if (!isFinitePositive(lifespan.flowerLifespanDays)) {
    errors.push('lifespan.flowerLifespanDays must be positive.');
  }
  if (!isFinitePositive(lifespan.beeMaxLifespanDays)) {
    errors.push('lifespan.beeMaxLifespanDays must be positive.');
  }
  if (!isFiniteNonNegative(lifespan.beeMinDailyNectar)) {
    errors.push('lifespan.beeMinDailyNectar must be non-negative.');
  }

  // Placement
  const { placement } = config;
  if (!isFinitePositive(placement.maxSeedDispersalRadius)) {
    errors.push('placement.maxSeedDispersalRadius must be positive.');
  }
  if (!isFiniteNonNegative(placement.flowerSpacingMargin)) {
    errors.push('placement.flowerSpacingMargin must be non-negative.');
  }
  if (!isPositiveInteger(placement.maxPlacementAttempts)) {
    errors.push('placement.maxPlacementAttempts must be a positive integer.');
  }
  if (!isFinitePositive(placement.initialPatchSpreadRadius)) {
    errors.push('placement.initialPatchSpreadRadius must be positive.');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Computes derived configuration values from underlying parameters rather than
 * duplicating them as independent constants.
 */
export function deriveSimulationConfig(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): DerivedSimulationConfig {
  const { environment, time, population, genetics, behavior, lifespan } = config;

  const minDailyTravel =
    (behavior.dailyTravelDistanceBase +
      behavior.dailyTravelDistancePerSpeedLevel * genetics.bee.flightSpeedMin) *
    behavior.flightSpeedMultiplier;
  const maxDailyTravel =
    (behavior.dailyTravelDistanceBase +
      behavior.dailyTravelDistancePerSpeedLevel * genetics.bee.flightSpeedMax) *
    behavior.flightSpeedMultiplier;

  const stepsPerDay = Math.round(time.dayDuration / time.fixedTimestep);
  const darknessStartTime =
    time.dawnDuration + time.daylightDuration + time.sunsetDuration;
  const midnightTime = darknessStartTime + time.nightDuration / 2;
  const midnightStepOfDay =
    time.nightDuration <= 0
      ? 0
      : ((Math.round(midnightTime / time.fixedTimestep) % stepsPerDay) +
          stepsPerDay) %
        stepsPerDay;

  return {
    initialFlowerPopulation: Math.min(
      population.initialFlowerPatches * population.flowersPerInitialPatch,
      population.maxFlowers,
    ),
    initialBeePopulation: Math.min(
      population.hiveCount * population.initialBeesPerHive,
      population.maxBees,
    ),
    maxTotalBees: Math.min(
      population.hiveCount * population.maxBeesPerHive,
      population.maxBees,
    ),
    maxDailyBeeBirths: population.hiveCount * population.maxDailyBirthsPerHive,
    referenceFlowerWidth:
      environment.petalSizeToWidthFactor * environment.referencePetalSize,
    stepsPerDay,
    darknessStartTime,
    midnightTime,
    midnightStepOfDay,
    flowerLifespanSeconds: lifespan.flowerLifespanDays * time.dayDuration,
    beeMaxLifespanSeconds: lifespan.beeMaxLifespanDays * time.dayDuration,
    minWorldFlightSpeed: minDailyTravel / time.dayDuration,
    maxWorldFlightSpeed: maxDailyTravel / time.dayDuration,
  };
}

/**
 * Merges optional nested overrides with DEFAULT_SIMULATION_CONFIG and validates
 * the resulting configuration, throwing an Error if any constraint is violated.
 */
export function createSimulationConfig(
  overrides?: DeepPartial<SimulationConfig>,
): SimulationConfig {
  const merged: SimulationConfig = {
    environment: {
      ...DEFAULT_SIMULATION_CONFIG.environment,
      ...overrides?.environment,
    },
    time: {
      ...DEFAULT_SIMULATION_CONFIG.time,
      ...overrides?.time,
    },
    population: {
      ...DEFAULT_SIMULATION_CONFIG.population,
      ...overrides?.population,
    },
    genetics: {
      rgbMin: overrides?.genetics?.rgbMin ?? DEFAULT_SIMULATION_CONFIG.genetics.rgbMin,
      rgbMax: overrides?.genetics?.rgbMax ?? DEFAULT_SIMULATION_CONFIG.genetics.rgbMax,
      flower: {
        ...DEFAULT_SIMULATION_CONFIG.genetics.flower,
        ...overrides?.genetics?.flower,
      },
      bee: {
        ...DEFAULT_SIMULATION_CONFIG.genetics.bee,
        ...overrides?.genetics?.bee,
      },
    },
    mutation: {
      ...DEFAULT_SIMULATION_CONFIG.mutation,
      ...overrides?.mutation,
    },
    behavior: {
      ...DEFAULT_SIMULATION_CONFIG.behavior,
      ...overrides?.behavior,
    },
    nectar: {
      ...DEFAULT_SIMULATION_CONFIG.nectar,
      ...overrides?.nectar,
    },
    reproduction: {
      ...DEFAULT_SIMULATION_CONFIG.reproduction,
      ...overrides?.reproduction,
    },
    lifespan: {
      ...DEFAULT_SIMULATION_CONFIG.lifespan,
      ...overrides?.lifespan,
    },
    placement: {
      ...DEFAULT_SIMULATION_CONFIG.placement,
      ...overrides?.placement,
    },
  };

  const validation = validateSimulationConfig(merged);
  if (!validation.valid) {
    throw new Error(
      `Invalid simulation configuration:\n- ${validation.errors.join('\n- ')}`,
    );
  }

  return merged;
}
