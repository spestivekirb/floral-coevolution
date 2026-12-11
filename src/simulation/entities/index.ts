/**
 * Entity data factories, cloning helpers, and monotonic ID generation.
 *
 * Entities are lightweight runtime records whose genomes remain immutable
 * throughout their lifetimes (ARCHITECTURE.md §5.2, §6.2).
 */

import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  Bee,
  BeeBehaviorState,
  BeeGenome,
  DailyEventCounters,
  EntityId,
  EntityKind,
  Flower,
  FlowerGenome,
  Hive,
  RgbColor,
  SimulationConfig,
  Vec2,
  WorldState,
} from '../../shared/types.ts';

/** Monotonic entity identifier generator scoped to a single simulation run. */
export interface EntityIdGenerator {
  /** Allocates the next globally unique identifier for the given entity kind. */
  next(kind: EntityKind): EntityId;
  /** Returns the next numeric ID that will be allocated without consuming it. */
  peekNextNumericId(): number;
  /** Resets the counter back to its initial value for a fresh simulation run. */
  reset(): void;
}

/**
 * Formats a monotonic numeric ID with its entity kind prefix so identifiers
 * are globally unique across all entity kinds within a simulation run.
 */
export function formatEntityId(kind: EntityKind, numericId: number): EntityId {
  return `${kind}-${numericId}`;
}

/**
 * Creates a monotonic entity identifier generator.
 * Identifiers are never reused within a single simulation run and reset cleanly
 * when the simulation restarts.
 */
export function createEntityIdGenerator(initialNumericId = 1): EntityIdGenerator {
  if (!Number.isSafeInteger(initialNumericId) || initialNumericId < 1) {
    throw new Error(
      `Invalid initialNumericId: ${initialNumericId}. Must be a positive safe integer.`,
    );
  }

  let nextId = initialNumericId;

  return {
    next(kind: EntityKind): EntityId {
      const id = formatEntityId(kind, nextId);
      nextId += 1;
      return id;
    },
    peekNextNumericId(): number {
      return nextId;
    },
    reset(): void {
      nextId = initialNumericId;
    },
  };
}

/**
 * Allocates the next unique entity identifier directly from `WorldState`,
 * advancing `world.nextEntityNumericId`.
 */
export function allocateEntityId(world: WorldState, kind: EntityKind): EntityId {
  const id = formatEntityId(kind, world.nextEntityNumericId);
  world.nextEntityNumericId += 1;
  return id;
}

/** Creates a shallow value copy of a 2D horizontal coordinate. */
export function cloneVec2(position: Vec2): Vec2 {
  return { x: position.x, z: position.z };
}

/** Creates a value copy of an RGB colour record. */
export function cloneRgbColor(color: RgbColor): RgbColor {
  return { r: color.r, g: color.g, b: color.b };
}

/** Deep-copies a FlowerGenome so organisms never share mutable genome references. */
export function cloneFlowerGenome(genome: FlowerGenome): FlowerGenome {
  return {
    color: cloneRgbColor(genome.color),
    petalSize: genome.petalSize,
    corollaDepth: genome.corollaDepth,
    corollaWidth: genome.corollaWidth,
    nectarProduction: genome.nectarProduction,
    reproductiveInvestment: genome.reproductiveInvestment,
  };
}

/** Deep-copies a BeeGenome so organisms never share mutable genome references. */
export function cloneBeeGenome(genome: BeeGenome): BeeGenome {
  return {
    preferredColor: cloneRgbColor(genome.preferredColor),
    colorSelectivity: genome.colorSelectivity,
    proboscisLength: genome.proboscisLength,
    bodyWidth: genome.bodyWidth,
    flightSpeed: genome.flightSpeed,
    detectionRadius: genome.detectionRadius,
  };
}

/** Creates a zero-initialized set of per-day ecological event counters. */
export function createEmptyDailyEventCounters(): DailyEventCounters {
  return {
    flowerBirths: 0,
    flowerDeaths: 0,
    beeBirths: 0,
    beeDeaths: 0,
    beeStarvationDeaths: 0,
    totalNectarCollected: 0,
    successfulNectarExtractions: 0,
    failedNectarExtractions: 0,
    successfulPollinations: 0,
    flowerReproductionSpaceFailures: 0,
    beeReproductionLimitFailures: 0,
  };
}

/** Parameters for creating a stationary Hive entity. */
export interface CreateHiveParams {
  readonly id: EntityId;
  readonly position: Vec2;
  readonly founderGenome: BeeGenome;
  readonly radius?: number;
  readonly config?: SimulationConfig;
}

/** Creates a stationary beehive entity with zeroed initial daily counters. */
export function createHive(params: CreateHiveParams): Hive {
  const config = params.config ?? DEFAULT_SIMULATION_CONFIG;
  const radius = params.radius ?? config.environment.hiveRadius;

  return {
    id: params.id,
    position: cloneVec2(params.position),
    radius,
    founderGenome: cloneBeeGenome(params.founderGenome),
    dailyBirths: 0,
    dailyDeaths: 0,
    totalDepositedNectar: 0,
  };
}

/** Parameters for creating a living Flower entity. */
export interface CreateFlowerParams {
  readonly id: EntityId;
  readonly genome: FlowerGenome;
  readonly position: Vec2;
  readonly birthTime?: number;
  readonly config?: SimulationConfig;
}

/**
 * Creates a living flower entity starting at age zero with full daily nectar
 * availability (DESIGN.md §5.3, §7.1).
 */
export function createFlower(params: CreateFlowerParams): Flower {
  const config = params.config ?? DEFAULT_SIMULATION_CONFIG;
  const birthTime = params.birthTime ?? 0;

  return {
    id: params.id,
    genome: cloneFlowerGenome(params.genome),
    birthTime,
    position: cloneVec2(params.position),
    age: 0,
    remainingNectarVisits: config.nectar.dailyNectarVisitsPerFlower,
    offspringCount: 0,
  };
}

/** Parameters for creating a living Bee entity. */
export interface CreateBeeParams {
  readonly id: EntityId;
  readonly hiveId: EntityId;
  readonly genome: BeeGenome;
  readonly position: Vec2;
  readonly birthTime?: number;
  /**
   * Initial workers start with `false` (subject to day 1 survival check);
   * newborn bees spawned during simulation start with `true` (exempt on partial birth day).
   */
  readonly exemptFromDailySurvival?: boolean;
  readonly heading?: number;
  readonly state?: BeeBehaviorState;
  readonly visitedFlowerIdsToday?: Iterable<EntityId>;
}

/**
 * Creates a living bee entity starting at age zero with zero carried nectar,
 * zero reproduction credit, and searching behavioural state (or provided initial state).
 */
export function createBee(params: CreateBeeParams): Bee {
  const birthTime = params.birthTime ?? 0;
  const exemptFromDailySurvival =
    params.exemptFromDailySurvival ?? birthTime > 0;

  return {
    id: params.id,
    hiveId: params.hiveId,
    genome: cloneBeeGenome(params.genome),
    birthTime,
    exemptFromDailySurvival,
    age: 0,
    position: cloneVec2(params.position),
    heading: params.heading ?? 0,
    state: params.state ?? 'searching',
    targetFlowerId: null,
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 0,
    dailyNectarCollected: 0,
    lifetimeNectarCollected: 0,
    depositedNectarCredit: 0,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    visitedFlowerIdsToday: new Set(params.visitedFlowerIdsToday ?? []),
    offspringCount: 0,
  };
}
