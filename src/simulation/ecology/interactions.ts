import type {
  Bee,
  Flower,
  FlowerGenome,
  Hive,
  Vec2,
} from '../../shared/types.ts';
import {
  hasMetDailySurvivalQuota,
  shouldBeginPredictiveNightReturn,
} from '../behavior/nocturnal.ts';
import {
  calculateFlowerReproductionProbability,
  calculateNectarExtractionProbability,
  calculatePollenPickupProbability,
} from './compatibility.ts';
import type {
  EcologyGeneticsProvider,
  EcologyStepContext,
} from './contracts.ts';

const FLOAT_EPSILON = 1e-9;

/** Outcome of a nectar extraction attempt during a completed flower visit. */
export interface NectarExtractionResult {
  readonly succeeded: boolean;
  readonly depleted: boolean;
  readonly probability: number;
  readonly nectarExtracted: number;
}

/** Outcome of a pollen pickup attempt during a completed flower visit. */
export interface PollenPickupResult {
  readonly succeeded: boolean;
  readonly probability: number;
}

/** Outcome of a flower pollination/reproduction attempt during a completed visit. */
export interface FlowerReproductionResult {
  readonly attempted: boolean;
  readonly succeeded: boolean;
  readonly spaceFailed: boolean;
  readonly probability: number;
  readonly reason:
    | 'darkness'
    | 'no_pollen'
    | 'self_pollination'
    | 'probability_failed'
    | 'no_space'
    | 'succeeded';
  readonly offspringGenome?: FlowerGenome;
  readonly offspringPosition?: Vec2;
}

/** Full outcome of resolving a completed flower visit in DESIGN.md §8.5 order. */
export interface FlowerVisitResolutionResult {
  readonly nectar: NectarExtractionResult;
  readonly reproduction: FlowerReproductionResult;
  readonly pollenPickup: PollenPickupResult;
  readonly returnedToHive: boolean;
}

/** Full outcome of resolving a completed hive deposit and bee reproduction. */
export interface HiveDepositResolutionResult {
  readonly depositedNectar: number;
  readonly reproductionAttempts: number;
  readonly birthsQueued: number;
  readonly limitFailures: number;
  readonly remainingCredit: number;
}

function cloneFlowerGenome(genome: FlowerGenome): FlowerGenome {
  return {
    color: {
      r: genome.color.r,
      g: genome.color.g,
      b: genome.color.b,
    },
    petalSize: genome.petalSize,
    corollaDepth: genome.corollaDepth,
    corollaWidth: genome.corollaWidth,
    nectarProduction: genome.nectarProduction,
    reproductiveInvestment: genome.reproductiveInvestment,
  };
}

/**
 * Resolves step 1 of a flower visit: nectar extraction (DESIGN.md §7.1–§7.4).
 *
 * - If the flower has remainingNectarVisits > 0 and extraction succeeds:
 *   decrements remainingNectarVisits by 1, awards full nectarProduction to the
 *   bee's carried/daily/lifetime counters, and updates world daily counters.
 * - Otherwise (depleted or failed probability roll): awards no nectar, leaves
 *   remainingNectarVisits unchanged, and increments failedNectarExtractions.
 */
export function attemptNectarExtraction(
  bee: Bee,
  flower: Flower,
  ctx: EcologyStepContext,
): NectarExtractionResult {
  if (flower.remainingNectarVisits <= 0) {
    ctx.world.dailyEvents.failedNectarExtractions += 1;
    return {
      succeeded: false,
      depleted: true,
      probability: 0,
      nectarExtracted: 0,
    };
  }

  const probability = calculateNectarExtractionProbability(
    bee.genome,
    flower.genome,
    ctx.config,
  );
  const succeeded = ctx.rng.nextBool(probability);

  if (!succeeded) {
    ctx.world.dailyEvents.failedNectarExtractions += 1;
    return {
      succeeded: false,
      depleted: false,
      probability,
      nectarExtracted: 0,
    };
  }

  const amount = flower.genome.nectarProduction;
  flower.remainingNectarVisits -= 1;
  bee.carriedNectar += amount;
  bee.dailyNectarCollected += amount;
  bee.lifetimeNectarCollected += amount;
  ctx.world.dailyEvents.totalNectarCollected += amount;
  ctx.world.dailyEvents.successfulNectarExtractions += 1;

  return {
    succeeded: true,
    depleted: false,
    probability,
    nectarExtracted: amount,
  };
}

