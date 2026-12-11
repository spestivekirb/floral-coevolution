import type {
  Bee,
  DailyEventCounters,
  DerivedSimulationConfig,
  EntityId,
  Flower,
} from '../../shared/types.ts';
import type { EcologyStepContext } from './contracts.ts';

/**
 * Floating-point safety epsilon for lifespan and daily threshold comparisons
 * so exact boundary steps (e.g., 360.0s or 600.0s) are never missed due to
 * binary floating-point subtraction rounding.
 */
export const LIFESPAN_EPSILON = 1e-9;

/** Returns true when a flower has reached or exceeded its maximum lifespan. */
export function isFlowerLifespanExpired(
  flower: Pick<Flower, 'age'>,
  derivedConfig: Pick<DerivedSimulationConfig, 'flowerLifespanSeconds'>,
): boolean {
  return flower.age + LIFESPAN_EPSILON >= derivedConfig.flowerLifespanSeconds;
}

/** Returns true when a bee has reached or exceeded its maximum lifespan. */
export function isBeeLifespanExpired(
  bee: Pick<Bee, 'age'>,
  derivedConfig: Pick<DerivedSimulationConfig, 'beeMaxLifespanSeconds'>,
): boolean {
  return bee.age + LIFESPAN_EPSILON >= derivedConfig.beeMaxLifespanSeconds;
}

/**
 * Stage 2 of the simulation execution model (DESIGN.md §10.1–§10.2,
 * ARCHITECTURE.md §7.4): removes flowers and bees whose age has reached their
 * configured maximum lifespan independently of daily boundaries.
 */
export function processExpiredLifespans(ctx: EcologyStepContext): void {
  const expiredFlowerIds: EntityId[] = [];
  for (const flower of ctx.world.flowers.values()) {
    if (isFlowerLifespanExpired(flower, ctx.derivedConfig)) {
      expiredFlowerIds.push(flower.id);
    }
  }
  for (const flowerId of expiredFlowerIds) {
    ctx.removeFlowerNow(flowerId);
  }

  const expiredBeeIds: EntityId[] = [];
  for (const bee of ctx.world.bees.values()) {
    if (isBeeLifespanExpired(bee, ctx.derivedConfig)) {
      expiredBeeIds.push(bee.id);
    }
  }
  for (const beeId of expiredBeeIds) {
    ctx.removeBeeNow(beeId, 'lifespan');
  }
}

/** Zeroes all per-day biological event counters in place. */
export function resetDailyEventCounters(dailyEvents: DailyEventCounters): void {
  dailyEvents.flowerBirths = 0;
  dailyEvents.flowerDeaths = 0;
  dailyEvents.beeBirths = 0;
  dailyEvents.beeDeaths = 0;
  dailyEvents.beeStarvationDeaths = 0;
  dailyEvents.totalNectarCollected = 0;
  dailyEvents.successfulNectarExtractions = 0;
  dailyEvents.failedNectarExtractions = 0;
  dailyEvents.successfulPollinations = 0;
  dailyEvents.flowerReproductionSpaceFailures = 0;
  dailyEvents.beeReproductionLimitFailures = 0;
}

/**
 * Stage 3 of the simulation execution model at midnight (DESIGN.md §10.3,
 * ARCHITECTURE.md §7.5, V1 Refinement §10–§11):
 *
 *   1. Evaluate bee daily nectar survival requirements (exempting newborns on
 *      their partial birth day and clearing the exemption for future days).
 *   2. Remove starving bees via ctx.removeBeeNow(id, 'starvation').
 *   3. Invoke captureDailySnapshot() BEFORE resetting daily counters so
 *      completed-day statistics include starvation deaths and all daily events.
 *   4. Reset surviving bees' dailyNectarCollected to 0 and clear pollenMemory,
 *      lastVisitedFlowerId, and visitedFlowerIdsToday (retaining carriedNectar
 *      and depositedNectarCredit).
 *   5. Enforce post-midnight return for all surviving bees outside their hives
 *      (any surviving bee not in 'resting_in_hive' transitions to
 *      'returning_to_hive_for_night' so resetting dailyNectarCollected = 0
 *      never causes post-midnight foraging).
 *   6. Restore living flowers' remainingNectarVisits to dailyNectarVisitsPerFlower.
 *   7. Reset hive dailyBirths/dailyDeaths and world.dailyEvents counters to 0.
 *
 * Surviving bees retain carriedNectar and depositedNectarCredit across days.
 * Hives retain totalDepositedNectar and persist even when empty.
 */
export function processDailyBoundary(
  ctx: EcologyStepContext,
  captureDailySnapshot: () => void,
): void {
  const minDailyNectar = ctx.config.lifespan.beeMinDailyNectar;
  const starvingBeeIds: EntityId[] = [];

  // 1. Evaluate daily bee survival requirements
  for (const bee of ctx.world.bees.values()) {
    if (bee.exemptFromDailySurvival) {
      // Newborn is exempt on its partial birth day; subject to survival on future days.
      bee.exemptFromDailySurvival = false;
      continue;
    }

    if (bee.dailyNectarCollected + LIFESPAN_EPSILON < minDailyNectar) {
      starvingBeeIds.push(bee.id);
    }
  }

  // 2. Remove starving bees before capturing completed-day statistics
  for (const beeId of starvingBeeIds) {
    ctx.removeBeeNow(beeId, 'starvation');
  }

  // 3. Capture completed-day snapshot before resetting daily counters
  captureDailySnapshot();

  // 4 & 5. Reset daily nectar collection, clear pollen memory and completed
  // daily flower visit history, and enforce post-midnight return for all
  // surviving bees outside their hives.
  // (carriedNectar, depositedNectarCredit, and lifetimeNectarCollected are preserved)
  const enforcePostMidnightReturn = ctx.world.clock.isPostMidnightNight;
  for (const bee of ctx.world.bees.values()) {
    bee.dailyNectarCollected = 0;
    bee.pollenMemory = null;
    bee.lastVisitedFlowerId = null;
    bee.visitedFlowerIdsToday.clear();

    if (enforcePostMidnightReturn && bee.state !== 'resting_in_hive') {
      bee.state = 'returning_to_hive_for_night';
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;
    }
  }

  // 6. Restore daily flower nectar availability
  const dailyVisits = ctx.config.nectar.dailyNectarVisitsPerFlower;
  for (const flower of ctx.world.flowers.values()) {
    flower.remainingNectarVisits = dailyVisits;
  }

  // 7. Reset hive daily counters and world daily event counters
  for (const hive of ctx.world.hives.values()) {
    hive.dailyBirths = 0;
    hive.dailyDeaths = 0;
  }
  resetDailyEventCounters(ctx.world.dailyEvents);
}

/**
 * Sunrise transition executed at lighting day start (`stepOfDay === 0`)
 * without resetting biological daily counters (which reset at midnight):
 *   - All bees in `'resting_in_hive'` wake up and transition to `'searching'`.
 *   - All bees still in `'returning_to_hive_for_night'` transition to
 *     `'returning_to_hive'` so they complete their return and deposition before
 *     resuming daytime foraging rather than going back to sleep.
 */
export function processSunrise(ctx: EcologyStepContext): void {
  for (const bee of ctx.world.bees.values()) {
    if (bee.state === 'resting_in_hive') {
      bee.state = 'searching';
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;
    } else if (bee.state === 'returning_to_hive_for_night') {
      bee.state = 'returning_to_hive';
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;
    }
  }
}
