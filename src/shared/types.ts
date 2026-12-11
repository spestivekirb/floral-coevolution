/**
 * Shared data contracts and domain types for Floral Coevolution.
 *
 * This module must remain independent of React, Three.js, Recharts,
 * browser DOM APIs, and higher-level simulation or UI implementations.
 */

/** Unique, stable identifier for an entity within a single simulation run. */
export type EntityId = string;

/** Entity categories that can be inspected or referenced. */
export type EntityKind = 'bee' | 'flower' | 'hive';

/** Deterministic seed accepted by the simulation PRNG. */
export type SimulationSeed = number | string;

/** Two-dimensional horizontal world coordinate (X and Z plane). */
export interface Vec2 {
  readonly x: number;
  readonly z: number;
}

/** Integer RGB colour representation (each channel in [0, 255]). */
export interface RgbColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

/** Cosmetic lighting phases within a simulated day. */
export type DayPhase = 'dawn' | 'daylight' | 'sunset' | 'night';

/** Supported simulation speed multipliers. */
export type SimulationSpeed = 1 | 2 | 5 | 10 | 25 | 50 | 100;

/** Recursive partial helper for configuration overrides. */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

/** Recursive readonly helper protecting nested authoritative state from mutation. */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends ReadonlyMap<infer K, infer V>
    ? ReadonlyMap<DeepReadonly<K>, DeepReadonly<V>>
    : T extends ReadonlySet<infer U>
      ? ReadonlySet<DeepReadonly<U>>
      : T extends readonly (infer U)[]
        ? readonly DeepReadonly<U>[]
        : T extends object
          ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
          : T;

// ---------------------------------------------------------------------------
// Genomes (immutable during an organism's lifetime)
// ---------------------------------------------------------------------------

/**
 * Inherited genetic traits of a flower.
 *
 * Physical resource constraint:
 *   petalSize + corollaDepth + corollaWidth + 2 * nectarProduction = 20
 *
 * Reproductive resource constraint:
 *   pollenProduction + reproductiveInvestment = 1
 *   (pollenProduction is derived as 1 - reproductiveInvestment)
 */
export interface FlowerGenome {
  readonly color: RgbColor;
  readonly petalSize: number;
  readonly corollaDepth: number;
  readonly corollaWidth: number;
  readonly nectarProduction: number;
  readonly reproductiveInvestment: number;
}

/**
 * Inherited genetic traits of a bee.
 *
 * Physical resource constraint:
 *   proboscisLength + bodyWidth + flightSpeed + detectionRadius = 20
 */
export interface BeeGenome {
  readonly preferredColor: RgbColor;
  readonly colorSelectivity: number;
  readonly proboscisLength: number;
  readonly bodyWidth: number;
  readonly flightSpeed: number;
  readonly detectionRadius: number;
}

// ---------------------------------------------------------------------------
// Entities and Runtime State
// ---------------------------------------------------------------------------

/** Explicit finite-state-machine states for bee behaviour. */
export type BeeBehaviorState =
  | 'searching'
  | 'travelling_to_flower'
  | 'handling_flower'
  | 'returning_to_hive'
  | 'returning_to_hive_for_night'
  | 'depositing'
  | 'resting_in_hive';

/**
 * Pollen memory retained from the most recently visited flower during
 * the current simulated day.
 */
export interface PollenMemory {
  readonly flowerId: EntityId;
  readonly flowerGenome: FlowerGenome;
  readonly hasPollen: boolean;
}

/** Runtime representation of a living bee. */
export interface Bee {
  readonly id: EntityId;
  readonly hiveId: EntityId;
  readonly genome: BeeGenome;
  readonly birthTime: number;
  /**
   * Newborn bees are exempt from the daily nectar survival check on their
   * partial birth day; initial bees are subject to it after day 1.
   */
  exemptFromDailySurvival: boolean;
  age: number;
  position: Vec2;
  /** Direction of travel in radians within the horizontal XZ plane. */
  heading: number;
  state: BeeBehaviorState;
  targetFlowerId: EntityId | null;
  exploreTarget: Vec2 | null;
  handlingRemaining: number;
  carriedNectar: number;
  dailyNectarCollected: number;
  lifetimeNectarCollected: number;
  /** Deposited nectar retained by this bee toward reproduction attempts. */
  depositedNectarCredit: number;
  pollenMemory: PollenMemory | null;
  /** Most recently visited flower ID (retained for backward compatibility). */
  lastVisitedFlowerId: EntityId | null;
  /**
   * Internal set of unique flower IDs for which this bee has completed a visit
   * during the current biological accounting day (cleared at midnight).
   */
  visitedFlowerIdsToday: Set<EntityId>;
  offspringCount: number;
}

