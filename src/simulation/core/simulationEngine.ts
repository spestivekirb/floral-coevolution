/**
 * Authoritative fixed-timestep simulation engine for Floral Coevolution.
 *
 * Owns the single mutable `WorldState`, orchestrates the deterministic 8-stage
 * update cycle (ARCHITECTURE.md §7.4), enforces spatial and population limits
 * across pending births, and exposes deeply read-only snapshots (FND-11).
 */

import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
  deriveSimulationConfig,
  isValidPopulationCap,
} from '../../shared/config.ts';
import {
  clamp,
  computeSimulationClock,
  distance2D,
  getFlowerRadius,
} from '../../shared/math.ts';
import type {
  Bee,
  BeeBirthQueueOutcome,
  BeeGenome,
  DailyEventCounters,
  DeepReadonly,
  DerivedSimulationConfig,
  EntityId,
  EntityRecord,
  Flower,
  FlowerBirthQueueOutcome,
  FlowerGenome,
  Hive,
  PollenMemory,
  PopulationCaps,
  ReadonlyBee,
  ReadonlyDailyEventCounters,
  ReadonlyFlower,
  ReadonlyHive,
  ReadonlySimulationClock,
  SimulationClock,
  SimulationConfig,
  SimulationSeed,
  SimulationSnapshot,
  StatisticsSnapshot,
  Vec2,
  WorldState,
} from '../../shared/types.ts';
import {
  allocateEntityId,
  cloneBeeGenome,
  cloneFlowerGenome,
  cloneVec2,
  createBee,
  createEmptyDailyEventCounters,
  createFlower,
  createHive,
} from '../entities/index.ts';
import type {
  AnalyticsProvider,
  BeeDeathReason,
  EcologyStepDelegate,
  GeneticsProvider,
  MoveTowardsResult,
  SimulationEngineDependencies,
  SimulationStepContext,
  WorldSetupHelpers,
} from './contracts.ts';
import type { SimulationEngine, SimulationEngineOptions } from './engine.ts';
import { createSeededRng, type SeededRng } from './rng.ts';
import {
  findFlowerOffspringPosition,
  FlowerSpatialIndex,
  isFlowerPositionValid,
  moveTowards,
} from './spatial.ts';

/** Default deterministic seed used when no seed is explicitly supplied. */
export const DEFAULT_SIMULATION_SEED: SimulationSeed = 1;

const MAX_PATCH_ANCHOR_ATTEMPTS = 200;

interface PendingFlowerBirth {
  readonly genome: FlowerGenome;
  readonly position: Vec2;
}

interface PendingBeeBirth {
  readonly hiveId: EntityId;
  readonly genome: BeeGenome;
}

function deepFreezeValue<T>(value: T): DeepReadonly<T> {
  if (value !== null && typeof value === 'object') {
    if (!Object.isFrozen(value)) {
      Object.freeze(value);
      for (const key of Object.keys(value)) {
        deepFreezeValue((value as Record<string, unknown>)[key]);
      }
    }
  }
  return value as DeepReadonly<T>;
}

/**
 * Wraps a cloned Map so it remains `instanceof Map` for standard consumers
 * while preventing all external mutations (`set`, `delete`, `clear`).
 */
function createFrozenReadonlyMap<K, V>(
  entries: Iterable<readonly [K, V]>,
): ReadonlyMap<K, V> {
  const map = new Map<K, V>(entries);
  const rejectMutation = (): never => {
    throw new TypeError('Cannot mutate a read-only simulation snapshot map.');
  };

  Object.defineProperties(map, {
    set: {
      value: rejectMutation,
      writable: false,
      configurable: false,
    },
    delete: {
      value: rejectMutation,
      writable: false,
      configurable: false,
    },
    clear: {
      value: rejectMutation,
      writable: false,
      configurable: false,
    },
  });

  return Object.freeze(map);
}

function freezePollenMemory(memory: PollenMemory | null): DeepReadonly<PollenMemory> | null {
  if (memory === null) {
    return null;
  }
  return deepFreezeValue({
    flowerId: memory.flowerId,
    flowerGenome: cloneFlowerGenome(memory.flowerGenome),
    hasPollen: memory.hasPollen,
  });
}

function freezeBee(bee: Bee): ReadonlyBee {
  return deepFreezeValue({
    id: bee.id,
    hiveId: bee.hiveId,
    genome: cloneBeeGenome(bee.genome),
    birthTime: bee.birthTime,
    exemptFromDailySurvival: bee.exemptFromDailySurvival,
    age: bee.age,
    position: cloneVec2(bee.position),
    heading: bee.heading,
    state: bee.state,
    targetFlowerId: bee.targetFlowerId,
    exploreTarget: bee.exploreTarget ? cloneVec2(bee.exploreTarget) : null,
    handlingRemaining: bee.handlingRemaining,
    carriedNectar: bee.carriedNectar,
    dailyNectarCollected: bee.dailyNectarCollected,
    lifetimeNectarCollected: bee.lifetimeNectarCollected,
    depositedNectarCredit: bee.depositedNectarCredit,
    pollenMemory: freezePollenMemory(bee.pollenMemory),
    lastVisitedFlowerId: bee.lastVisitedFlowerId,
    visitedFlowerIdsToday: Object.freeze(Array.from(bee.visitedFlowerIdsToday)),
    offspringCount: bee.offspringCount,
  });
}

function freezeFlower(flower: Flower): ReadonlyFlower {
  return deepFreezeValue({
    id: flower.id,
    genome: cloneFlowerGenome(flower.genome),
    birthTime: flower.birthTime,
    position: cloneVec2(flower.position),
    age: flower.age,
    remainingNectarVisits: flower.remainingNectarVisits,
    offspringCount: flower.offspringCount,
  });
}

