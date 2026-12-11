/**
 * Canonical biological state projection and determinism comparison helpers
 * matching TEST_PLAN.md §11 (INT-08, INT-09, INT-11).
 */
import type {
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
  SimulationSnapshot,
  StatisticsSnapshot,
} from '../../src/shared/types.ts';

export interface CanonicalSimulationState {
  readonly seed: string | number;
  readonly populationCaps: {
    readonly maxFlowers: number;
    readonly maxBees: number;
  };
  readonly clock: SimulationSnapshot['clock'];
  readonly dailyEvents: SimulationSnapshot['dailyEvents'];
  readonly hives: readonly ReadonlyHive[];
  readonly flowers: readonly ReadonlyFlower[];
  readonly bees: readonly ReadonlyBee[];
  readonly statisticsHistory?: readonly StatisticsSnapshot[];
}

function compareById(a: { readonly id: string }, b: { readonly id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Projects a SimulationSnapshot (and optional StatisticsSnapshot history) into
 * a deterministic, plain-object canonical structure suitable for deep equality
 * assertions across independent runs.
 */
export function toCanonicalState(
  snapshot: SimulationSnapshot,
  statisticsHistory?: readonly StatisticsSnapshot[],
): CanonicalSimulationState {
  const hives = Array.from(snapshot.hives.values())
    .sort(compareById)
    .map((h) => ({
      id: h.id,
      position: { x: h.position.x, z: h.position.z },
      radius: h.radius,
      founderGenome: {
        preferredColor: { ...h.founderGenome.preferredColor },
        colorSelectivity: h.founderGenome.colorSelectivity,
        proboscisLength: h.founderGenome.proboscisLength,
        bodyWidth: h.founderGenome.bodyWidth,
        flightSpeed: h.founderGenome.flightSpeed,
        detectionRadius: h.founderGenome.detectionRadius,
      },
      dailyBirths: h.dailyBirths,
      dailyDeaths: h.dailyDeaths,
      totalDepositedNectar: h.totalDepositedNectar,
    }));

  const flowers = Array.from(snapshot.flowers.values())
    .sort(compareById)
    .map((f) => ({
      id: f.id,
      genome: {
        color: { ...f.genome.color },
        petalSize: f.genome.petalSize,
        corollaDepth: f.genome.corollaDepth,
        corollaWidth: f.genome.corollaWidth,
        nectarProduction: f.genome.nectarProduction,
        reproductiveInvestment: f.genome.reproductiveInvestment,
      },
      birthTime: f.birthTime,
      position: { x: f.position.x, z: f.position.z },
      age: f.age,
      remainingNectarVisits: f.remainingNectarVisits,
      offspringCount: f.offspringCount,
    }));

  const bees = Array.from(snapshot.bees.values())
    .sort(compareById)
    .map((b) => ({
      id: b.id,
      hiveId: b.hiveId,
      genome: {
        preferredColor: { ...b.genome.preferredColor },
        colorSelectivity: b.genome.colorSelectivity,
        proboscisLength: b.genome.proboscisLength,
        bodyWidth: b.genome.bodyWidth,
        flightSpeed: b.genome.flightSpeed,
        detectionRadius: b.genome.detectionRadius,
      },
      birthTime: b.birthTime,
      exemptFromDailySurvival: b.exemptFromDailySurvival,
      age: b.age,
      position: { x: b.position.x, z: b.position.z },
      heading: b.heading,
      state: b.state,
      targetFlowerId: b.targetFlowerId,
      exploreTarget: b.exploreTarget ? { x: b.exploreTarget.x, z: b.exploreTarget.z } : null,
      handlingRemaining: b.handlingRemaining,
      carriedNectar: b.carriedNectar,
      dailyNectarCollected: b.dailyNectarCollected,
      lifetimeNectarCollected: b.lifetimeNectarCollected,
      depositedNectarCredit: b.depositedNectarCredit,
      pollenMemory: b.pollenMemory
        ? {
            flowerId: b.pollenMemory.flowerId,
            flowerGenome: {
              color: { ...b.pollenMemory.flowerGenome.color },
              petalSize: b.pollenMemory.flowerGenome.petalSize,
              corollaDepth: b.pollenMemory.flowerGenome.corollaDepth,
              corollaWidth: b.pollenMemory.flowerGenome.corollaWidth,
              nectarProduction: b.pollenMemory.flowerGenome.nectarProduction,
              reproductiveInvestment: b.pollenMemory.flowerGenome.reproductiveInvestment,
            },
            hasPollen: b.pollenMemory.hasPollen,
          }
        : null,
      lastVisitedFlowerId: b.lastVisitedFlowerId,
      visitedFlowerIdsToday: [...b.visitedFlowerIdsToday],
      offspringCount: b.offspringCount,
    }));

  const canonical: CanonicalSimulationState = {
    seed: snapshot.seed,
    populationCaps: {
      maxFlowers: snapshot.config.population.maxFlowers,
      maxBees: snapshot.config.population.maxBees,
    },
    clock: { ...snapshot.clock },
    dailyEvents: { ...snapshot.dailyEvents },
    hives,
    flowers,
    bees,
    ...(statisticsHistory !== undefined
      ? { statisticsHistory: structuredClone(statisticsHistory) }
      : {}),
  };

  return canonical;
}

/**
 * Returns the first path where two canonical states diverge, or null when
 * they are bit-for-bit identical.
 */
export function findFirstCanonicalDifference(
  a: unknown,
  b: unknown,
  path = 'root',
): string | null {
  if (Object.is(a, b)) {
    return null;
  }
  if (typeof a === 'number' && typeof b === 'number' && a === 0 && b === 0) {
    // Treat +0 and -0 as equal in numeric fields.
    return null;
  }
  if (
    a === null ||
    b === null ||
    typeof a !== 'object' ||
    typeof b !== 'object'
  ) {
    return `${path}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) {
      return `${path}: array vs non-array`;
    }
    if (a.length !== b.length) {
      return `${path}.length: ${a.length} !== ${b.length}`;
    }
    for (let i = 0; i < a.length; i += 1) {
      const diff = findFirstCanonicalDifference(a[i], b[i], `${path}[${i}]`);
      if (diff !== null) {
        return diff;
      }
    }
    return null;
  }

  const keysA = Object.keys(a as Record<string, unknown>).sort();
  const keysB = Object.keys(b as Record<string, unknown>).sort();
  if (keysA.length !== keysB.length || keysA.some((k, i) => k !== keysB[i])) {
    return `${path}: keys [${keysA.join(',')}] !== [${keysB.join(',')}]`;
  }
  for (const key of keysA) {
    const diff = findFirstCanonicalDifference(
      (a as Record<string, unknown>)[key],
      (b as Record<string, unknown>)[key],
      `${path}.${key}`,
    );
    if (diff !== null) {
      return diff;
    }
  }
  return null;
}