/** Runtime representation of a living flower. */
export interface Flower {
  readonly id: EntityId;
  readonly genome: FlowerGenome;
  readonly birthTime: number;
  readonly position: Vec2;
  age: number;
  remainingNectarVisits: number;
  offspringCount: number;
}

/** Runtime representation of a stationary beehive. */
export interface Hive {
  readonly id: EntityId;
  readonly position: Vec2;
  readonly radius: number;
  /** Used only during initial worker generation. */
  readonly founderGenome: BeeGenome;
  dailyBirths: number;
  dailyDeaths: number;
  totalDepositedNectar: number;
}

// ---------------------------------------------------------------------------
// Clock, World State, Snapshots and Selection
// ---------------------------------------------------------------------------

/**
 * Authoritative simulation clock state.
 *
 * `stepCount` and `stepOfDay` are exact integers so daily boundaries never
 * suffer from accumulated floating-point drift across fixed timesteps.
 */
export interface SimulationClock {
  /** Total fixed simulation steps executed (authoritative integer time base). */
  stepCount: number;
  /** Current step index within the current lighting cycle, in [0, stepsPerDay - 1]. */
  stepOfDay: number;
  /** Total elapsed simulated time in seconds, derived as stepCount * fixedTimestep. */
  elapsedTime: number;
  /** Current lighting cycle day (1-indexed, increments at sunrise stepOfDay === 0). */
  day: number;
  /**
   * Current biological accounting day (1-indexed, increments at each midnight).
   * Under default 120s lighting cycles with midnight at 105s:
   *   [0, 105s) -> biologicalDay 1
   *   [105s, 225s) -> biologicalDay 2, etc.
   */
  biologicalDay: number;
  /** Elapsed simulated seconds within the current lighting cycle, in [0, dayDuration). */
  timeOfDay: number;
  /**
   * Elapsed simulated seconds since the previous biological midnight, in [0, dayDuration),
   * derived from the exact integer step offset from `midnightStepOfDay`.
   */
  timeSinceMidnight: number;
  /** Current lighting phase derived from timeOfDay. */
  phase: DayPhase;
  /** True during the darkness/night phase (`timeOfDay >= darknessStartTime`). */
  isDark: boolean;
  /** True during the post-midnight dark window before sunrise (`timeOfDay >= midnightTime`). */
  isPostMidnightNight: boolean;
}

/** Per-day biological event counters captured before daily resets. */
export interface DailyEventCounters {
  flowerBirths: number;
  flowerDeaths: number;
  beeBirths: number;
  beeDeaths: number;
  beeStarvationDeaths: number;
  totalNectarCollected: number;
  successfulNectarExtractions: number;
  failedNectarExtractions: number;
  successfulPollinations: number;
  flowerReproductionSpaceFailures: number;
  beeReproductionLimitFailures: number;
}

/** Authoritative mutable world state owned solely by the simulation engine. */
export interface WorldState {
  readonly seed: SimulationSeed;
  readonly config: SimulationConfig;
  clock: SimulationClock;
  hives: Map<EntityId, Hive>;
  flowers: Map<EntityId, Flower>;
  bees: Map<EntityId, Bee>;
  /** Monotonic counter ensuring entity IDs are never reused within a run. */
  nextEntityNumericId: number;
  dailyEvents: DailyEventCounters;
}

/** Deeply read-only entity views exposed outside the simulation engine. */
export type ReadonlyBee = Omit<DeepReadonly<Bee>, 'visitedFlowerIdsToday'> & {
  /** Read-only, insertion-ordered flower IDs completed by this bee today. */
  readonly visitedFlowerIdsToday: readonly EntityId[];
};
export type ReadonlyFlower = DeepReadonly<Flower>;
export type ReadonlyHive = DeepReadonly<Hive>;
export type ReadonlySimulationClock = DeepReadonly<SimulationClock>;
export type ReadonlyDailyEventCounters = DeepReadonly<DailyEventCounters>;

/**
 * Read-only view of the simulation world exposed to rendering, analytics,
 * and UI consumers without permitting mutation of authoritative state.
 */
export interface SimulationSnapshot {
  readonly seed: SimulationSeed;
  readonly config: DeepReadonly<SimulationConfig>;
  readonly clock: ReadonlySimulationClock;
  readonly hives: ReadonlyMap<EntityId, ReadonlyHive>;
  readonly flowers: ReadonlyMap<EntityId, ReadonlyFlower>;
  readonly bees: ReadonlyMap<EntityId, ReadonlyBee>;
  readonly dailyEvents: ReadonlyDailyEventCounters;
}

/** Identifies the currently selected entity for UI inspection. */
export interface EntitySelection {
  readonly kind: EntityKind;
  readonly id: EntityId;
}

