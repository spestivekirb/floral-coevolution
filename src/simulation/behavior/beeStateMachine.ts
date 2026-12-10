import {
  getTimeUntilDarkness,
  getWorldFlightSpeed,
} from '../../shared/math.ts';
import type { Bee, Flower, Hive } from '../../shared/types.ts';
import type {
  BeeMovementStepOutput,
  ColorSimilarityFn,
  CompletedFlowerVisit,
  CompletedHiveDeposit,
  EcologyStepContext,
} from '../ecology/contracts.ts';
import {
  detectEligibleFlowers,
  pickExplorationTarget,
  selectTargetFlower,
} from './foraging.ts';
import {
  canCompleteCurrentHandlingBeforeDarkness,
  canCompleteVisitBeforeDarkness,
  estimateReturnTime,
  hasMetDailySurvivalQuota,
  shouldBeginPredictiveNightReturn,
} from './nocturnal.ts';

/**
 * Tolerance used when checking whether flower handling has completed so
 * accumulated IEEE-754 subtractions of fixedTimestep (e.g., 1.0 - 20 * 0.05)
 * never require an extra simulation step.
 */
const HANDLING_EPSILON = 1e-9;

/** Outcome produced by advancing a single bee's FSM during stage 4. */
export interface SingleBeeStepOutcome {
  readonly completedVisit?: CompletedFlowerVisit;
  readonly completedDeposit?: CompletedHiveDeposit;
}

function resetTargetToSearching(bee: Bee): void {
  bee.targetFlowerId = null;
  bee.handlingRemaining = 0;
  bee.exploreTarget = null;
  bee.state = 'searching';
}

function beginHandlingFlower(
  bee: Bee,
  flower: Flower,
  ctx: EcologyStepContext,
): SingleBeeStepOutcome {
  bee.state = 'handling_flower';
  const duration = ctx.config.behavior.flowerHandlingDuration;

  if (duration <= HANDLING_EPSILON) {
    bee.handlingRemaining = 0;
    return { completedVisit: { bee, flower } };
  }

  bee.handlingRemaining = duration;
  return {};
}

function moveBeeTowardsFlower(
  bee: Bee,
  flower: Flower,
  maxStepDistance: number,
  ctx: EcologyStepContext,
): SingleBeeStepOutcome {
  const moved = ctx.moveTowards(bee.position, flower.position, maxStepDistance);
  bee.position = moved.position;
  if (Number.isFinite(moved.heading)) {
    bee.heading = moved.heading;
  }

  if (moved.arrived) {
    return beginHandlingFlower(bee, flower, ctx);
  }

  return {};
}

function moveBeeTowardsHive(
  bee: Bee,
  hive: Hive,
  maxStepDistance: number,
  ctx: EcologyStepContext,
  isNightReturn: boolean,
): SingleBeeStepOutcome {
  bee.targetFlowerId = null;
  bee.exploreTarget = null;
  bee.handlingRemaining = 0;

  const moved = ctx.moveTowards(bee.position, hive.position, maxStepDistance);
  bee.position = moved.position;
  if (Number.isFinite(moved.heading)) {
    bee.heading = moved.heading;
  }

  if (moved.arrived) {
    bee.state = 'depositing';
    return { completedDeposit: { bee, hive, isNightReturn } };
  }

  return {};
}

function transitionToNightReturn(
  bee: Bee,
  hive: Hive | undefined,
  maxStepDistance: number,
  ctx: EcologyStepContext,
): SingleBeeStepOutcome {
  bee.targetFlowerId = null;
  bee.exploreTarget = null;
  bee.handlingRemaining = 0;

  if (hive === undefined) {
    resetTargetToSearching(bee);
    return {};
  }

  bee.state = 'returning_to_hive_for_night';
  return moveBeeTowardsHive(bee, hive, maxStepDistance, ctx, true);
}

