/**
 * Narrow cross-subsystem contracts injected into the simulation engine core.
 *
 * These interfaces decouple `src/simulation/core/` from the concrete genetics,
 * behaviour/ecology, and analytics implementations so subsystems can evolve
 * and be tested independently (ARCHITECTURE.md §5.1, §12).
 */

import type {
  Bee,
  BeeBirthQueueOutcome,
  BeeGenome,
  DerivedSimulationConfig,
  EntityId,
  EntityKind,
  Flower,
  FlowerBirthQueueOutcome,
  FlowerGenome,
  Hive,
  SimulationConfig,
  SimulationSeed,
  SimulationSnapshot,
  StatisticsSnapshot,
  Vec2,
  WorldState,
} from '../../shared/types.ts';
import type {
  CreateBeeParams,
  CreateFlowerParams,
  CreateHiveParams,
} from '../entities/index.ts';
import type { SeededRng } from './rng.ts';

/** Result of advancing an organism towards a horizontal target coordinate. */
export interface MoveTowardsResult {
  position: Vec2;
  heading: number;
  arrived: boolean;
}

/** Cause of a bee removal for daily ecological event accounting. */
export type BeeDeathReason = 'lifespan' | 'starvation';

/**
 * Narrow genetics contract required by the simulation core during world
 * initialization (patches, hive founder genomes, initial worker genomes).
 */
export interface GeneticsProvider {
  generateFlowerGenome(rng: SeededRng, config?: SimulationConfig): FlowerGenome;
  generateFounderBeeGenome(rng: SeededRng, config?: SimulationConfig): BeeGenome;
  generateInitialWorkerGenome(
    founderGenome: BeeGenome,
    rng: SeededRng,
    config?: SimulationConfig,
  ): BeeGenome;
}

/**
 * Controlled execution context passed by the simulation core to the ecology
 * and behaviour delegate during each fixed simulation step.
 *
 * Lifecycle counter ownership:
 * - `queueFlowerBirth` and `queueBeeBirth` validate space/population limits
 *   against living + pending entities and queue births for Stage 7 application.
 *   Stage 7 increments `world.dailyEvents.flowerBirths`, `world.dailyEvents.beeBirths`,
 *   and `hive.dailyBirths` when entities are spawned.
 * - `removeFlowerNow` removes the flower (if living) and increments
 *   `world.dailyEvents.flowerDeaths`.
 * - `removeBeeNow` removes the bee (if living) and increments
 *   `world.dailyEvents.beeDeaths`, `hive.dailyDeaths`, and (when reason is
 *   `'starvation'`) `world.dailyEvents.beeStarvationDeaths`.
 */
export interface SimulationStepContext {
  readonly world: WorldState;
  readonly config: SimulationConfig;
  readonly derivedConfig: DerivedSimulationConfig;
  readonly rng: SeededRng;

  /** Returns living flowers whose centre is within `radius` (inclusive) of `center`. */
  queryFlowersInRadius(center: Vec2, radius: number): readonly Flower[];

  /**
   * Searches for a valid non-overlapping offspring position near `parentPos`
   * within `config.placement.maxSeedDispersalRadius`, respecting existing
   * flowers, pending flower births, hives, and field bounds.
   */
  findFlowerOffspringPosition(parentPos: Vec2, petalSize: number): Vec2 | null;

  /**
   * Moves `current` towards `target` by at most `maxDist` without overshooting,
   * clamped to `[0, fieldWidth] x [0, fieldLength]`.
   */
  moveTowards(current: Vec2, target: Vec2, maxDist: number): MoveTowardsResult;

  /** Returns the count of currently living bees assigned to `hiveId`. */
  getLivingHivePopulation(hiveId: EntityId): number;

  /** Returns living bees plus pending bee births queued for `hiveId` this step. */
  getEffectiveHivePopulation(hiveId: EntityId): number;

  /** Returns committed `hive.dailyBirths` plus pending bee births queued for `hiveId` this step. */
  getEffectiveHiveDailyBirths(hiveId: EntityId): number;