/** Discriminated union returned when looking up an entity by ID. */
export type EntityRecord =
  | { readonly kind: 'bee'; readonly entity: ReadonlyBee }
  | { readonly kind: 'flower'; readonly entity: ReadonlyFlower }
  | { readonly kind: 'hive'; readonly entity: ReadonlyHive };

// ---------------------------------------------------------------------------
// Analytics and Historical Statistics
// ---------------------------------------------------------------------------

/** Summary statistics for a single numeric genetic trait. */
export interface TraitStats {
  readonly mean: number;
  readonly stdDev: number;
}

/** Aggregated RGB colour bucket preserving multi-modal colour distributions. */
export interface ColorBin {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly count: number;
}

/** Population-level genetic statistics for living flowers. */
export interface FlowerTraitStatistics {
  readonly red: TraitStats;
  readonly green: TraitStats;
  readonly blue: TraitStats;
  readonly petalSize: TraitStats;
  readonly corollaDepth: TraitStats;
  readonly corollaWidth: TraitStats;
  readonly nectarProduction: TraitStats;
  readonly reproductiveInvestment: TraitStats;
  readonly pollenProduction: TraitStats;
}

/** Population-level genetic statistics for living bees. */
export interface BeeTraitStatistics {
  readonly preferredRed: TraitStats;
  readonly preferredGreen: TraitStats;
  readonly preferredBlue: TraitStats;
  readonly colorSelectivity: TraitStats;
  readonly proboscisLength: TraitStats;
  readonly bodyWidth: TraitStats;
  readonly flightSpeed: TraitStats;
  readonly detectionRadius: TraitStats;
}

/** Per-hive population, event and genetic statistics at a snapshot point. */
export interface HiveStatisticsSnapshot {
  readonly hiveId: EntityId;
  readonly population: number;
  readonly dailyBirths: number;
  readonly dailyDeaths: number;
  readonly totalDepositedNectar: number;
  /** Null when the hive has no living bees (extinct). */
  readonly traits: BeeTraitStatistics | null;
  readonly preferredColorDistribution: readonly ColorBin[];
}

/** Historical simulation statistics snapshot recorded on simulation time. */
export interface StatisticsSnapshot {
  readonly day: number;
  readonly elapsedTime: number;
  readonly flowerPopulation: number;
  readonly beePopulation: number;
  /** Null when no living flowers remain. */
  readonly flowerTraits: FlowerTraitStatistics | null;
  /** Null when no living bees remain. */
  readonly beeTraits: BeeTraitStatistics | null;
  readonly flowerColorDistribution: readonly ColorBin[];
  readonly beePreferredColorDistribution: readonly ColorBin[];
  readonly hives: readonly HiveStatisticsSnapshot[];
  readonly events: ReadonlyDailyEventCounters;
}

// ---------------------------------------------------------------------------
// Simulation Configuration Contracts
// ---------------------------------------------------------------------------

export interface EnvironmentConfig {
  readonly fieldWidth: number;
  readonly fieldLength: number;
  readonly minTerrainElevation: number;
  readonly maxTerrainElevation: number;
  readonly petalSizeToWidthFactor: number;
  readonly referencePetalSize: number;
  readonly hiveRadius: number;
}

export interface TimeConfig {
  readonly fixedTimestep: number;
  readonly dayDuration: number;
  readonly dawnDuration: number;
  readonly daylightDuration: number;
  readonly sunsetDuration: number;
  readonly nightDuration: number;
  readonly supportedSpeeds: readonly SimulationSpeed[];
}

/** Independent global living population caps for flowers and bees. */
export interface PopulationCaps {
  readonly maxFlowers: number;
  readonly maxBees: number;
}

/** Distinct admission outcome when queuing a flower birth for Stage 7. */
export type FlowerBirthQueueOutcome =
  | 'queued'
  | 'population_cap'
  | 'invalid_position';

/** Distinct admission outcome when queuing a bee birth for Stage 7. */
export type BeeBirthQueueOutcome =
  | 'queued'
  | 'missing_hive'
  | 'hive_population_limit'
  | 'hive_daily_birth_limit'
  | 'global_population_cap';

export interface PopulationConfig {
  readonly initialFlowerPatches: number;
  readonly flowersPerInitialPatch: number;
  readonly hiveCount: number;
  readonly initialBeesPerHive: number;
  readonly maxBeesPerHive: number;
  readonly maxDailyBirthsPerHive: number;
  readonly maxFlowers: number;
  readonly maxBees: number;
}

