import { getWorldFlightSpeed } from '../../shared/math.ts';
import type { Bee, Flower } from '../../shared/types.ts';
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

/**
 * Advances a single living bee through its explicit 5-state behaviour FSM
 * for one fixed simulation timestep (DESIGN.md §6, ARCHITECTURE.md §5.4 & §7.4):
 *
 *   searching -> travelling_to_flower -> handling_flower
 *       ^                                      |
 *       |                                      v (if carriedNectar >= threshold)
 *   depositing <----------------------- returning_to_hive
 *
 * Returning bees never scan for or divert to flowers before depositing.
 */
export function updateBeeBehaviorAndMovement(
  bee: Bee,
  ctx: EcologyStepContext,
  calculateColorSimilarity: ColorSimilarityFn,
): SingleBeeStepOutcome {
  const maxStepDistance =
    getWorldFlightSpeed(bee.genome.flightSpeed, ctx.config) *
    ctx.config.time.fixedTimestep;

  switch (bee.state) {
    case 'searching': {
      const eligibleFlowers = detectEligibleFlowers(
        bee,
        ctx,
        calculateColorSimilarity,
      );
      const selectedFlower = selectTargetFlower(
        bee,
        eligibleFlowers,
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

      // No eligible flowers detected: explore within field boundaries while scanning each step.
      if (bee.exploreTarget === null) {
        bee.exploreTarget = pickExplorationTarget(ctx.rng, ctx.config);
      }

      const moved = ctx.moveTowards(
        bee.position,
        bee.exploreTarget,
        maxStepDistance,
      );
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

      return {};
    }

    case 'returning_to_hive': {
      // Returning bees must fly directly to their assigned hive and never divert to flowers.
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;

      const hive = ctx.world.hives.get(bee.hiveId);
      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }

      const moved = ctx.moveTowards(
        bee.position,
        hive.position,
        maxStepDistance,
      );
      bee.position = moved.position;
      if (Number.isFinite(moved.heading)) {
        bee.heading = moved.heading;
      }

      if (moved.arrived) {
        bee.state = 'depositing';
        return { completedDeposit: { bee, hive } };
      }

      return {};
    }

    case 'depositing': {
      bee.targetFlowerId = null;
      bee.exploreTarget = null;
      bee.handlingRemaining = 0;

      const hive = ctx.world.hives.get(bee.hiveId);
      if (hive === undefined) {
        resetTargetToSearching(bee);
        return {};
      }

      return { completedDeposit: { bee, hive } };
    }

    case 'returning_to_hive_for_night':
    case 'resting_in_hive': {
      // Minimal exhaustiveness stub; full nocturnal behaviour implemented in Stage B.
      return {};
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
