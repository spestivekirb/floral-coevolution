import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import type {
  BeeGenome,
  FlowerGenome,
  SimulationConfig,
  SimulationSnapshot,
  StatisticsSnapshot,
} from '../../../src/shared/types.ts';
import type {
  AnalyticsProvider,
  GeneticsProvider,
  SeededRng,
} from '../../../src/simulation/core/index.ts';

/**
 * Valid 20-point flower genome fixture:
 * petalSize (5) + corollaDepth (5) + corollaWidth (6) + 2 * nectarProduction (2) = 20.
 */
export function makeValidFlowerGenome(
  overrides: Partial<FlowerGenome> = {},
): FlowerGenome {
  return {
    color: { r: 200, g: 100, b: 50 },
    petalSize: 5,
    corollaDepth: 5,
    corollaWidth: 6,
    nectarProduction: 2,
    reproductiveInvestment: 0.5,
    ...overrides,
  };
}

/**
 * Valid 20-point bee genome fixture:
 * proboscisLength (5) + bodyWidth (5) + flightSpeed (5) + detectionRadius (5) = 20.
 */
export function makeValidBeeGenome(
  overrides: Partial<BeeGenome> = {},
): BeeGenome {
  return {
    preferredColor: { r: 200, g: 100, b: 50 },
    colorSelectivity: 0.3,
    proboscisLength: 5,
    bodyWidth: 5,
    flightSpeed: 5,
    detectionRadius: 5,
    ...overrides,
  };
}

/**
 * Deterministic test GeneticsProvider producing diverse, valid 20-point genomes
 * across patches and hives without implementing real evolutionary mutation rules.
 */
export function createTestGeneticsProvider(
  fixedPetalSize?: number,
): GeneticsProvider {
  const flowerProfiles: ReadonlyArray<
    Pick<
      FlowerGenome,
      'petalSize' | 'corollaDepth' | 'corollaWidth' | 'nectarProduction'
    >
  > = [
    { petalSize: 5, corollaDepth: 5, corollaWidth: 6, nectarProduction: 2 },
    { petalSize: 8, corollaDepth: 4, corollaWidth: 4, nectarProduction: 2 },
    { petalSize: 3, corollaDepth: 6, corollaWidth: 5, nectarProduction: 3 },
    { petalSize: 10, corollaDepth: 4, corollaWidth: 4, nectarProduction: 1 },
  ];

  return {
    generateFlowerGenome(
      rng: SeededRng,
      _config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): FlowerGenome {
      const profile =
        fixedPetalSize !== undefined
          ? {
              petalSize: fixedPetalSize,
              corollaDepth: Math.max(1, Math.floor((18 - fixedPetalSize) / 2)),
              corollaWidth:
                18 -
                fixedPetalSize -
                Math.max(1, Math.floor((18 - fixedPetalSize) / 2)),
              nectarProduction: 1,
            }
          : rng.pick(flowerProfiles);
      return {
        color: {
          r: rng.nextInt(0, 255),
          g: rng.nextInt(0, 255),
          b: rng.nextInt(0, 255),
        },
        ...profile,
        reproductiveInvestment: rng.nextFloat(0, 1),
      };
    },
    generateFounderBeeGenome(
      rng: SeededRng,
      _config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): BeeGenome {
      return {
        preferredColor: {
          r: rng.nextInt(0, 255),
          g: rng.nextInt(0, 255),
          b: rng.nextInt(0, 255),
        },
        colorSelectivity: rng.nextFloat(0, 0.6),
        proboscisLength: 5,
        bodyWidth: 5,
        flightSpeed: 5,
        detectionRadius: 5,
      };
    },
    generateInitialWorkerGenome(
      founderGenome: BeeGenome,
      rng: SeededRng,
      _config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
    ): BeeGenome {
      const delta = rng.nextInt(-1, 1);
      return {
        preferredColor: { ...founderGenome.preferredColor },
        colorSelectivity: founderGenome.colorSelectivity,
        proboscisLength: founderGenome.proboscisLength + delta,
        bodyWidth: founderGenome.bodyWidth - delta,
        flightSpeed: founderGenome.flightSpeed,
        detectionRadius: founderGenome.detectionRadius,
      };
    },
  };
}

/**
 * Minimal AnalyticsProvider fixture that records population counts and event
 * counters from read-only SimulationSnapshots for core engine lifecycle tests.
 */
export function createTestAnalyticsProvider(): AnalyticsProvider {
  return {
    computeStatisticsSnapshot(
      snapshot: SimulationSnapshot,
      dayNumber: number,
    ): StatisticsSnapshot {
      const hives = Array.from(snapshot.hives.values()).map((hive) => {
        let population = 0;
        for (const bee of snapshot.bees.values()) {
          if (bee.hiveId === hive.id) {
            population += 1;
          }
        }
        return Object.freeze({
          hiveId: hive.id,
          population,
          dailyBirths: hive.dailyBirths,
          dailyDeaths: hive.dailyDeaths,
          totalDepositedNectar: hive.totalDepositedNectar,
          traits: null,
          preferredColorDistribution: Object.freeze([]),
        });
      });

      return Object.freeze({
        day: dayNumber,
        elapsedTime: snapshot.clock.elapsedTime,
        flowerPopulation: snapshot.flowers.size,
        beePopulation: snapshot.bees.size,
        flowerTraits: null,
        beeTraits: null,
        flowerColorDistribution: Object.freeze([]),
        beePreferredColorDistribution: Object.freeze([]),
        hives: Object.freeze(hives),
        events: Object.freeze({ ...snapshot.dailyEvents }),
      });
    },
  };
}
