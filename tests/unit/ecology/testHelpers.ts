import {
  DEFAULT_SIMULATION_CONFIG,
  deriveSimulationConfig,
} from '../../../src/shared/config.ts';
import {
  clamp,
  computeSimulationClock,
  distance2D,
  getFlowerRadius,
  isWithinField,
} from '../../../src/shared/math.ts';
import type {
  Bee,
  BeeBirthQueueOutcome,
  BeeGenome,
  DailyEventCounters,
  EntityId,
  Flower,
  FlowerBirthQueueOutcome,
  FlowerGenome,
  Hive,
  RgbColor,
  SimulationConfig,
  Vec2,
  WorldState,
} from '../../../src/shared/types.ts';
import type { SeededRng } from '../../../src/simulation/core/rng.ts';
import type {
  BeeDeathReason,
  EcologyGeneticsProvider,
  EcologyStepContext,
  MoveTowardsResult,
} from '../../../src/simulation/ecology/contracts.ts';

/**
 * Controlled RNG double for deterministic unit testing of probabilistic
 * branches without uncontrolled randomness (TEST_PLAN.md §4).
 */
export interface ControlledRngOptions {
  readonly nextValues?: readonly number[];
  readonly boolValues?: readonly boolean[];
  readonly floatValues?: readonly number[];
  readonly intValues?: readonly number[];
  readonly defaultNext?: number;
  readonly defaultBool?: boolean;
}

export interface RecordedBoolCall {
  readonly probability: number;
  readonly result: boolean;
}

export interface ControlledRng extends SeededRng {
  readonly boolCalls: RecordedBoolCall[];
  readonly weightedPickCalls: Array<{
    readonly items: readonly unknown[];
    readonly weights: readonly number[];
  }>;
}

export function createControlledRng(
  options: ControlledRngOptions = {},
): ControlledRng {
  const nextQueue = [...(options.nextValues ?? [])];
  const boolQueue = [...(options.boolValues ?? [])];
  const floatQueue = [...(options.floatValues ?? [])];
  const intQueue = [...(options.intValues ?? [])];
  const defaultNext = options.defaultNext ?? 0.5;
  const boolCalls: RecordedBoolCall[] = [];
  const weightedPickCalls: Array<{
    readonly items: readonly unknown[];
    readonly weights: readonly number[];
  }> = [];

  const next = (): number => {
    const value = nextQueue.length > 0 ? (nextQueue.shift() as number) : defaultNext;
    return clamp(value, 0, 1 - 1e-12);
  };

  const nextFloat = (min: number, max: number): number => {
    if (floatQueue.length > 0) {
      return floatQueue.shift() as number;
    }
    return min + next() * (max - min);
  };

  const nextInt = (min: number, max: number): number => {
    if (intQueue.length > 0) {
      return intQueue.shift() as number;
    }
    return min + Math.floor(next() * (max - min + 1));
  };

  const nextBool = (probability = 0.5): boolean => {
    let result: boolean;
    if (probability <= 0) {
      result = false;
    } else if (probability >= 1) {
      result = true;
    } else if (boolQueue.length > 0) {
      result = boolQueue.shift() as boolean;
    } else if (options.defaultBool !== undefined) {
      result = options.defaultBool;
    } else {
      result = next() < probability;
    }
    boolCalls.push({ probability, result });
    return result;
  };

  const pick = <T>(items: readonly T[]): T => {
    if (items.length === 0) {
      throw new Error('Cannot pick from empty array');
    }
    const index = Math.floor(next() * items.length);
    return items[index] as T;
  };

  const weightedPick = <T>(
    items: readonly T[],
    weights: readonly number[],
  ): T => {
    weightedPickCalls.push({ items, weights: [...weights] });
    const total = weights.reduce((sum, w) => sum + w, 0);
    const threshold = next() * total;
    let cumulative = 0;
    for (let i = 0; i < items.length; i += 1) {
      cumulative += weights[i] as number;
      if (threshold < cumulative) {
        return items[i] as T;
      }
    }
    return items[items.length - 1] as T;
  };

  return {
    seed: 'controlled-rng',
    next,
    nextFloat,
    nextInt,
    nextBool,
    pick,
    weightedPick,
    boolCalls,
    weightedPickCalls,
  };
}

