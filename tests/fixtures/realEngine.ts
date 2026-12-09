/**
 * Helper that constructs a real production SimulationEngine with all real
 * simulation subsystems wired (genetics, behaviour/ecology, analytics) and
 * zero mocked biological logic (TEST_PLAN.md §11).
 */
import * as analytics from '../../src/simulation/analytics/index.ts';
import {
  createSimulationEngine,
  type SimulationEngine,
  type SimulationEngineDependencies,
  type SimulationEngineOptions,
} from '../../src/simulation/core/index.ts';
import { createEcologyStepDelegate } from '../../src/simulation/ecology/index.ts';
import * as genetics from '../../src/simulation/genetics/index.ts';

export interface RealEngineOptions extends SimulationEngineOptions {
  readonly createRng?: SimulationEngineDependencies['createRng'];
  readonly setupWorld?: SimulationEngineDependencies['setupWorld'];
}

/**
 * Creates a real SimulationEngine backed by production genetics, ecology,
 * behaviour, spatial indexing, and analytics implementations.
 */
export function createRealEngine(options: RealEngineOptions = {}): SimulationEngine {
  const { createRng, setupWorld, ...engineOptions } = options;
  return createSimulationEngine(
    {
      genetics,
      ecology: createEcologyStepDelegate(genetics),
      analytics: {
        computeStatisticsSnapshot: analytics.computeStatisticsSnapshot,
      },
      ...(createRng !== undefined ? { createRng } : {}),
      ...(setupWorld !== undefined ? { setupWorld } : {}),
    },
    engineOptions,
  );
}
