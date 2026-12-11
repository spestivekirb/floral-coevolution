export {
  calculateFlowerAttractionScore,
  calculateFlowerSelectionProbabilities,
  detectEligibleFlowers,
  isFlowerEligible,
  pickExplorationTarget,
  selectTargetFlower,
  type FlowerAttractionEntry,
  type FlowerSelectionProbabilityEntry,
} from './foraging.ts';

export {
  canCompleteCurrentHandlingBeforeDarkness,
  canCompleteVisitBeforeDarkness,
  estimateReturnTime,
  hasMetDailyCollectionRestTarget,
  hasMetDailySurvivalQuota,
  shouldBeginPredictiveNightReturn,
} from './nocturnal.ts';

export {
  updateAllBeesBehaviorAndMovement,
  updateBeeBehaviorAndMovement,
  type SingleBeeStepOutcome,
} from './beeStateMachine.ts';