function freezeHive(hive: Hive): ReadonlyHive {
  return deepFreezeValue({
    id: hive.id,
    position: cloneVec2(hive.position),
    radius: hive.radius,
    founderGenome: cloneBeeGenome(hive.founderGenome),
    dailyBirths: hive.dailyBirths,
    dailyDeaths: hive.dailyDeaths,
    totalDepositedNectar: hive.totalDepositedNectar,
  });
}

function freezeClock(clock: SimulationClock): ReadonlySimulationClock {
  return Object.freeze({
    stepCount: clock.stepCount,
    stepOfDay: clock.stepOfDay,
    elapsedTime: clock.elapsedTime,
    day: clock.day,
    biologicalDay: clock.biologicalDay,
    timeOfDay: clock.timeOfDay,
    timeSinceMidnight: clock.timeSinceMidnight,
    phase: clock.phase,
    isDark: clock.isDark,
    isPostMidnightNight: clock.isPostMidnightNight,
  });
}

function freezeDailyEvents(
  events: DailyEventCounters,
): ReadonlyDailyEventCounters {
  return Object.freeze({ ...events });
}

function cloneAndFreezeConfig(
  config: SimulationConfig,
): DeepReadonly<SimulationConfig> {
  return deepFreezeValue({
    environment: { ...config.environment },
    time: {
      ...config.time,
      supportedSpeeds: [...config.time.supportedSpeeds],
    },
    population: { ...config.population },
    genetics: {
      rgbMin: config.genetics.rgbMin,
      rgbMax: config.genetics.rgbMax,
      flower: { ...config.genetics.flower },
      bee: { ...config.genetics.bee },
    },
    mutation: { ...config.mutation },
    behavior: { ...config.behavior },
    nectar: { ...config.nectar },
    reproduction: { ...config.reproduction },
    lifespan: { ...config.lifespan },
    placement: { ...config.placement },
  });
}

/**
 * Minimal fallback genetics provider used only when no concrete genetics
 * subsystem is injected. Always produces valid genomes honoring configured
 * trait bounds and exact physical budgets without duplicating evolutionary
 * mutation/crossover algorithms.
 */
function createFallbackGeneticsProvider(): GeneticsProvider {
  const buildBalancedFlowerPhysicals = (
    config: SimulationConfig,
  ): Pick<
    FlowerGenome,
    'petalSize' | 'corollaDepth' | 'corollaWidth' | 'nectarProduction'
  > => {
    const fg = config.genetics.flower;
    let petalSize = fg.petalSizeMin;
    let corollaDepth = fg.corollaDepthMin;
    let corollaWidth = fg.corollaWidthMin;
    let nectarProduction = fg.nectarProductionMin;

    let remaining =
      fg.physicalBudget -
      (petalSize * fg.petalSizeCost +
        corollaDepth * fg.corollaDepthCost +
        corollaWidth * fg.corollaWidthCost +
        nectarProduction * fg.nectarProductionCost);

    // Increase nectarProduction towards midpoint if affordable and leaves valid room.
    while (
      nectarProduction < fg.nectarProductionMax &&
      remaining >= fg.nectarProductionCost * 2
    ) {
      nectarProduction += 1;
      remaining -= fg.nectarProductionCost;
    }

    // Distribute remaining budget evenly across unit-cost traits.
    let progress = true;
    while (remaining > 0 && progress) {
      progress = false;
      if (petalSize < fg.petalSizeMax && remaining >= fg.petalSizeCost) {
        petalSize += 1;
        remaining -= fg.petalSizeCost;
        progress = true;
      }
      if (corollaDepth < fg.corollaDepthMax && remaining >= fg.corollaDepthCost) {
        corollaDepth += 1;
        remaining -= fg.corollaDepthCost;
        progress = true;
      }
      if (corollaWidth < fg.corollaWidthMax && remaining >= fg.corollaWidthCost) {
        corollaWidth += 1;
        remaining -= fg.corollaWidthCost;
        progress = true;
      }
      if (
        !progress &&
        nectarProduction < fg.nectarProductionMax &&
        remaining >= fg.nectarProductionCost
      ) {
        nectarProduction += 1;
        remaining -= fg.nectarProductionCost;
        progress = true;
      }
    }

    return { petalSize, corollaDepth, corollaWidth, nectarProduction };
  };

  const buildBalancedBeePhysicals = (
    config: SimulationConfig,
  ): Pick<
    BeeGenome,
    'proboscisLength' | 'bodyWidth' | 'flightSpeed' | 'detectionRadius'
  > => {
    const bg = config.genetics.bee;
    let proboscisLength = bg.proboscisLengthMin;
    let bodyWidth = bg.bodyWidthMin;
    let flightSpeed = bg.flightSpeedMin;
    let detectionRadius = bg.detectionRadiusMin;

    let remaining =
      bg.physicalBudget -
      (proboscisLength * bg.proboscisLengthCost +
        bodyWidth * bg.bodyWidthCost +
        flightSpeed * bg.flightSpeedCost +
        detectionRadius * bg.detectionRadiusCost);

    let progress = true;
    while (remaining > 0 && progress) {
      progress = false;
      if (
        proboscisLength < bg.proboscisLengthMax &&
        remaining >= bg.proboscisLengthCost
      ) {
        proboscisLength += 1;
        remaining -= bg.proboscisLengthCost;
        progress = true;
      }
      if (bodyWidth < bg.bodyWidthMax && remaining >= bg.bodyWidthCost) {
        bodyWidth += 1;
        remaining -= bg.bodyWidthCost;
        progress = true;
      }
      if (flightSpeed < bg.flightSpeedMax && remaining >= bg.flightSpeedCost) {
        flightSpeed += 1;
        remaining -= bg.flightSpeedCost;
        progress = true;
      }
      if (
        detectionRadius < bg.detectionRadiusMax &&
        remaining >= bg.detectionRadiusCost
      ) {
        detectionRadius += 1;
        remaining -= bg.detectionRadiusCost;
        progress = true;
      }
    }

    return { proboscisLength, bodyWidth, flightSpeed, detectionRadius };
  };

  return {
    generateFlowerGenome(
      rng: SeededRng,
      config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): FlowerGenome {
      const physicals = buildBalancedFlowerPhysicals(config);
      return {
        color: {
          r: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
          g: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
          b: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
        },
        ...physicals,
        reproductiveInvestment: rng.nextFloat(
          config.genetics.flower.reproductiveInvestmentMin,
          config.genetics.flower.reproductiveInvestmentMax,
        ),
      };
    },
    generateFounderBeeGenome(
      rng: SeededRng,
      config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): BeeGenome {
      const physicals = buildBalancedBeePhysicals(config);
      return {
        preferredColor: {
          r: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
          g: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
          b: rng.nextInt(config.genetics.rgbMin, config.genetics.rgbMax),
        },
        colorSelectivity: rng.nextFloat(
          config.genetics.bee.initialColorSelectivityMin,
          config.genetics.bee.initialColorSelectivityMax,
        ),
        ...physicals,
      };
    },
    generateInitialWorkerGenome(
      founderGenome: BeeGenome,
      _rng: SeededRng,
      _config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): BeeGenome {
      return cloneBeeGenome(founderGenome);
    },
  };
}

