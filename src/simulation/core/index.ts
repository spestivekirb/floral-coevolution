/**
 * Public entry point for the simulation core subsystem.
 *
 * Wires the production genetics, ecology, and analytics subsystems into
 * `createSimulationEngine` by default while preserving full dependency
 * injection overrides for isolated unit and integration testing.
 */

import { computeStatisticsSnapshot } from '../analytics/index.ts';
import { createEcologyStepDelegate } from '../ecology/index.ts';
import {
  calculateColorSimilarity,
  calculateFlowerGeneticCompatibility,
  createBeeOffspringGenome,
  createFlowerOffspringGenome,
  generateFlowerGenome,
  generateFounderBeeGenome,
  generateInitialWorkerGenome,
} from '../genetics/index.ts';
import type {
  AnalyticsProvider,
  GeneticsProvider,
  SimulationEngineDependencies,
} from './contracts.ts';
import type { SimulationEngine, SimulationEngineOptions } from './engine.ts';
import { FloralSimulationEngine } from './simulationEngine.ts';

const DEFAULT_PRODUCTION_GENETICS: GeneticsProvider = {
  generateFlowerGenome,
  generateFounderBeeGenome,
  generateInitialWorkerGenome,
};

const DEFAULT_PRODUCTION_ECOLOGY = createEcologyStepDelegate({
  calculateColorSimilarity,
  calculateFlowerGeneticCompatibility,
  createFlowerOffspringGenome,
  createBeeOffspringGenome,
});

const DEFAULT_PRODUCTION_ANALYTICS: AnalyticsProvider = {
  computeStatisticsSnapshot,
};

/**
 * Creates a `FloralSimulationEngine` wired with production genetics, ecology,
 * and analytics subsystems by default. Any field provided in `deps` overrides
 * its corresponding default.
 */
export function createSimulationEngine(
  deps: SimulationEngineDependencies = {},
  initialOptions?: SimulationEngineOptions,
): SimulationEngine {
  return new FloralSimulationEngine(
    {
      ...deps,
      genetics: deps.genetics ?? DEFAULT_PRODUCTION_GENETICS,
      ecology: deps.ecology ?? DEFAULT_PRODUCTION_ECOLOGY,
      analytics: deps.analytics ?? DEFAULT_PRODUCTION_ANALYTICS,
    },
    initialOptions,
  );
}

export type {
  BeeBirthQueueOutcome,
  FlowerBirthQueueOutcome,
  PopulationCaps,
} from '../../shared/types.ts';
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