/**
 * Resolves step 2 of a flower visit: flower pollination and reproduction
 * using the bee's previous pollen memory (DESIGN.md §8.1, §8.4, §8.6).
 *
 * Note on counter ownership: world.dailyEvents.flowerBirths is incremented by
 * the simulation core when pending flower births are materialized in stage 7.
 * Ecology increments receivingFlower.offspringCount, successfulPollinations,
 * and flowerReproductionSpaceFailures.
 */
export function attemptFlowerReproduction(
  bee: Bee,
  receivingFlower: Flower,
  ctx: EcologyStepContext,
  genetics: EcologyGeneticsProvider,
): FlowerReproductionResult {
  // Nighttime pollination restriction (§8): evaluated at visit resolution time
  // without consuming RNG or updating pollination/failure counters.
  if (ctx.world.clock.isDark) {
    return {
      attempted: false,
      succeeded: false,
      spaceFailed: false,
      probability: 0,
      reason: 'darkness',
    };
  }

  const memory = bee.pollenMemory;
  if (memory === null || !memory.hasPollen) {
    return {
      attempted: false,
      succeeded: false,
      spaceFailed: false,
      probability: 0,
      reason: 'no_pollen',
    };
  }

  if (memory.flowerId === receivingFlower.id) {
    return {
      attempted: false,
      succeeded: false,
      spaceFailed: false,
      probability: 0,
      reason: 'self_pollination',
    };
  }

  const probability = calculateFlowerReproductionProbability(
    memory.flowerGenome,
    receivingFlower.genome,
    bee.genome,
    genetics.calculateFlowerGeneticCompatibility,
    ctx.config,
  );

  if (!ctx.rng.nextBool(probability)) {
    return {
      attempted: true,
      succeeded: false,
      spaceFailed: false,
      probability,
      reason: 'probability_failed',
    };
  }

  // Offspring genome must be generated before determining required growing space (DESIGN.md §8.6).
  const offspringGenome = genetics.createFlowerOffspringGenome(
    memory.flowerGenome,
    receivingFlower.genome,
    ctx.rng,
    ctx.config,
  );
  const offspringPosition = ctx.findFlowerOffspringPosition(
    receivingFlower.position,
    offspringGenome.petalSize,
  );

  if (
    offspringPosition === null ||
    !ctx.queueFlowerBirth(offspringGenome, offspringPosition)
  ) {
    ctx.world.dailyEvents.flowerReproductionSpaceFailures += 1;
    return {
      attempted: true,
      succeeded: false,
      spaceFailed: true,
      probability,
      reason: 'no_space',
      offspringGenome,
    };
  }

  receivingFlower.offspringCount += 1;
  ctx.world.dailyEvents.successfulPollinations += 1;

  return {
    attempted: true,
    succeeded: true,
    spaceFailed: false,
    probability,
    reason: 'succeeded',
    offspringGenome,
    offspringPosition,
  };
}

/**
 * Resolves step 3 of a flower visit: pollen pickup from the current flower
 * (DESIGN.md §8.2). Operates independently of nectar extraction and depletion.
 */
export function attemptPollenPickup(
  bee: Bee,
  flower: Flower,
  ctx: EcologyStepContext,
): PollenPickupResult {
  const probability = calculatePollenPickupProbability(
    bee.genome,
    flower.genome,
    ctx.config,
  );
  const succeeded = ctx.rng.nextBool(probability);
  return {
    succeeded,
    probability,
  };
}

/**
 * Resolves a completed flower visit in the exact 5-step sequence required by
 * DESIGN.md §8.5:
 *   1. Attempt nectar extraction.
 *   2. Attempt reproduction using pollen from the previous flower.
 *   3. Attempt pollen pickup from the current flower.
 *   4. Replace the bee's pollen memory and record lastVisitedFlowerId.
 *   5. Evaluate whether the bee must return to its hive or resume searching.
 */
