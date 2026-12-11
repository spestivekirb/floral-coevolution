import type {
  DeepPartial,
  EntityId,
  EntityRecord,
  PopulationCaps,
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
  SimulationConfig,
  SimulationSeed,
  SimulationSnapshot,
  StatisticsSnapshot,
} from '../../shared/types.ts';

/** Options accepted when initializing or resetting the simulation engine. */
export interface SimulationEngineOptions {
  readonly seed?: SimulationSeed;
  readonly config?: DeepPartial<SimulationConfig>;
}

/**
 * Public contract for the Floral Coevolution simulation engine.
 *
 * The engine owns the single authoritative WorldState and advances using a
 * fixed simulation timestep. Rendering, UI, and application coordination
 * interact exclusively through this interface and read-only snapshots.
 */
export interface SimulationEngine {
  /** Initializes the simulation world with optional seed and configuration overrides. */
  initialize(options?: SimulationEngineOptions): void;

  /** Advances the simulation by exactly one fixed timestep. */
  step(): void;

  /** Advances the simulation by a non-negative integer number of fixed timesteps. */
  stepMany(steps: number): void;

  /**
   * Resets the simulation to a fresh initial world, clearing history and
   * resetting clocks, entity identifiers, and seeded randomness.
   * Reuses the current seed when `options.seed` is omitted.
   */
  reset(options?: SimulationEngineOptions): void;

  /** Returns a read-only view of the current authoritative simulation state. */
  getSnapshot(): SimulationSnapshot;

  /** Returns the active, validated simulation configuration. */
  getConfig(): SimulationConfig;

  /** Returns the active global flower and bee population caps. */
  getPopulationCaps(): PopulationCaps;

  /**
   * Atomically validates and updates global flower and/or bee population caps
   * at step boundaries (works while running or paused). Rejects invalid values
   * without mutating active limits, preserves all living organisms, and persists
   * across `reset()` calls that omit `options.config`.
   */
  setPopulationCaps(caps: Partial<PopulationCaps>): boolean;

  /** Retrieves a living bee, living flower, or hive by identifier, or null if absent. */
  getEntityById(id: EntityId): EntityRecord | null;

  /** Retrieves a living bee by identifier, or null if absent. */
  getBeeById(id: EntityId): ReadonlyBee | null;

  /** Retrieves a living flower by identifier, or null if absent. */
  getFlowerById(id: EntityId): ReadonlyFlower | null;

  /** Retrieves a hive by identifier, or null if absent. */
  getHiveById(id: EntityId): ReadonlyHive | null;

  /** Returns all recorded historical statistics snapshots in chronological order. */
  getStatisticsHistory(): readonly StatisticsSnapshot[];

  /** Returns the most recently recorded statistics snapshot, or null if none exist. */
  getLatestStatistics(): StatisticsSnapshot | null;
}
