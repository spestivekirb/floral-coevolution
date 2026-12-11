import type {
  Bee,
  BeeBirthQueueOutcome,
  BeeGenome,
  DerivedSimulationConfig,
  EntityId,
  Flower,
  FlowerBirthQueueOutcome,
  FlowerGenome,
  Hive,
  RgbColor,
  SimulationConfig,
  Vec2,
  WorldState,
} from '../../shared/types.ts';
import type { SeededRng } from '../core/rng.ts';

/** Result returned by the core spatial movement helper. */
export interface MoveTowardsResult {
  readonly position: Vec2;
  readonly heading: number;
  readonly arrived: boolean;
}

/** Reasons a bee may be removed from the world. */
export type BeeDeathReason = 'lifespan' | 'starvation';

/** Pure colour similarity function operating on two RGB colours. */
export type ColorSimilarityFn = (a: RgbColor, b: RgbColor) => number;

/**
 * Narrow genetics provider contract required by the behavior and ecology
 * subsystems. Structurally compatible with src/simulation/genetics exports.
 */
export interface EcologyGeneticsProvider {
  calculateColorSimilarity(a: RgbColor, b: RgbColor): number;
  calculateFlowerGeneticCompatibility(
    a: FlowerGenome,
    b: FlowerGenome,
    config?: SimulationConfig,
  ): number;
  createFlowerOffspringGenome(
    parentA: FlowerGenome,
    parentB: FlowerGenome,
    rng: SeededRng,
    config?: SimulationConfig,
  ): FlowerGenome;
  createBeeOffspringGenome(
    parentGenome: BeeGenome,
    rng: SeededRng,
    config?: SimulationConfig,
  ): BeeGenome;
}

/**
 * Narrow step context provided by the simulation core during each fixed step.
 * Structurally compatible with SimulationStepContext in src/simulation/core.
 */
export interface EcologyStepContext {
  readonly world: WorldState;
  readonly config: SimulationConfig;
  readonly derivedConfig: DerivedSimulationConfig;
  readonly rng: SeededRng;
  queryFlowersInRadius(center: Vec2, radius: number): readonly Flower[];
  findFlowerOffspringPosition(parentPos: Vec2, petalSize: number): Vec2 | null;
  moveTowards(current: Vec2, target: Vec2, maxDist: number): MoveTowardsResult;
  getLivingHivePopulation(hiveId: EntityId): number;
  getEffectiveHivePopulation(hiveId: EntityId): number;
  getEffectiveHiveDailyBirths(hiveId: EntityId): number;
  getEffectiveFlowerPopulation(): number;
  getEffectiveBeePopulation(): number;
  canAdmitFlowerBirth(): boolean;
  canAdmitBeeBirth(hiveId: EntityId): boolean;
  queueFlowerBirth(genome: FlowerGenome, position: Vec2): FlowerBirthQueueOutcome;
  queueBeeBirth(hiveId: EntityId, genome: BeeGenome): BeeBirthQueueOutcome;
  removeFlowerNow(flowerId: EntityId): void;
  removeBeeNow(beeId: EntityId, reason: BeeDeathReason): void;
}

/**
 * Delegate invoked by the simulation engine at stages 2, 3, and 4-6 of each
 * fixed simulation step (ARCHITECTURE.md §7.4).
 */
export interface EcologyStepDelegate {
  processExpiredLifespans(ctx: EcologyStepContext): void;
  processDailyBoundary(
    ctx: EcologyStepContext,
    captureDailySnapshot: () => void,
  ): void;
  processSunrise(ctx: EcologyStepContext): void;
  updateBeesAndInteractions(ctx: EcologyStepContext): void;
}

/** Pending flower visit completed during stage 4 to resolve in stage 5. */
export interface CompletedFlowerVisit {
  readonly bee: Bee;
  readonly flower: Flower;
}

/** Pending hive arrival/deposit completed during stage 4 to resolve in stage 6. */
export interface CompletedHiveDeposit {
  readonly bee: Bee;
  readonly hive: Hive;
  /** True when the bee arrived from a nocturnal return (`returning_to_hive_for_night`). */
  readonly isNightReturn: boolean;
}

/** Aggregated interaction triggers produced by stage 4 bee behaviour updates. */
export interface BeeMovementStepOutput {
  readonly completedVisits: readonly CompletedFlowerVisit[];
  readonly completedDeposits: readonly CompletedHiveDeposit[];
}