/**
 * Minimal fallback ecology delegate used only when no concrete ecology
 * subsystem is injected. Still preserves daily snapshot capture and counter
 * resets so core clock/lifecycle execution remains testable standalone.
 */
function createFallbackEcologyDelegate(): EcologyStepDelegate {
  return {
    processExpiredLifespans(): void {
      // No-op when ecology delegate is not injected.
    },
    processDailyBoundary(
      ctx: SimulationStepContext,
      captureDailySnapshot: () => void,
    ): void {
      captureDailySnapshot();
      for (const hive of ctx.world.hives.values()) {
        hive.dailyBirths = 0;
        hive.dailyDeaths = 0;
      }
      ctx.world.dailyEvents = createEmptyDailyEventCounters();
    },
    processSunrise(): void {
      // No-op when ecology delegate is not injected.
    },
    updateBeesAndInteractions(): void {
      // No-op when ecology delegate is not injected.
    },
  };
}

/**
 * Authoritative simulation engine implementing `SimulationEngine`.
 */
export class FloralSimulationEngine implements SimulationEngine {
  private readonly genetics: GeneticsProvider;
  private readonly ecology: EcologyStepDelegate;
  private readonly analytics: AnalyticsProvider | undefined;
  private readonly createRngFn: (seed: SimulationSeed) => SeededRng;
  private readonly setupWorldFn:
    | ((world: WorldState, helpers: WorldSetupHelpers) => void)
    | undefined;

  private currentSeed: SimulationSeed = DEFAULT_SIMULATION_SEED;
  private config: SimulationConfig = DEFAULT_SIMULATION_CONFIG;
  private frozenConfig: DeepReadonly<SimulationConfig> = cloneAndFreezeConfig(
    DEFAULT_SIMULATION_CONFIG,
  );
  private derivedConfig: DerivedSimulationConfig = deriveSimulationConfig(
    DEFAULT_SIMULATION_CONFIG,
  );

  private rng: SeededRng = createSeededRng(DEFAULT_SIMULATION_SEED);
  private world!: WorldState;
  private flowerSpatialIndex!: FlowerSpatialIndex;

  private readonly pendingFlowerBirths: PendingFlowerBirth[] = [];
  private readonly pendingBeeBirths: PendingBeeBirth[] = [];
  private readonly pendingBeeBirthCountsByHive: Map<EntityId, number> = new Map();

  private readonly statisticsHistory: StatisticsSnapshot[] = [];
  private cachedSnapshot: SimulationSnapshot | null = null;
  private stepContext!: SimulationStepContext;
  private isStepping = false;
  private queuedPopulationCaps: Partial<PopulationCaps> | null = null;

  constructor(
    deps: SimulationEngineDependencies = {},
    initialOptions?: SimulationEngineOptions,
  ) {
    this.genetics = deps.genetics ?? createFallbackGeneticsProvider();
    this.ecology = deps.ecology ?? createFallbackEcologyDelegate();
    this.analytics = deps.analytics;
    this.createRngFn = deps.createRng ?? createSeededRng;
    this.setupWorldFn = deps.setupWorld;

    this.initialize(initialOptions);
  }

  initialize(options?: SimulationEngineOptions): void {
    const seed = options?.seed ?? DEFAULT_SIMULATION_SEED;
    const config = createSimulationConfig(options?.config);
    this.buildWorld(seed, config);
  }

  reset(options?: SimulationEngineOptions): void {
    const seed = options?.seed ?? this.currentSeed;
    const config =
      options?.config !== undefined
        ? createSimulationConfig(options.config)
        : this.config;
    this.buildWorld(seed, config);
  }