/** Spec-exact RGB colour similarity (DESIGN.md §6.3). */
export function specColorSimilarity(a: RgbColor, b: RgbColor): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  const dist = Math.sqrt(dr * dr + dg * dg + db * db);
  return clamp(1 - dist / (255 * Math.sqrt(3)), 0, 1);
}

/** Spec-exact flower genetic compatibility (DESIGN.md §8.3). */
export function specFlowerGeneticCompatibility(
  a: FlowerGenome,
  b: FlowerGenome,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const dColor = 1 - specColorSimilarity(a.color, b.color);
  const dPetal =
    Math.abs(a.petalSize - b.petalSize) /
    (config.genetics.flower.petalSizeMax - config.genetics.flower.petalSizeMin);
  const dDepth =
    Math.abs(a.corollaDepth - b.corollaDepth) /
    (config.genetics.flower.corollaDepthMax -
      config.genetics.flower.corollaDepthMin);
  const dWidth =
    Math.abs(a.corollaWidth - b.corollaWidth) /
    (config.genetics.flower.corollaWidthMax -
      config.genetics.flower.corollaWidthMin);
  const dNectar =
    Math.abs(a.nectarProduction - b.nectarProduction) /
    (config.genetics.flower.nectarProductionMax -
      config.genetics.flower.nectarProductionMin);
  const dRepro = Math.abs(a.reproductiveInvestment - b.reproductiveInvestment);

  const geneticDistance = Math.sqrt(
    (dColor * dColor +
      dPetal * dPetal +
      dDepth * dDepth +
      dWidth * dWidth +
      dNectar * dNectar +
      dRepro * dRepro) /
      6,
  );
  const geneticSimilarity = 1 - geneticDistance;
  const { minGeneticCompatibility, maxGeneticCompatibility } =
    config.reproduction;
  return (
    minGeneticCompatibility +
    (maxGeneticCompatibility - minGeneticCompatibility) * geneticSimilarity
  );
}

/**
 * Creates a valid flower genome obeying exact 20-point weighted physical budget:
 *   petalSize + corollaDepth + corollaWidth + 2 * nectarProduction = 20
 */
export function makeFlowerGenome(
  overrides: Partial<FlowerGenome> = {},
): FlowerGenome {
  const genome: FlowerGenome = {
    color: overrides.color ?? { r: 200, g: 100, b: 50 },
    petalSize: overrides.petalSize ?? 6,
    corollaDepth: overrides.corollaDepth ?? 5,
    corollaWidth: overrides.corollaWidth ?? 5,
    nectarProduction: overrides.nectarProduction ?? 2,
    reproductiveInvestment: overrides.reproductiveInvestment ?? 0.5,
  };

  const budget =
    genome.petalSize +
    genome.corollaDepth +
    genome.corollaWidth +
    2 * genome.nectarProduction;
  if (budget !== 20) {
    throw new Error(
      `Invalid flower test fixture budget: expected 20, got ${budget}`,
    );
  }
  return genome;
}

/**
 * Creates a valid bee genome obeying exact 20-point physical budget:
 *   proboscisLength + bodyWidth + flightSpeed + detectionRadius = 20
 */
export function makeBeeGenome(overrides: Partial<BeeGenome> = {}): BeeGenome {
  const genome: BeeGenome = {
    preferredColor: overrides.preferredColor ?? { r: 200, g: 100, b: 50 },
    colorSelectivity: overrides.colorSelectivity ?? 0.5,
    proboscisLength: overrides.proboscisLength ?? 5,
    bodyWidth: overrides.bodyWidth ?? 5,
    flightSpeed: overrides.flightSpeed ?? 5,
    detectionRadius: overrides.detectionRadius ?? 5,
  };

  const budget =
    genome.proboscisLength +
    genome.bodyWidth +
    genome.flightSpeed +
    genome.detectionRadius;
  if (budget !== 20) {
    throw new Error(
      `Invalid bee test fixture budget: expected 20, got ${budget}`,
    );
  }
  return genome;
}