/**
 * Advances a single living bee through its explicit 7-state behaviour FSM
 * for one fixed simulation timestep (DESIGN.md §6, ARCHITECTURE.md §5.4 & §7.4,
 * and V1 Nocturnal Behaviour Refinement §5–§12):
 *
 *   searching -> travelling_to_flower -> handling_flower
 *       ^                                      |
 *       |                                      v (threshold / predictive / night)
 *   depositing <--------- returning_to_hive / returning_to_hive_for_night
 *       |
 *       v (night return or nocturnal deposit)
 *   resting_in_hive (inactive until sunrise)
 *
 * Returning bees never scan for or divert to flowers before depositing.
 */
export function updateBeeBehaviorAndMovement(
  bee: Bee,
  ctx: EcologyStepContext,
  calculateColorSimilarity: ColorSimilarityFn,
): SingleBeeStepOutcome {
  const { clock } = ctx.world;

  // Resting bees remain completely inactive inside their hive until sunrise.
  if (bee.state === 'resting_in_hive') {
    return {};
  }

  const maxStepDistance =
    getWorldFlightSpeed(bee.genome.flightSpeed, ctx.config) *
    ctx.config.time.fixedTimestep;
  const hive = ctx.world.hives.get(bee.hiveId);

  // Post-midnight cutoff (§11): NO foraging is permitted for ANY bee (including exempt newborns).
  if (clock.isPostMidnightNight) {
    if (bee.state === 'depositing') {
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;
      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }
      return { completedDeposit: { bee, hive, isNightReturn: true } };
    }
    return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
  }

  // Pre-midnight darkness (§7): quota-satisfied bees must return to their hive for the night.
  const quotaMet = hasMetDailySurvivalQuota(bee, ctx.config);
  if (
    clock.isDark &&
    quotaMet &&
    bee.state !== 'returning_to_hive_for_night' &&
    bee.state !== 'depositing'
  ) {
    return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
  }

  switch (bee.state) {
    case 'searching': {
      const applyPredictive =
        !clock.isDark &&
        quotaMet &&
        hive !== undefined &&
        ctx.config.time.nightDuration > 0;

      if (
        applyPredictive &&
        shouldBeginPredictiveNightReturn(bee, hive, clock, ctx.config)
      ) {
        return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
      }

      const eligibleFlowers = detectEligibleFlowers(
        bee,
        ctx,
        calculateColorSimilarity,
      );

      let candidateFlowers = eligibleFlowers;
      if (applyPredictive && eligibleFlowers.length > 0) {
        candidateFlowers = eligibleFlowers.filter((flower) =>
          canCompleteVisitBeforeDarkness(bee, flower, hive, clock, ctx.config),
        );
        if (candidateFlowers.length === 0) {
          return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
        }
      }

      const selectedFlower = selectTargetFlower(
        bee,
        candidateFlowers,
        calculateColorSimilarity,
        ctx.rng,
        ctx.config,
      );

      if (selectedFlower !== null) {
        bee.targetFlowerId = selectedFlower.id;
        bee.exploreTarget = null;
        bee.handlingRemaining = 0;
        bee.state = 'travelling_to_flower';
        return moveBeeTowardsFlower(bee, selectedFlower, maxStepDistance, ctx);
      }

      // No eligible flowers detected: verify whether quota-satisfied exploration can still return in time.
      if (applyPredictive) {
        const dt = ctx.config.time.fixedTimestep;
        const timeUntilDarkness = getTimeUntilDarkness(
          clock.timeOfDay,
          ctx.config,
        );
        const currentReturnTime = estimateReturnTime(
          bee.position,
          hive.position,
          bee.genome.flightSpeed,
          ctx.config,
        );
        if (
          currentReturnTime +
            ctx.config.behavior.flowerHandlingDuration +
            dt >
          timeUntilDarkness + HANDLING_EPSILON
        ) {
          return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
        }
      }

      if (bee.exploreTarget === null) {
        bee.exploreTarget = pickExplorationTarget(ctx.rng, ctx.config);
      }

      const moved = ctx.moveTowards(
        bee.position,
        bee.exploreTarget,
        maxStepDistance,
      );

      if (applyPredictive) {
        const dt = ctx.config.time.fixedTimestep;
        const timeUntilDarkness = getTimeUntilDarkness(
          clock.timeOfDay,
          ctx.config,
        );
        const nextReturnTime = estimateReturnTime(
          moved.position,
          hive.position,
          bee.genome.flightSpeed,
          ctx.config,
        );
        if (nextReturnTime + dt + HANDLING_EPSILON >= timeUntilDarkness - dt) {
          return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
        }
      }

      bee.position = moved.position;
      if (Number.isFinite(moved.heading)) {
        bee.heading = moved.heading;
      }
      if (moved.arrived) {
        bee.exploreTarget = null;
      }

      return {};
    }

    case 'travelling_to_flower': {
      const targetFlower =
        bee.targetFlowerId !== null
          ? ctx.world.flowers.get(bee.targetFlowerId)
          : undefined;

      if (targetFlower === undefined) {
        // Dead target recovery (DESIGN.md §6.2, SIM-23).
        resetTargetToSearching(bee);
        return {};
      }

      if (
        !clock.isDark &&
        quotaMet &&
        hive !== undefined &&
        !canCompleteVisitBeforeDarkness(
          bee,
          targetFlower,
          hive,
          clock,
          ctx.config,
        )
      ) {
        return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
      }

      return moveBeeTowardsFlower(bee, targetFlower, maxStepDistance, ctx);
    }

    case 'handling_flower': {
      const targetFlower =
        bee.targetFlowerId !== null
          ? ctx.world.flowers.get(bee.targetFlowerId)
          : undefined;

      if (targetFlower === undefined) {
        // Target flower died while being handled.
        resetTargetToSearching(bee);
        return {};
      }

      bee.handlingRemaining = Math.max(
        0,
        bee.handlingRemaining - ctx.config.time.fixedTimestep,
      );

      if (bee.handlingRemaining <= HANDLING_EPSILON) {
        bee.handlingRemaining = 0;
        return { completedVisit: { bee, flower: targetFlower } };
      }

      // Abort unfinished handling if a quota-satisfied bee can no longer make it back by darkness.
      if (
        !clock.isDark &&
        quotaMet &&
        hive !== undefined &&
        !canCompleteCurrentHandlingBeforeDarkness(
          bee,
          targetFlower,
          hive,
          clock,
          ctx.config,
        )
      ) {
        return transitionToNightReturn(bee, hive, maxStepDistance, ctx);
      }

      return {};
    }

    case 'returning_to_hive': {
      // Returning bees must fly directly to their assigned hive and never divert to flowers.
      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }

      return moveBeeTowardsHive(bee, hive, maxStepDistance, ctx, false);
    }

    case 'returning_to_hive_for_night': {
      // Night-returning bees must fly directly to their assigned hive and never divert to flowers.
      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }

      return moveBeeTowardsHive(bee, hive, maxStepDistance, ctx, true);
    }

    case 'depositing': {
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;

      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }

      return { completedDeposit: { bee, hive, isNightReturn: false } };
    }
  }
}

/**
 * Executes stage 4 across all living bees in deterministic iteration order,
 * collecting completed flower visits (stage 5) and hive deposits (stage 6).
 */
export function updateAllBeesBehaviorAndMovement(
  ctx: EcologyStepContext,
  calculateColorSimilarity: ColorSimilarityFn,
): BeeMovementStepOutput {
  const completedVisits: CompletedFlowerVisit[] = [];
  const completedDeposits: CompletedHiveDeposit[] = [];

  const livingBees = Array.from(ctx.world.bees.values());
  for (const bee of livingBees) {
    if (!ctx.world.bees.has(bee.id)) {
      continue;
    }

    const outcome = updateBeeBehaviorAndMovement(
      bee,
      ctx,
      calculateColorSimilarity,
    );
    if (outcome.completedVisit !== undefined) {
      completedVisits.push(outcome.completedVisit);
    }
    if (outcome.completedDeposit !== undefined) {
      completedDeposits.push(outcome.completedDeposit);
    }
  }

  return {
    completedVisits,
    completedDeposits,
  };
}