  step(): void {
    this.isStepping = true;
    try {
      // Stage 1: Advance simulation clock and living organism ages.
      const nextStepCount = this.world.clock.stepCount + 1;
      this.world.clock = computeSimulationClock(nextStepCount, this.config);
      const elapsedTime = this.world.clock.elapsedTime;

      for (const flower of this.world.flowers.values()) {
        flower.age = elapsedTime - flower.birthTime;
      }
      for (const bee of this.world.bees.values()) {
        bee.age = elapsedTime - bee.birthTime;
      }

      this.clearPendingQueues();

      // Stage 2: Process expired lifespans (independent of daily boundaries).
      this.ecology.processExpiredLifespans(this.stepContext);

      // Stage 3: Process biological midnight boundary or lighting sunrise boundary.
      const { stepCount, stepOfDay } = this.world.clock;
      const midnightStepOfDay = this.derivedConfig.midnightStepOfDay;

      if (stepCount > 0 && stepOfDay === midnightStepOfDay) {
        const completedBiologicalDay = this.world.clock.biologicalDay - 1;
        this.ecology.processDailyBoundary(this.stepContext, () => {
          this.recordStatisticsSnapshot(completedBiologicalDay);
        });
      }

      if (stepCount > 0 && stepOfDay === 0 && midnightStepOfDay !== 0) {
        this.ecology.processSunrise(this.stepContext);
      }

      // Stages 4–6: Update bee FSM, movement, flower visits, and hive deposits.
      this.ecology.updateBeesAndInteractions(this.stepContext);

      // Stage 7: Apply pending flower and bee births (participate starting next step).
      this.applyPendingBirths();
    } finally {
      this.isStepping = false;
      if (this.queuedPopulationCaps !== null) {
        const queued = this.queuedPopulationCaps;
        this.queuedPopulationCaps = null;
        this.applyPopulationCaps(
          queued.maxFlowers ?? this.config.population.maxFlowers,
          queued.maxBees ?? this.config.population.maxBees,
        );
      }
      // Stage 8: Refresh externally visible read-only snapshot state.
      this.cachedSnapshot = null;
    }
  }

  stepMany(steps: number): void {
    if (!Number.isSafeInteger(steps) || steps < 0) {
      throw new Error(
        `Invalid step count: ${steps}. Must be a non-negative safe integer.`,
      );
    }
    for (let i = 0; i < steps; i += 1) {
      this.step();
    }
  }

  getSnapshot(): SimulationSnapshot {
    if (this.cachedSnapshot !== null) {
      return this.cachedSnapshot;
    }

    const hiveEntries: Array<[EntityId, ReadonlyHive]> = [];
    for (const [id, hive] of this.world.hives.entries()) {
      hiveEntries.push([id, freezeHive(hive)]);
    }

    const flowerEntries: Array<[EntityId, ReadonlyFlower]> = [];
    for (const [id, flower] of this.world.flowers.entries()) {
      flowerEntries.push([id, freezeFlower(flower)]);
    }

    const beeEntries: Array<[EntityId, ReadonlyBee]> = [];
    for (const [id, bee] of this.world.bees.entries()) {
      beeEntries.push([id, freezeBee(bee)]);
    }

    const snapshot: SimulationSnapshot = Object.freeze({
      seed: this.world.seed,
      config: this.frozenConfig,
      clock: freezeClock(this.world.clock),
      hives: createFrozenReadonlyMap(hiveEntries),
      flowers: createFrozenReadonlyMap(flowerEntries),
      bees: createFrozenReadonlyMap(beeEntries),
      dailyEvents: freezeDailyEvents(this.world.dailyEvents),
    });

    this.cachedSnapshot = snapshot;
    return snapshot;
  }

  getConfig(): SimulationConfig {
    return this.frozenConfig as SimulationConfig;
  }

  getPopulationCaps(): PopulationCaps {
    return Object.freeze({
      maxFlowers: this.config.population.maxFlowers,
      maxBees: this.config.population.maxBees,
    });
  }

  setPopulationCaps(caps: Partial<PopulationCaps>): boolean {
    if (caps === null || typeof caps !== 'object') {
      return false;
    }

    const hasMaxFlowers = caps.maxFlowers !== undefined;
    const hasMaxBees = caps.maxBees !== undefined;
    if (!hasMaxFlowers && !hasMaxBees) {
      return false;
    }

    if (hasMaxFlowers && !isValidPopulationCap(caps.maxFlowers)) {
      return false;
    }
    if (hasMaxBees && !isValidPopulationCap(caps.maxBees)) {
      return false;
    }

    if (this.isStepping) {
      this.queuedPopulationCaps = {
        ...this.queuedPopulationCaps,
        ...(hasMaxFlowers ? { maxFlowers: caps.maxFlowers } : {}),
        ...(hasMaxBees ? { maxBees: caps.maxBees } : {}),
      };
      return true;
    }

    this.applyPopulationCaps(
      caps.maxFlowers ?? this.config.population.maxFlowers,
      caps.maxBees ?? this.config.population.maxBees,
    );
    return true;
  }

  getEntityById(id: EntityId): EntityRecord | null {
    const bee = this.getBeeById(id);
    if (bee !== null) {
      return Object.freeze({ kind: 'bee', entity: bee });
    }
    const flower = this.getFlowerById(id);
    if (flower !== null) {
      return Object.freeze({ kind: 'flower', entity: flower });
    }
    const hive = this.getHiveById(id);
    if (hive !== null) {
      return Object.freeze({ kind: 'hive', entity: hive });
    }
    return null;
  }