export function resolveFlowerVisit(
  bee: Bee,
  flower: Flower,
  ctx: EcologyStepContext,
  genetics: EcologyGeneticsProvider,
): FlowerVisitResolutionResult {
  // Step 1: Nectar extraction
  const nectar = attemptNectarExtraction(bee, flower, ctx);

  // Step 2: Flower reproduction using previous pollen memory
  const reproduction = attemptFlowerReproduction(bee, flower, ctx, genetics);

  // Step 3: Pollen pickup from the current flower
  const pollenPickup = attemptPollenPickup(bee, flower, ctx);

  // Step 4: Replace pollen memory (even on failed pickup) and record last visited flower
  bee.pollenMemory = {
    flowerId: flower.id,
    flowerGenome: cloneFlowerGenome(flower.genome),
    hasPollen: pollenPickup.succeeded,
  };
  bee.lastVisitedFlowerId = flower.id;

  // Step 5: Clear visit handling state and evaluate daytime/nocturnal return rules
  bee.targetFlowerId = null;
  bee.exploreTarget = null;
  bee.handlingRemaining = 0;

  const { clock } = ctx.world;
  const quotaMet = hasMetDailySurvivalQuota(bee, ctx.config);
  const hitCarryThreshold =
    bee.carriedNectar + FLOAT_EPSILON >=
    ctx.config.nectar.beeReturnToHiveThreshold;
  const hive = ctx.world.hives.get(bee.hiveId);
  const predictiveNightReturn =
    hive !== undefined &&
    shouldBeginPredictiveNightReturn(bee, hive, clock, ctx.config);

  const shouldReturnForNight =
    clock.isPostMidnightNight ||
    (clock.isDark && quotaMet) ||
    predictiveNightReturn;

  if (shouldReturnForNight) {
    bee.state = 'returning_to_hive_for_night';
  } else if (hitCarryThreshold) {
    bee.state = 'returning_to_hive';
  } else {
    bee.state = 'searching';
  }

  const returnedToHive = shouldReturnForNight || hitCarryThreshold;

  return {
    nectar,
    reproduction,
    pollenPickup,
    returnedToHive,
  };
}

/**
 * Resolves a completed hive deposit and any triggered bee reproduction
 * attempts (DESIGN.md §7.4, §9).
 *
 * Note on counter ownership: world.dailyEvents.beeBirths and hive.dailyBirths
 * are incremented by the simulation core when pending bee births are applied
 * in stage 7, keeping getEffectiveHivePopulation and getEffectiveHiveDailyBirths
 * exact without double counting. Ecology increments bee.offspringCount and
 * world.dailyEvents.beeReproductionLimitFailures.
 */
export function resolveHiveDeposit(
  bee: Bee,
  hive: Hive,
  ctx: EcologyStepContext,
  genetics: EcologyGeneticsProvider,
  isNightReturn = false,
): HiveDepositResolutionResult {
  const depositedNectar = bee.carriedNectar;
  if (depositedNectar > 0) {
    bee.depositedNectarCredit += depositedNectar;
    hive.totalDepositedNectar += depositedNectar;
    bee.carriedNectar = 0;
  }

  const cost = ctx.config.reproduction.beeReproductionCost;
  const probability = ctx.config.reproduction.beeReproductionProbability;
  const maxBeesPerHive = ctx.config.population.maxBeesPerHive;
  const maxDailyBirthsPerHive = ctx.config.population.maxDailyBirthsPerHive;

  let reproductionAttempts = 0;
  let birthsQueued = 0;
  let limitFailures = 0;

  while (bee.depositedNectarCredit + FLOAT_EPSILON >= cost) {
    // Credit is always consumed for every attempt regardless of outcome (DESIGN.md §9).
    bee.depositedNectarCredit = Math.max(0, bee.depositedNectarCredit - cost);
    reproductionAttempts += 1;

    if (!ctx.rng.nextBool(probability)) {
      continue;
    }

    const effectivePopulation = ctx.getEffectiveHivePopulation(hive.id);
    const effectiveDailyBirths = ctx.getEffectiveHiveDailyBirths(hive.id);
    const limitsPermitBirth =
      effectivePopulation < maxBeesPerHive &&
      effectiveDailyBirths < maxDailyBirthsPerHive;

    if (!limitsPermitBirth) {
      ctx.world.dailyEvents.beeReproductionLimitFailures += 1;
      limitFailures += 1;
      continue;
    }

    const offspringGenome = genetics.createBeeOffspringGenome(
      bee.genome,
      ctx.rng,
      ctx.config,
    );
    const queued = ctx.queueBeeBirth(hive.id, offspringGenome);

    if (queued) {
      bee.offspringCount += 1;
      birthsQueued += 1;
    } else {
      ctx.world.dailyEvents.beeReproductionLimitFailures += 1;
      limitFailures += 1;
    }
  }

  // Enter resting_in_hive on night returns or nocturnal deposits when quota is met / post-midnight;
  // otherwise resume foraging immediately.
  const { clock } = ctx.world;
  const shouldRestInHive =
    isNightReturn ||
    (clock.isDark &&
      (clock.isPostMidnightNight ||
        hasMetDailySurvivalQuota(bee, ctx.config)));

  bee.state = shouldRestInHive ? 'resting_in_hive' : 'searching';
  bee.targetFlowerId = null;
  bee.exploreTarget = null;
  bee.handlingRemaining = 0;

  return {
    depositedNectar,
    reproductionAttempts,
    birthsQueued,
    limitFailures,
    remainingCredit: bee.depositedNectarCredit,
  };
}
