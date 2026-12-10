import { updateAllBeesBehaviorAndMovement } from '../behavior/index.ts';
import type {
  EcologyGeneticsProvider,
  EcologyStepContext,
  EcologyStepDelegate,
} from './contracts.ts';
import { resolveFlowerVisit, resolveHiveDeposit } from './interactions.ts';
import {
  processDailyBoundary,
  processExpiredLifespans,
  processSunrise,
} from './lifecycle.ts';

/**
 * Creates the EcologyStepDelegate consumed by the simulation core to execute
 * stages 2 (lifespans), 3 (daily boundaries), and 4–6 (bee behaviour, flower
 * visits, and hive deposits) of each fixed simulation step.
 */
export function createEcologyStepDelegate(
  genetics: EcologyGeneticsProvider,
): EcologyStepDelegate {
  return {
    processExpiredLifespans(ctx: EcologyStepContext): void {
      processExpiredLifespans(ctx);
    },

    processDailyBoundary(
      ctx: EcologyStepContext,
      captureDailySnapshot: () => void,
    ): void {
      processDailyBoundary(ctx, captureDailySnapshot);
    },

    processSunrise(ctx: EcologyStepContext): void {
      processSunrise(ctx);
    },

    updateBeesAndInteractions(ctx: EcologyStepContext): void {
      // Stage 4: Update bee behaviour FSM and movement
      const { completedVisits, completedDeposits } =
        updateAllBeesBehaviorAndMovement(ctx, genetics.calculateColorSimilarity);

      // Stage 5: Resolve completed flower visits
      for (const { bee, flower } of completedVisits) {
        if (!ctx.world.bees.has(bee.id) || !ctx.world.flowers.has(flower.id)) {
          continue;
        }
        resolveFlowerVisit(bee, flower, ctx, genetics);
      }

      // Stage 6: Resolve completed hive deposits and bee reproduction
      for (const { bee, hive, isNightReturn } of completedDeposits) {
        if (!ctx.world.bees.has(bee.id) || !ctx.world.hives.has(hive.id)) {
          continue;
        }
        resolveHiveDeposit(bee, hive, ctx, genetics, isNightReturn);
      }
    },
  };
}

export type {
  BeeDeathReason,
  BeeMovementStepOutput,
  ColorSimilarityFn,
  CompletedFlowerVisit,
  CompletedHiveDeposit,
  EcologyGeneticsProvider,
  EcologyStepContext,
  EcologyStepDelegate,
  MoveTowardsResult,
} from './contracts.ts';

export {
  calculateDepthCompatibility,
  calculateFlowerReproductionProbability,
  calculateNectarExtractionProbability,
  calculatePollenPickupProbability,
  calculateWidthCompatibility,
} from './compatibility.ts';

export {
  attemptFlowerReproduction,
  attemptNectarExtraction,
  attemptPollenPickup,
  resolveFlowerVisit,
  resolveHiveDeposit,
  type FlowerReproductionResult,
  type FlowerVisitResolutionResult,
  type HiveDepositResolutionResult,
  type NectarExtractionResult,
  type PollenPickupResult,
} from './interactions.ts';

export {
  isBeeLifespanExpired,
  isFlowerLifespanExpired,
  LIFESPAN_EPSILON,
  processDailyBoundary,
  processExpiredLifespans,
  processSunrise,
  resetDailyEventCounters,
} from './lifecycle.ts';
