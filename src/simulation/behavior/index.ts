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
  updateAllBeesBehaviorAndMovement,
  updateBeeBehaviorAndMovement,
  type SingleBeeStepOutcome,
} from './beeStateMachine.ts';