export interface FlowerGeneticsConfig {
  readonly physicalBudget: number;
  readonly reproductiveBudget: number;
  readonly petalSizeMin: number;
  readonly petalSizeMax: number;
  readonly petalSizeCost: number;
  readonly corollaDepthMin: number;
  readonly corollaDepthMax: number;
  readonly corollaDepthCost: number;
  readonly corollaWidthMin: number;
  readonly corollaWidthMax: number;
  readonly corollaWidthCost: number;
  readonly nectarProductionMin: number;
  readonly nectarProductionMax: number;
  readonly nectarProductionCost: number;
  readonly reproductiveInvestmentMin: number;
  readonly reproductiveInvestmentMax: number;
}

export interface BeeGeneticsConfig {
  readonly physicalBudget: number;
  readonly proboscisLengthMin: number;
  readonly proboscisLengthMax: number;
  readonly proboscisLengthCost: number;
  readonly bodyWidthMin: number;
  readonly bodyWidthMax: number;
  readonly bodyWidthCost: number;
  readonly flightSpeedMin: number;
  readonly flightSpeedMax: number;
  readonly flightSpeedCost: number;
  readonly detectionRadiusMin: number;
  readonly detectionRadiusMax: number;
  readonly detectionRadiusCost: number;
  readonly colorSelectivityMin: number;
  readonly colorSelectivityMax: number;
  readonly initialColorSelectivityMin: number;
  readonly initialColorSelectivityMax: number;
}

export interface GeneticsConfig {
  readonly rgbMin: number;
  readonly rgbMax: number;
  readonly flower: FlowerGeneticsConfig;
  readonly bee: BeeGeneticsConfig;
}

export interface MutationConfig {
  readonly noPhysicalMutationProbability: number;
  readonly smallPhysicalMutationProbability: number;
  readonly moderatePhysicalMutationProbability: number;
  readonly largePhysicalMutationProbability: number;
  readonly smallPhysicalMutationPoints: number;
  readonly moderatePhysicalMutationPoints: number;
  readonly largePhysicalMutationPoints: number;
  readonly nonBudgetedGeneMutationProbability: number;
  readonly maxRgbMutationDelta: number;
  readonly maxColorSelectivityMutationDelta: number;
  readonly maxReproductiveInvestmentMutationDelta: number;
}

export interface BehaviorConfig {
  readonly flowerHandlingDuration: number;
  readonly colorAttractionWeight: number;
  readonly petalSizeAttractionWeight: number;
  readonly dailyTravelDistanceBase: number;
  readonly dailyTravelDistancePerSpeedLevel: number;
  /** Global multiplier applied to bee flight speed (default 3.0). */
  readonly flightSpeedMultiplier: number;
  readonly minWorldDetectionRadius: number;
  readonly maxWorldDetectionRadius: number;
}

export interface NectarConfig {
  readonly dailyNectarVisitsPerFlower: number;
  readonly beeReturnToHiveThreshold: number;
  /** Daily biological-day nectar collection target triggering a return to rest until sunrise. */
  readonly beeDailyCollectionRestTarget: number;
}

export interface ReproductionConfig {
  readonly minGeneticCompatibility: number;
  readonly maxGeneticCompatibility: number;
  readonly beeReproductionCost: number;
  readonly beeReproductionProbability: number;
}

export interface LifespanConfig {
  readonly flowerLifespanDays: number;
  readonly beeMaxLifespanDays: number;
  readonly beeMinDailyNectar: number;
}

export interface PlacementConfig {
  readonly maxSeedDispersalRadius: number;
  readonly flowerSpacingMargin: number;
  readonly maxPlacementAttempts: number;
  readonly initialPatchSpreadRadius: number;
}

/** Complete centralized simulation configuration. */
export interface SimulationConfig {
  readonly environment: EnvironmentConfig;
  readonly time: TimeConfig;
  readonly population: PopulationConfig;
  readonly genetics: GeneticsConfig;
  readonly mutation: MutationConfig;
  readonly behavior: BehaviorConfig;
  readonly nectar: NectarConfig;
  readonly reproduction: ReproductionConfig;
  readonly lifespan: LifespanConfig;
  readonly placement: PlacementConfig;
}

/** Values derived mathematically from SimulationConfig. */
export interface DerivedSimulationConfig {
  readonly initialFlowerPopulation: number;
  readonly initialBeePopulation: number;
  readonly maxTotalBees: number;
  readonly maxDailyBeeBirths: number;
  readonly referenceFlowerWidth: number;
  readonly stepsPerDay: number;
  readonly darknessStartTime: number;
  readonly midnightTime: number;
  readonly midnightStepOfDay: number;
  readonly flowerLifespanSeconds: number;
  readonly beeMaxLifespanSeconds: number;
  readonly minWorldFlightSpeed: number;
  readonly maxWorldFlightSpeed: number;
}

/** Result returned by validateSimulationConfig. */
export interface ConfigValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}