export function makeFlower(
  id: EntityId,
  overrides: Partial<Flower> = {},
): Flower {
  return {
    id,
    genome: overrides.genome ?? makeFlowerGenome(),
    birthTime: overrides.birthTime ?? 0,
    position: overrides.position ?? { x: 50, z: 50 },
    age: overrides.age ?? 0,
    remainingNectarVisits:
      overrides.remainingNectarVisits ??
      DEFAULT_SIMULATION_CONFIG.nectar.dailyNectarVisitsPerFlower,
    offspringCount: overrides.offspringCount ?? 0,
  };
}

export function makeBee(
  id: EntityId,
  hiveId: EntityId = 'hive-1',
  overrides: Partial<Bee> = {},
): Bee {
  return {
    id,
    hiveId,
    genome: overrides.genome ?? makeBeeGenome(),
    birthTime: overrides.birthTime ?? 0,
    exemptFromDailySurvival: overrides.exemptFromDailySurvival ?? false,
    age: overrides.age ?? 0,
    position: overrides.position ?? { x: 50, z: 50 },
    heading: overrides.heading ?? 0,
    state: overrides.state ?? 'searching',
    targetFlowerId: overrides.targetFlowerId ?? null,
    exploreTarget: overrides.exploreTarget ?? null,
    handlingRemaining: overrides.handlingRemaining ?? 0,
    carriedNectar: overrides.carriedNectar ?? 0,
    dailyNectarCollected: overrides.dailyNectarCollected ?? 0,
    lifetimeNectarCollected: overrides.lifetimeNectarCollected ?? 0,
    depositedNectarCredit: overrides.depositedNectarCredit ?? 0,
    pollenMemory: overrides.pollenMemory ?? null,
    lastVisitedFlowerId: overrides.lastVisitedFlowerId ?? null,
    visitedFlowerIdsToday: new Set(overrides.visitedFlowerIdsToday ?? []),
    offspringCount: overrides.offspringCount ?? 0,
  };
}

export function makeHive(id: EntityId = 'hive-1', overrides: Partial<Hive> = {}): Hive {
  return {
    id,
    position: overrides.position ?? { x: 20, z: 20 },
    radius: overrides.radius ?? DEFAULT_SIMULATION_CONFIG.environment.hiveRadius,
    founderGenome: overrides.founderGenome ?? makeBeeGenome(),
    dailyBirths: overrides.dailyBirths ?? 0,
    dailyDeaths: overrides.dailyDeaths ?? 0,
    totalDepositedNectar: overrides.totalDepositedNectar ?? 0,
  };
}