  getBeeById(id: EntityId): ReadonlyBee | null {
    if (this.cachedSnapshot !== null) {
      return this.cachedSnapshot.bees.get(id) ?? null;
    }
    const bee = this.world.bees.get(id);
    return bee ? freezeBee(bee) : null;
  }

  getFlowerById(id: EntityId): ReadonlyFlower | null {
    if (this.cachedSnapshot !== null) {
      return this.cachedSnapshot.flowers.get(id) ?? null;
    }
    const flower = this.world.flowers.get(id);
    return flower ? freezeFlower(flower) : null;
  }

  getHiveById(id: EntityId): ReadonlyHive | null {
    if (this.cachedSnapshot !== null) {
      return this.cachedSnapshot.hives.get(id) ?? null;
    }
    const hive = this.world.hives.get(id);
    return hive ? freezeHive(hive) : null;
  }

  getStatisticsHistory(): readonly StatisticsSnapshot[] {
    return Object.freeze([...this.statisticsHistory]);
  }

  getLatestStatistics(): StatisticsSnapshot | null {
    const count = this.statisticsHistory.length;
    return count > 0 ? (this.statisticsHistory[count - 1] ?? null) : null;
  }

  private buildWorld(seed: SimulationSeed, config: SimulationConfig): void {
    this.currentSeed = seed;
    this.config = config;
    this.frozenConfig = cloneAndFreezeConfig(config);
    this.derivedConfig = deriveSimulationConfig(config);
    this.rng = this.createRngFn(seed);

    this.world = {
      seed,
      config,
      clock: computeSimulationClock(0, config),
      hives: new Map(),
      flowers: new Map(),
      bees: new Map(),
      nextEntityNumericId: 1,
      dailyEvents: createEmptyDailyEventCounters(),
    };

    this.flowerSpatialIndex = new FlowerSpatialIndex(
      config.environment.fieldWidth,
      config.environment.fieldLength,
    );

    this.clearPendingQueues();
    this.queuedPopulationCaps = null;
    this.statisticsHistory.length = 0;
    this.cachedSnapshot = null;
    this.stepContext = this.createStepContext();

    if (this.setupWorldFn) {
      const advanceNumericIdPast = (id: EntityId): void => {
        const match = /-(\d+)$/.exec(id);
        const digits = match?.[1];
        if (digits !== undefined) {
          const parsed = Number.parseInt(digits, 10);
          if (
            Number.isSafeInteger(parsed) &&
            parsed >= this.world.nextEntityNumericId
          ) {
            this.world.nextEntityNumericId = parsed + 1;
          }
        }
      };

      const helpers: WorldSetupHelpers = {
        config: this.config,
        rng: this.rng,
        nextId: (kind) => allocateEntityId(this.world, kind),
        createHive,
        createFlower,
        createBee,
        addHive: (hive) => {
          this.world.hives.set(hive.id, hive);
          advanceNumericIdPast(hive.id);
        },
        addFlower: (flower) => {
          this.world.flowers.set(flower.id, flower);
          this.flowerSpatialIndex.add(flower);
          advanceNumericIdPast(flower.id);
        },
        addBee: (bee) => {
          this.world.bees.set(bee.id, bee);
          advanceNumericIdPast(bee.id);
        },
      };
      this.setupWorldFn(this.world, helpers);

      // Resync spatial index and monotonic ID floor in case setupWorld populated maps directly.
      this.flowerSpatialIndex.clear();
      for (const hive of this.world.hives.values()) {
        advanceNumericIdPast(hive.id);
      }
      for (const flower of this.world.flowers.values()) {
        this.flowerSpatialIndex.add(flower);
        advanceNumericIdPast(flower.id);
      }
      for (const bee of this.world.bees.values()) {
        advanceNumericIdPast(bee.id);
      }
    } else {
      this.initializeHivesAndBees();
      this.initializeFlowerPatches();
    }

    // Capture initial Day 0 statistics snapshot when analytics is supplied.
    this.recordStatisticsSnapshot(0);
  }

  private applyPopulationCaps(maxFlowers: number, maxBees: number): void {
    if (
      this.config.population.maxFlowers === maxFlowers &&
      this.config.population.maxBees === maxBees
    ) {
      return;
    }

    const nextConfig: SimulationConfig = {
      ...this.config,
      population: {
        ...this.config.population,
        maxFlowers,
        maxBees,
      },
    };

    this.config = nextConfig;
    this.frozenConfig = cloneAndFreezeConfig(nextConfig);
    this.derivedConfig = deriveSimulationConfig(nextConfig);
    this.world = {
      ...this.world,
      config: nextConfig,
    };
    this.stepContext = this.createStepContext();
    this.cachedSnapshot = null;
  }

  private clearPendingQueues(): void {
    this.pendingFlowerBirths.length = 0;
    this.pendingBeeBirths.length = 0;
    this.pendingBeeBirthCountsByHive.clear();
  }