  /** Returns living flowers plus accepted pending flower births queued this step. */
  getEffectiveFlowerPopulation(): number;

  /** Returns living bees across all hives plus accepted pending bee births queued this step. */
  getEffectiveBeePopulation(): number;

  /** Returns true when global flower capacity permits admitting another flower birth this step. */
  canAdmitFlowerBirth(): boolean;

  /**
   * Returns true when global bee capacity, hive living limit, and hive daily
   * birth limit all permit admitting another bee birth for `hiveId` this step.
   */
  canAdmitBeeBirth(hiveId: EntityId): boolean;

  /**
   * Validates global flower population cap first, then spatial placement
   * (against existing flowers, pending flowers, hives, and field bounds),
   * and queues a flower birth for Stage 7 application.
   */
  queueFlowerBirth(genome: FlowerGenome, position: Vec2): FlowerBirthQueueOutcome;

  /**
   * Validates hive existence, hive living and daily birth limits, and global
   * bee population cap (including pending births), and queues a bee birth at
   * the hive's position for Stage 7 application.
   */
  queueBeeBirth(hiveId: EntityId, genome: BeeGenome): BeeBirthQueueOutcome;

  /** Immediately removes a living flower and updates death counters and spatial index. */
  removeFlowerNow(flowerId: EntityId): void;

  /** Immediately removes a living bee and updates death/starvation counters. */
  removeBeeNow(beeId: EntityId, reason: BeeDeathReason): void;
}

/**
 * Delegate encapsulating biological lifecycle, daily boundary, and bee
 * behaviour/interaction rules invoked by the core in deterministic stage order.
 */
export interface EcologyStepDelegate {
  /** Stage 2: Removes flowers and bees that have reached their maximum lifespan. */
  processExpiredLifespans(ctx: SimulationStepContext): void;

  /**
   * Stage 3 (Midnight): Evaluates daily survival, removes starving bees, invokes
   * `captureDailySnapshot()` before resetting daily counters, then performs
   * daily resets (nectar counters, pollen memory, flower availability, hive counters).
   */
  processDailyBoundary(
    ctx: SimulationStepContext,
    captureDailySnapshot: () => void,
  ): void;

  /**
   * Stage 3 (Sunrise): Wakes resting bees and resolves sunrise transitions at
   * the start of a new lighting cycle without performing a biological day reset.
   */
  processSunrise(ctx: SimulationStepContext): void;

  /** Stages 4–6: Updates bee FSM, movement, flower visits, and hive deposits. */
  updateBeesAndInteractions(ctx: SimulationStepContext): void;
}

/**
 * Read-only analytics provider used by the simulation core to compute
 * historical statistics snapshots at Day 0 and each completed day boundary.
 */
export interface AnalyticsProvider {
  computeStatisticsSnapshot(
    snapshot: SimulationSnapshot,
    dayNumber: number,
  ): StatisticsSnapshot;
}

/** Helpers passed to an optional controlled-world setup callback for integration scenarios. */
export interface WorldSetupHelpers {
  readonly config: SimulationConfig;
  readonly rng: SeededRng;
  nextId(kind: EntityKind): EntityId;
  createHive(params: CreateHiveParams): Hive;
  createFlower(params: CreateFlowerParams): Flower;
  createBee(params: CreateBeeParams): Bee;
  addHive(hive: Hive): void;
  addFlower(flower: Flower): void;
  addBee(bee: Bee): void;
}

/** Optional subsystem dependencies injected into `FloralSimulationEngine`. */
export interface SimulationEngineDependencies {
  readonly genetics?: GeneticsProvider;
  readonly ecology?: EcologyStepDelegate;
  readonly analytics?: AnalyticsProvider;
  /** Optional custom PRNG factory (e.g. controlled deterministic test RNG). */
  readonly createRng?: (seed: SimulationSeed) => SeededRng;
  /**
   * Optional controlled initial world builder invoked in place of default
   * hive/bee/flower-patch generation during `initialize` and `reset`.
   */
  readonly setupWorld?: (world: WorldState, helpers: WorldSetupHelpers) => void;
}