export function makeEmptyDailyEvents(): DailyEventCounters {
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

export function makeWorldState(
  options: {
    readonly config?: SimulationConfig;
    readonly hives?: readonly Hive[];
    readonly flowers?: readonly Flower[];
    readonly bees?: readonly Bee[];
    readonly stepCount?: number;
  } = {},
): WorldState {
  const config = options.config ?? DEFAULT_SIMULATION_CONFIG;
  const hives = new Map<EntityId, Hive>();
  const flowers = new Map<EntityId, Flower>();
  const bees = new Map<EntityId, Bee>();

  for (const h of options.hives ?? [makeHive('hive-1')]) {
    hives.set(h.id, h);
  }
  for (const f of options.flowers ?? []) {
    flowers.set(f.id, f);
  }
  for (const b of options.bees ?? []) {
    bees.set(b.id, b);
  }

  return {
    seed: 'test-seed',
    config,
    clock: computeSimulationClock(options.stepCount ?? 0, config),
    hives,
    flowers,
    bees,
    nextEntityNumericId: 1000,
    dailyEvents: makeEmptyDailyEvents(),
  };
}

export function makeMockGenetics(
  overrides: Partial<EcologyGeneticsProvider> = {},
): EcologyGeneticsProvider {
  return {
    calculateColorSimilarity:
      overrides.calculateColorSimilarity ?? specColorSimilarity,
    calculateFlowerGeneticCompatibility:
      overrides.calculateFlowerGeneticCompatibility ??
      specFlowerGeneticCompatibility,
    createFlowerOffspringGenome:
      overrides.createFlowerOffspringGenome ??
      ((_parentA, parentB) => ({
        ...parentB,
        color: { ...parentB.color },
      })),
    createBeeOffspringGenome:
      overrides.createBeeOffspringGenome ??
      ((parentGenome) => ({
        ...parentGenome,
        preferredColor: { ...parentGenome.preferredColor },
      })),
  };
}

export interface PendingFlowerBirthRecord {
  readonly genome: FlowerGenome;
  readonly position: Vec2;
}

export interface PendingBeeBirthRecord {
  readonly hiveId: EntityId;
  readonly genome: BeeGenome;
}

export interface MockStepContextHarness {
  readonly ctx: EcologyStepContext;
  readonly pendingFlowerBirths: PendingFlowerBirthRecord[];
  readonly pendingBeeBirths: PendingBeeBirthRecord[];
  readonly removedFlowers: EntityId[];
  readonly removedBees: Array<{ readonly id: EntityId; readonly reason: BeeDeathReason }>;
  applyPendingBirths(): void;
}

export interface MockStepContextOptions {
  readonly world: WorldState;
  readonly rng: SeededRng;
  readonly findFlowerOffspringPosition?: (
    parentPos: Vec2,
    petalSize: number,
  ) => Vec2 | null;
  readonly queryFlowersInRadius?: (
    center: Vec2,
    radius: number,
  ) => readonly Flower[];
  readonly allowSpace?: boolean;
  readonly canAdmitFlowerBirth?: () => boolean;
  readonly queueFlowerBirth?: (
    genome: FlowerGenome,
    position: Vec2,
  ) => FlowerBirthQueueOutcome;
  readonly canAdmitBeeBirth?: (hiveId: EntityId) => boolean;
  readonly queueBeeBirth?: (
    hiveId: EntityId,
    genome: BeeGenome,
  ) => BeeBirthQueueOutcome;
}

/**
 * Builds a realistic SimulationStepContext test harness matching the exact
 * contract coordinated with @simulation (board #9 & #10).
 */
export function makeMockStepContext(
  options: MockStepContextOptions,
): MockStepContextHarness {
  const { world, rng } = options;
  const config = world.config;
  const derivedConfig = deriveSimulationConfig(config);

  const pendingFlowerBirths: PendingFlowerBirthRecord[] = [];
  const pendingBeeBirths: PendingBeeBirthRecord[] = [];
  const removedFlowers: EntityId[] = [];
  const removedBees: Array<{ readonly id: EntityId; readonly reason: BeeDeathReason }> =
    [];

  const isPositionClear = (position: Vec2, petalSize: number): boolean => {
    const radius = getFlowerRadius(petalSize, config);
    if (
      !isWithinField(
        position,
        radius,
        config.environment.fieldWidth,
        config.environment.fieldLength,
      )
    ) {
      return false;
    }

    const margin = config.placement.flowerSpacingMargin;
    for (const existing of world.flowers.values()) {
      const minSpacing =
        radius + getFlowerRadius(existing.genome.petalSize, config) + margin;
      if (distance2D(position, existing.position) < minSpacing) {
        return false;
      }
    }
    for (const pending of pendingFlowerBirths) {
      const minSpacing =
        radius + getFlowerRadius(pending.genome.petalSize, config) + margin;
      if (distance2D(position, pending.position) < minSpacing) {
        return false;
      }
    }
    for (const hive of world.hives.values()) {
      const minSpacing = radius + hive.radius + margin;
      if (distance2D(position, hive.position) < minSpacing) {
        return false;
      }
    }
    return true;
  };

  const defaultFindFlowerOffspringPosition = (
    parentPos: Vec2,
    petalSize: number,
  ): Vec2 | null => {
    if (options.allowSpace === false) {
      return null;
    }
    const maxRadius = config.placement.maxSeedDispersalRadius;
    const minDist =
      getFlowerRadius(petalSize, config) +
      getFlowerRadius(10, config) +
      config.placement.flowerSpacingMargin;
    const radii = [minDist, Math.min(maxRadius, minDist + 1), maxRadius];
    const angles = [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2, Math.PI / 4, (3 * Math.PI) / 4];

    for (const r of radii) {
      if (r > maxRadius) {
        continue;
      }
      for (const angle of angles) {
        const candidate: Vec2 = {
          x: parentPos.x + Math.cos(angle) * r,
          z: parentPos.z + Math.sin(angle) * r,
        };
        if (
          distance2D(parentPos, candidate) <= maxRadius + 1e-9 &&
          isPositionClear(candidate, petalSize)
        ) {
          return candidate;
        }
      }
    }
    return null;
  };

  const moveTowards = (
    current: Vec2,
    target: Vec2,
    maxDist: number,
  ): MoveTowardsResult => {
    const dx = target.x - current.x;
    const dz = target.z - current.z;
    const dist = Math.hypot(dx, dz);

    if (dist === 0) {
      return {
        position: {
          x: clamp(current.x, 0, config.environment.fieldWidth),
          z: clamp(current.z, 0, config.environment.fieldLength),
        },
        heading: 0,
        arrived: true,
      };
    }

    const heading = Math.atan2(dz, dx);
    if (dist <= maxDist) {
      return {
        position: {
          x: clamp(target.x, 0, config.environment.fieldWidth),
          z: clamp(target.z, 0, config.environment.fieldLength),
        },
        heading,
        arrived: true,
      };
    }

    const ratio = maxDist / dist;
    return {
      position: {
        x: clamp(current.x + dx * ratio, 0, config.environment.fieldWidth),
        z: clamp(current.z + dz * ratio, 0, config.environment.fieldLength),
      },
      heading,
      arrived: false,
    };
  };

  const getLivingHivePopulation = (hiveId: EntityId): number => {
    let count = 0;
    for (const bee of world.bees.values()) {
      if (bee.hiveId === hiveId) {
        count += 1;
      }
    }
    return count;
  };

  const getPendingBeeCount = (hiveId: EntityId): number =>
    pendingBeeBirths.filter((b) => b.hiveId === hiveId).length;

  const getEffectiveHivePopulation = (hiveId: EntityId): number =>
    getLivingHivePopulation(hiveId) + getPendingBeeCount(hiveId);

  const getEffectiveHiveDailyBirths = (hiveId: EntityId): number => {
    const hive = world.hives.get(hiveId);
    return (hive?.dailyBirths ?? 0) + getPendingBeeCount(hiveId);
  };

  const getEffectiveFlowerPopulation = (): number =>
    world.flowers.size + pendingFlowerBirths.length;

  const getEffectiveBeePopulation = (): number =>
    world.bees.size + pendingBeeBirths.length;

  const canAdmitFlowerBirth =
    options.canAdmitFlowerBirth ??
    (() => getEffectiveFlowerPopulation() < config.population.maxFlowers);

  const canAdmitBeeBirth =
    options.canAdmitBeeBirth ??
    ((hiveId: EntityId): boolean => {
      if (!world.hives.has(hiveId)) {
        return false;
      }
      return (
        getEffectiveHivePopulation(hiveId) < config.population.maxBeesPerHive &&
        getEffectiveHiveDailyBirths(hiveId) <
          config.population.maxDailyBirthsPerHive &&
        getEffectiveBeePopulation() < config.population.maxBees
      );
    });

  const ctx: EcologyStepContext = {
    world,
    config,
    derivedConfig,
    rng,
    queryFlowersInRadius:
      options.queryFlowersInRadius ??
      ((center, radius) => {
        const found: Flower[] = [];
        for (const flower of world.flowers.values()) {
          if (distance2D(center, flower.position) <= radius) {
            found.push(flower);
          }
        }
        return found;
      }),
    findFlowerOffspringPosition:
      options.findFlowerOffspringPosition ?? defaultFindFlowerOffspringPosition,
    moveTowards,
    getLivingHivePopulation,
    getEffectiveHivePopulation,
    getEffectiveHiveDailyBirths,
    getEffectiveFlowerPopulation,
    getEffectiveBeePopulation,
    canAdmitFlowerBirth,
    canAdmitBeeBirth,
    queueFlowerBirth:
      options.queueFlowerBirth ??
      ((genome, position): FlowerBirthQueueOutcome => {
        if (getEffectiveFlowerPopulation() >= config.population.maxFlowers) {
          return 'population_cap';
        }
        if (!isPositionClear(position, genome.petalSize)) {
          return 'invalid_position';
        }
        pendingFlowerBirths.push({ genome, position });
        return 'queued';
      }),
    queueBeeBirth:
      options.queueBeeBirth ??
      ((hiveId, genome): BeeBirthQueueOutcome => {
        if (!world.hives.has(hiveId)) {
          return 'missing_hive';
        }
        if (
          getEffectiveHivePopulation(hiveId) >= config.population.maxBeesPerHive
        ) {
          return 'hive_population_limit';
        }
        if (
          getEffectiveHiveDailyBirths(hiveId) >=
          config.population.maxDailyBirthsPerHive
        ) {
          return 'hive_daily_birth_limit';
        }
        if (getEffectiveBeePopulation() >= config.population.maxBees) {
          return 'global_population_cap';
        }
        pendingBeeBirths.push({ hiveId, genome });
        return 'queued';
      }),
    removeFlowerNow(flowerId) {
      if (world.flowers.delete(flowerId)) {
        removedFlowers.push(flowerId);
        world.dailyEvents.flowerDeaths += 1;
      }
    },
    removeBeeNow(beeId, reason) {
      const bee = world.bees.get(beeId);
      if (bee !== undefined) {
        world.bees.delete(beeId);
        removedBees.push({ id: beeId, reason });
        world.dailyEvents.beeDeaths += 1;
        if (reason === 'starvation') {
          world.dailyEvents.beeStarvationDeaths += 1;
        }
        const hive = world.hives.get(bee.hiveId);
        if (hive !== undefined) {
          hive.dailyDeaths += 1;
        }
      }
    },
  };

  const applyPendingBirths = (): void => {
    for (const pending of pendingFlowerBirths.splice(0)) {
      const id = `flower-${world.nextEntityNumericId}`;
      world.nextEntityNumericId += 1;
      world.flowers.set(
        id,
        makeFlower(id, {
          genome: pending.genome,
          position: pending.position,
          birthTime: world.clock.elapsedTime,
          age: 0,
        }),
      );
      world.dailyEvents.flowerBirths += 1;
    }

    for (const pending of pendingBeeBirths.splice(0)) {
      const hive = world.hives.get(pending.hiveId);
      if (hive === undefined) {
        continue;
      }
      const id = `bee-${world.nextEntityNumericId}`;
      world.nextEntityNumericId += 1;
      world.bees.set(
        id,
        makeBee(id, hive.id, {
          genome: pending.genome,
          position: { ...hive.position },
          birthTime: world.clock.elapsedTime,
          age: 0,
          exemptFromDailySurvival: true,
          carriedNectar: 0,
          depositedNectarCredit: 0,
        }),
      );
      hive.dailyBirths += 1;
      world.dailyEvents.beeBirths += 1;
    }
  };

  return {
    ctx,
    pendingFlowerBirths,
    pendingBeeBirths,
    removedFlowers,
    removedBees,
    applyPendingBirths,
  };
}