  private createStepContext(): SimulationStepContext {
    const maxFlowerRadius = getFlowerRadius(
      this.config.genetics.flower.petalSizeMax,
      this.config,
    );

    return {
      world: this.world,
      config: this.config,
      derivedConfig: this.derivedConfig,
      rng: this.rng,

      queryFlowersInRadius: (center: Vec2, radius: number): readonly Flower[] => {
        return this.flowerSpatialIndex.queryRadius(center, radius);
      },

      findFlowerOffspringPosition: (
        parentPos: Vec2,
        petalSize: number,
      ): Vec2 | null => {
        const searchRadius =
          this.config.placement.maxSeedDispersalRadius +
          getFlowerRadius(petalSize, this.config) +
          maxFlowerRadius +
          this.config.placement.flowerSpacingMargin;
        const nearbyFlowers = this.flowerSpatialIndex.queryRadius(
          parentPos,
          searchRadius,
        );
        return findFlowerOffspringPosition(
          parentPos,
          petalSize,
          nearbyFlowers,
          this.pendingFlowerBirths,
          this.world.hives.values(),
          this.rng,
          this.config,
        );
      },

      moveTowards: (
        current: Vec2,
        target: Vec2,
        maxDist: number,
      ): MoveTowardsResult => {
        return moveTowards(
          current,
          target,
          maxDist,
          this.config.environment.fieldWidth,
          this.config.environment.fieldLength,
        );
      },

      getLivingHivePopulation: (hiveId: EntityId): number => {
        return this.getLivingHivePopulation(hiveId);
      },

      getEffectiveHivePopulation: (hiveId: EntityId): number => {
        return (
          this.getLivingHivePopulation(hiveId) +
          (this.pendingBeeBirthCountsByHive.get(hiveId) ?? 0)
        );
      },

      getEffectiveHiveDailyBirths: (hiveId: EntityId): number => {
        const hive = this.world.hives.get(hiveId);
        const committed = hive ? hive.dailyBirths : 0;
        return committed + (this.pendingBeeBirthCountsByHive.get(hiveId) ?? 0);
      },

      getEffectiveFlowerPopulation: (): number => {
        return this.world.flowers.size + this.pendingFlowerBirths.length;
      },

      getEffectiveBeePopulation: (): number => {
        return this.world.bees.size + this.pendingBeeBirths.length;
      },

      canAdmitFlowerBirth: (): boolean => {
        return (
          this.world.flowers.size + this.pendingFlowerBirths.length <
          this.config.population.maxFlowers
        );
      },

      canAdmitBeeBirth: (hiveId: EntityId): boolean => {
        const hive = this.world.hives.get(hiveId);
        if (!hive) {
          return false;
        }
        const pendingForHive = this.pendingBeeBirthCountsByHive.get(hiveId) ?? 0;
        return (
          this.getLivingHivePopulation(hiveId) + pendingForHive <
            this.config.population.maxBeesPerHive &&
          hive.dailyBirths + pendingForHive <
            this.config.population.maxDailyBirthsPerHive &&
          this.world.bees.size + this.pendingBeeBirths.length <
            this.config.population.maxBees
        );
      },

      queueFlowerBirth: (
        genome: FlowerGenome,
        position: Vec2,
      ): FlowerBirthQueueOutcome => {
        if (
          this.world.flowers.size + this.pendingFlowerBirths.length >=
          this.config.population.maxFlowers
        ) {
          return 'population_cap';
        }
        const checkRadius =
          getFlowerRadius(genome.petalSize, this.config) +
          maxFlowerRadius +
          this.config.placement.flowerSpacingMargin;
        const nearbyFlowers = this.flowerSpatialIndex.queryRadius(
          position,
          checkRadius,
        );
        if (
          !isFlowerPositionValid(
            position,
            genome.petalSize,
            nearbyFlowers,
            this.pendingFlowerBirths,
            this.world.hives.values(),
            this.config,
          )
        ) {
          return 'invalid_position';
        }
        this.pendingFlowerBirths.push({
          genome: cloneFlowerGenome(genome),
          position: cloneVec2(position),
        });
        return 'queued';
      },

      queueBeeBirth: (
        hiveId: EntityId,
        genome: BeeGenome,
      ): BeeBirthQueueOutcome => {
        const hive = this.world.hives.get(hiveId);
        if (!hive) {
          return 'missing_hive';
        }
        const pendingForHive = this.pendingBeeBirthCountsByHive.get(hiveId) ?? 0;
        const effectivePop =
          this.getLivingHivePopulation(hiveId) + pendingForHive;
        const effectiveDailyBirths = hive.dailyBirths + pendingForHive;

        if (effectivePop >= this.config.population.maxBeesPerHive) {
          return 'hive_population_limit';
        }
        if (effectiveDailyBirths >= this.config.population.maxDailyBirthsPerHive) {
          return 'hive_daily_birth_limit';
        }
        if (
          this.world.bees.size + this.pendingBeeBirths.length >=
          this.config.population.maxBees
        ) {
          return 'global_population_cap';
        }

        this.pendingBeeBirths.push({
          hiveId,
          genome: cloneBeeGenome(genome),
        });
        this.pendingBeeBirthCountsByHive.set(hiveId, pendingForHive + 1);
        return 'queued';
      },

      removeFlowerNow: (flowerId: EntityId): void => {
        if (!this.world.flowers.has(flowerId)) {
          return;
        }
        this.world.flowers.delete(flowerId);
        this.flowerSpatialIndex.remove(flowerId);
        this.world.dailyEvents.flowerDeaths += 1;
      },

      removeBeeNow: (beeId: EntityId, reason: BeeDeathReason): void => {
        const bee = this.world.bees.get(beeId);
        if (!bee) {
          return;
        }
        this.world.bees.delete(beeId);
        this.world.dailyEvents.beeDeaths += 1;
        if (reason === 'starvation') {
          this.world.dailyEvents.beeStarvationDeaths += 1;
        }
        const hive = this.world.hives.get(bee.hiveId);
        if (hive) {
          hive.dailyDeaths += 1;
        }
      },
    };
  }

  private getLivingHivePopulation(hiveId: EntityId): number {
    let count = 0;
    for (const bee of this.world.bees.values()) {
      if (bee.hiveId === hiveId) {
        count += 1;
      }
    }
    return count;
  }

