/**
 * Public entry point for the simulation core subsystem.
 */

export type {
  AnalyticsProvider,
  BeeDeathReason,
  EcologyStepDelegate,
  GeneticsProvider,
  MoveTowardsResult,
  SimulationEngineDependencies,
  SimulationStepContext,
  WorldSetupHelpers,
} from './contracts.ts';
export type { SimulationEngine, SimulationEngineOptions } from './engine.ts';
export { createSeededRng, type SeededRng } from './rng.ts';
export {
  createSimulationEngine,
  DEFAULT_SIMULATION_SEED,
  FloralSimulationEngine,
} from './simulationEngine.ts';
export {
  findFlowerOffspringPosition,
  FlowerSpatialIndex,
  getMinimumFlowerSpacing,
  isFlowerPositionValid,
  moveTowards,
  queryFlowersInRadius,
  type FlowerFootprintLike,
  type HiveFootprintLike,
} from './spatial.ts';