  private initializeHivesAndBees(): void {
    const { hiveCount, initialBeesPerHive, maxBees } = this.config.population;
    const positions = this.generateInitialHivePositions(hiveCount);
    const totalInitialBees = Math.min(hiveCount * initialBeesPerHive, maxBees);
    const baseBeesPerHive = Math.floor(totalInitialBees / hiveCount);
    const extraBeeHives = totalInitialBees % hiveCount;

    for (let i = 0; i < hiveCount; i += 1) {
      const position = positions[i] as Vec2;
      const founderGenome = this.genetics.generateFounderBeeGenome(
        this.rng,
        this.config,
      );
      const hiveId = allocateEntityId(this.world, 'hive');
      const hive = createHive({
        id: hiveId,
        position,
        founderGenome,
        config: this.config,
      });
      this.world.hives.set(hiveId, hive);

      const beesForHive = baseBeesPerHive + (i < extraBeeHives ? 1 : 0);
      for (let b = 0; b < beesForHive; b += 1) {
        const workerGenome = this.genetics.generateInitialWorkerGenome(
          hive.founderGenome,
          this.rng,
          this.config,
        );
        const beeId = allocateEntityId(this.world, 'bee');
        const bee = createBee({
          id: beeId,
          hiveId,
          genome: workerGenome,
          position: hive.position,
          birthTime: 0,
          // Initial workers are subject to the first midnight survival check.
          exemptFromDailySurvival: false,
          heading: this.rng.nextFloat(0, Math.PI * 2),
          state: 'searching',
        });
        this.world.bees.set(beeId, bee);
      }
    }
  }

  /**
   * Generates well-spread, non-overlapping hive coordinates strictly inside
   * the field boundaries with seeded variation.
   */
  private generateInitialHivePositions(hiveCount: number): Vec2[] {
    const { fieldWidth, fieldLength, hiveRadius } = this.config.environment;
    const margin = this.config.placement.flowerSpacingMargin;
    const minHiveSpacing = hiveRadius * 2 + margin;
    const minBoundX = hiveRadius + margin;
    const maxBoundX = Math.max(minBoundX, fieldWidth - hiveRadius - margin);
    const minBoundZ = hiveRadius + margin;
    const maxBoundZ = Math.max(minBoundZ, fieldLength - hiveRadius - margin);

    const centerX = fieldWidth / 2;
    const centerZ = fieldLength / 2;
    const ringRadiusX = Math.max(0, Math.min(fieldWidth * 0.3, centerX - minBoundX));
    const ringRadiusZ = Math.max(0, Math.min(fieldLength * 0.3, centerZ - minBoundZ));
    const baseAngle = this.rng.nextFloat(0, Math.PI * 2);

    const positions: Vec2[] = [];

    const isValidHivePos = (candidate: Vec2): boolean => {
      if (
        candidate.x < hiveRadius ||
        candidate.x > fieldWidth - hiveRadius ||
        candidate.z < hiveRadius ||
        candidate.z > fieldLength - hiveRadius
      ) {
        return false;
      }
      for (const existing of positions) {
        if (distance2D(candidate, existing) < minHiveSpacing) {
          return false;
        }
      }
      return true;
    };

    for (let i = 0; i < hiveCount; i += 1) {
      let placed: Vec2 | null = null;

      if (hiveCount === 1) {
        const jitterX = this.rng.nextFloat(-ringRadiusX * 0.2, ringRadiusX * 0.2);
        const jitterZ = this.rng.nextFloat(-ringRadiusZ * 0.2, ringRadiusZ * 0.2);
        const candidate: Vec2 = {
          x: clamp(centerX + jitterX, minBoundX, maxBoundX),
          z: clamp(centerZ + jitterZ, minBoundZ, maxBoundZ),
        };
        if (isValidHivePos(candidate)) {
          placed = candidate;
        }
      } else {
        const sectorAngle = baseAngle + (i * Math.PI * 2) / hiveCount;
        const angleJitter = this.rng.nextFloat(-0.2, 0.2);
        const radiusScale = this.rng.nextFloat(0.85, 1.0);
        const candidate: Vec2 = {
          x: clamp(
            centerX + Math.cos(sectorAngle + angleJitter) * ringRadiusX * radiusScale,
            minBoundX,
            maxBoundX,
          ),
          z: clamp(
            centerZ + Math.sin(sectorAngle + angleJitter) * ringRadiusZ * radiusScale,
            minBoundZ,
            maxBoundZ,
          ),
        };
        if (isValidHivePos(candidate)) {
          placed = candidate;
        }
      }

      // Fallback random sampling inside bounds if geometric candidate collided.
      if (placed === null) {
        for (let attempt = 0; attempt < 100; attempt += 1) {
          const candidate: Vec2 = {
            x: this.rng.nextFloat(minBoundX, maxBoundX),
            z: this.rng.nextFloat(minBoundZ, maxBoundZ),
          };
          if (isValidHivePos(candidate)) {
            placed = candidate;
            break;
          }
        }
      }

      // Final deterministic fallback on unjittered ring.
      if (placed === null) {
        const angle = (i * Math.PI * 2) / Math.max(1, hiveCount);
        placed = {
          x: clamp(centerX + Math.cos(angle) * ringRadiusX, hiveRadius, fieldWidth - hiveRadius),
          z: clamp(centerZ + Math.sin(angle) * ringRadiusZ, hiveRadius, fieldLength - hiveRadius),
        };
      }

      positions.push(placed);
    }

    return positions;
  }

  /**
   * Initializes `initialFlowerPatches` patches of `flowersPerInitialPatch`
   * genetically identical flowers clustered closely without overlap
   * (DESIGN.md §5.1).
   */
  private initializeFlowerPatches(): void {
    const { initialFlowerPatches, flowersPerInitialPatch, maxFlowers } =
      this.config.population;
    const { fieldWidth, fieldLength } = this.config.environment;

    const patchPlacementConfig: SimulationConfig = {
      ...this.config,
      placement: {
        ...this.config.placement,
        maxSeedDispersalRadius: this.config.placement.initialPatchSpreadRadius,
      },
    };

    const hives = Array.from(this.world.hives.values());

    for (let patchIdx = 0; patchIdx < initialFlowerPatches; patchIdx += 1) {
      const remainingFlowerCapacity = maxFlowers - this.world.flowers.size;
      if (remainingFlowerCapacity <= 0) {
        break;
      }
      const patchSize = Math.min(flowersPerInitialPatch, remainingFlowerCapacity);

      const patchGenome = this.genetics.generateFlowerGenome(
        this.rng,
        this.config,
      );
      const flowerRadius = getFlowerRadius(patchGenome.petalSize, this.config);
      const minX = flowerRadius;
      const maxX = fieldWidth - flowerRadius;
      const minZ = flowerRadius;
      const maxZ = fieldLength - flowerRadius;

      if (minX > maxX || minZ > maxZ) {
        continue;
      }

      let placedPositions: Vec2[] | null = null;

      for (let attempt = 0; attempt < MAX_PATCH_ANCHOR_ATTEMPTS; attempt += 1) {
        const anchor: Vec2 = {
          x: this.rng.nextFloat(minX, maxX),
          z: this.rng.nextFloat(minZ, maxZ),
        };

        if (
          !isFlowerPositionValid(
            anchor,
            patchGenome.petalSize,
            this.world.flowers.values(),
            [],
            hives,
            this.config,
          )
        ) {
          continue;
        }

        const patchPending: PendingFlowerBirth[] = [
          { genome: patchGenome, position: anchor },
        ];
        let allPlaced = true;

        for (let k = 1; k < patchSize; k += 1) {
          let nextPos = findFlowerOffspringPosition(
            anchor,
            patchGenome.petalSize,
            this.world.flowers.values(),
            patchPending,
            hives,
            this.rng,
            patchPlacementConfig,
          );

          // If the anchor ring is crowded for larger custom patches, try near the latest patch flower.
          if (nextPos === null && patchPending.length > 1) {
            const latest = patchPending[patchPending.length - 1] as PendingFlowerBirth;
            nextPos = findFlowerOffspringPosition(
              latest.position,
              patchGenome.petalSize,
              this.world.flowers.values(),
              patchPending,
              hives,
              this.rng,
              patchPlacementConfig,
            );
          }

          if (nextPos === null) {
            allPlaced = false;
            break;
          }

          patchPending.push({ genome: patchGenome, position: nextPos });
        }

        if (allPlaced) {
          placedPositions = patchPending.map((entry) => entry.position);
          break;
        }
      }

      if (placedPositions === null) {
        continue;
      }

      for (const position of placedPositions) {
        const flowerId = allocateEntityId(this.world, 'flower');
        const flower = createFlower({
          id: flowerId,
          genome: patchGenome,
          position,
          birthTime: 0,
          config: this.config,
        });
        this.world.flowers.set(flowerId, flower);
        this.flowerSpatialIndex.add(flower);
      }
    }
  }

  private applyPendingBirths(): void {
    const birthTime = this.world.clock.elapsedTime;

    for (const pending of this.pendingFlowerBirths) {
      if (this.world.flowers.size >= this.config.population.maxFlowers) {
        break;
      }
      const flowerId = allocateEntityId(this.world, 'flower');
      const flower = createFlower({
        id: flowerId,
        genome: pending.genome,
        position: pending.position,
        birthTime,
        config: this.config,
      });
      this.world.flowers.set(flowerId, flower);
      this.flowerSpatialIndex.add(flower);
      this.world.dailyEvents.flowerBirths += 1;
    }

    for (const pending of this.pendingBeeBirths) {
      if (this.world.bees.size >= this.config.population.maxBees) {
        break;
      }
      const hive = this.world.hives.get(pending.hiveId);
      if (!hive) {
        continue;
      }
      const beeId = allocateEntityId(this.world, 'bee');
      const bee = createBee({
        id: beeId,
        hiveId: pending.hiveId,
        genome: pending.genome,
        position: hive.position,
        birthTime,
        // Newborn bees are exempt from daily survival check on their partial birth day.
        exemptFromDailySurvival: true,
        heading: this.rng.nextFloat(0, Math.PI * 2),
        // Newborns born during darkness rest inside the hive until sunrise.
        state: this.world.clock.isDark ? 'resting_in_hive' : 'searching',
      });
      this.world.bees.set(beeId, bee);
      hive.dailyBirths += 1;
      this.world.dailyEvents.beeBirths += 1;
    }

    this.clearPendingQueues();
  }

  private recordStatisticsSnapshot(dayNumber: number): void {
    if (!this.analytics) {
      return;
    }
    this.cachedSnapshot = null;
    const snapshot = this.getSnapshot();
    const stats = this.analytics.computeStatisticsSnapshot(snapshot, dayNumber);
    this.statisticsHistory.push(stats);
  }
}

/**
 * Factory creating a new `FloralSimulationEngine` instance implementing `SimulationEngine`.
 */
export function createSimulationEngine(
  deps?: SimulationEngineDependencies,
  initialOptions?: SimulationEngineOptions,
): SimulationEngine {
  return new FloralSimulationEngine(deps, initialOptions);
}
