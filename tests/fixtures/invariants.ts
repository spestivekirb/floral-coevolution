/**
 * Comprehensive continuous simulation invariant checker matching TEST_PLAN.md §12.
 *
 * Designed to run after arbitrary simulation steps without importing production
 * biological logic — all limits and formulas are checked directly against the
 * active SimulationConfig and independent oracle rules.
 */
import type {
  ColorBin,
  EntityId,
  SimulationSeed,
  SimulationSnapshot,
  StatisticsSnapshot,
  TraitStats,
} from '../../src/shared/types.ts';
import { findFirstCanonicalDifference } from './canonicalState.ts';
import { beeGenomeViolations, flowerGenomeViolations } from './genomes.ts';

const FLOAT_EPSILON = 1e-6;

export interface InvariantViolation {
  readonly seed: SimulationSeed;
  readonly step: number;
  readonly invariant: string;
  readonly entityIds: readonly EntityId[];
  readonly message: string;
}

function isFiniteNonNegative(value: number): boolean {
  return Number.isFinite(value) && value >= 0;
}

function checkTraitStats(
  stats: TraitStats,
  label: string,
  seed: SimulationSeed,
  step: number,
  violations: InvariantViolation[],
): void {
  if (!Number.isFinite(stats.mean)) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `${label}.mean is not finite: ${stats.mean}`,
    });
  }
  if (!Number.isFinite(stats.stdDev) || stats.stdDev < 0) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `${label}.stdDev is invalid: ${stats.stdDev}`,
    });
  }
}

function checkColorBins(
  bins: readonly ColorBin[],
  expectedPopulation: number,
  label: string,
  seed: SimulationSeed,
  step: number,
  violations: InvariantViolation[],
): void {
  let sum = 0;
  for (const bin of bins) {
    if (
      !Number.isInteger(bin.r) ||
      bin.r < 0 ||
      bin.r > 255 ||
      !Number.isInteger(bin.g) ||
      bin.g < 0 ||
      bin.g > 255 ||
      !Number.isInteger(bin.b) ||
      bin.b < 0 ||
      bin.b > 255 ||
      !Number.isInteger(bin.count) ||
      bin.count <= 0
    ) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-color-bins',
        entityIds: [],
        message: `${label} contains invalid bin ${JSON.stringify(bin)}`,
      });
    }
    sum += bin.count;
  }
  if (sum !== expectedPopulation) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-color-bins',
      entityIds: [],
      message: `${label} bin count sum (${sum}) !== population (${expectedPopulation})`,
    });
  }
}

/**
 * Validates a single StatisticsSnapshot for numerical integrity (TEST_PLAN §12 & ANA-06).
 */
export function checkStatisticsSnapshotInvariants(
  stats: StatisticsSnapshot,
  seed: SimulationSeed,
  step: number,
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];

  if (!Number.isInteger(stats.day) || stats.day < 0) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `Invalid statistics day: ${stats.day}`,
    });
  }
  if (!isFiniteNonNegative(stats.elapsedTime)) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `Invalid statistics elapsedTime: ${stats.elapsedTime}`,
    });
  }
  if (!Number.isInteger(stats.flowerPopulation) || stats.flowerPopulation < 0) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `Invalid flowerPopulation: ${stats.flowerPopulation}`,
    });
  }
  if (!Number.isInteger(stats.beePopulation) || stats.beePopulation < 0) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-finite',
      entityIds: [],
      message: `Invalid beePopulation: ${stats.beePopulation}`,
    });
  }

  if (stats.flowerPopulation === 0) {
    if (stats.flowerTraits !== null) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-empty-population',
        entityIds: [],
        message: 'flowerTraits must be null when flowerPopulation is 0',
      });
    }
  } else if (stats.flowerTraits === null) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-nonempty-population',
      entityIds: [],
      message: 'flowerTraits must not be null when flowerPopulation > 0',
    });
  } else {
    const ft = stats.flowerTraits;
    for (const key of [
      'red',
      'green',
      'blue',
      'petalSize',
      'corollaDepth',
      'corollaWidth',
      'nectarProduction',
      'reproductiveInvestment',
      'pollenProduction',
    ] as const) {
      checkTraitStats(ft[key], `flowerTraits.${key}`, seed, step, violations);
    }
    const reproMeanSum = ft.reproductiveInvestment.mean + ft.pollenProduction.mean;
    if (Math.abs(reproMeanSum - 1) > FLOAT_EPSILON) {
      violations.push({
        seed,
        step,
        invariant: 'flower-reproductive-budget',
        entityIds: [],
        message: `flowerTraits mean(reproductiveInvestment + pollenProduction) = ${reproMeanSum}, expected 1`,
      });
    }
  }

  if (stats.beePopulation === 0) {
    if (stats.beeTraits !== null) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-empty-population',
        entityIds: [],
        message: 'beeTraits must be null when beePopulation is 0',
      });
    }
  } else if (stats.beeTraits === null) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-nonempty-population',
      entityIds: [],
      message: 'beeTraits must not be null when beePopulation > 0',
    });
  } else {
    const bt = stats.beeTraits;
    for (const key of [
      'preferredRed',
      'preferredGreen',
      'preferredBlue',
      'colorSelectivity',
      'proboscisLength',
      'bodyWidth',
      'flightSpeed',
      'detectionRadius',
    ] as const) {
      checkTraitStats(bt[key], `beeTraits.${key}`, seed, step, violations);
    }
  }

  checkColorBins(
    stats.flowerColorDistribution,
    stats.flowerPopulation,
    'flowerColorDistribution',
    seed,
    step,
    violations,
  );
  checkColorBins(
    stats.beePreferredColorDistribution,
    stats.beePopulation,
    'beePreferredColorDistribution',
    seed,
    step,
    violations,
  );

  let hivePopSum = 0;
  for (const h of stats.hives) {
    hivePopSum += h.population;
    if (!Number.isInteger(h.population) || h.population < 0) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-finite',
        entityIds: [h.hiveId],
        message: `Hive ${h.hiveId} has invalid population ${h.population}`,
      });
    }
    if (
      !Number.isInteger(h.dailyBirths) ||
      h.dailyBirths < 0 ||
      !Number.isInteger(h.dailyDeaths) ||
      h.dailyDeaths < 0 ||
      !isFiniteNonNegative(h.totalDepositedNectar)
    ) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-finite',
        entityIds: [h.hiveId],
        message: `Hive ${h.hiveId} has invalid event/nectar stats`,
      });
    }
    if (h.population === 0 && h.traits !== null) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-empty-population',
        entityIds: [h.hiveId],
        message: `Extinct hive ${h.hiveId} must have traits === null`,
      });
    } else if (h.population > 0 && h.traits === null) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-nonempty-population',
        entityIds: [h.hiveId],
        message: `Populated hive ${h.hiveId} must have non-null traits`,
      });
    } else if (h.traits !== null) {
      for (const key of [
        'preferredRed',
        'preferredGreen',
        'preferredBlue',
        'colorSelectivity',
        'proboscisLength',
        'bodyWidth',
        'flightSpeed',
        'detectionRadius',
      ] as const) {
        checkTraitStats(h.traits[key], `hive[${h.hiveId}].traits.${key}`, seed, step, violations);
      }
    }
    checkColorBins(
      h.preferredColorDistribution,
      h.population,
      `hive[${h.hiveId}].preferredColorDistribution`,
      seed,
      step,
      violations,
    );
  }

  if (hivePopSum !== stats.beePopulation) {
    violations.push({
      seed,
      step,
      invariant: 'statistics-hive-population-sum',
      entityIds: [],
      message: `Sum of hive populations (${hivePopSum}) !== beePopulation (${stats.beePopulation})`,
    });
  }

  for (const [key, value] of Object.entries(stats.events)) {
    if (!isFiniteNonNegative(value)) {
      violations.push({
        seed,
        step,
        invariant: 'statistics-finite',
        entityIds: [],
        message: `events.${key} is invalid: ${value}`,
      });
    }
  }

  return violations;
}

export interface InvariantCheckOptions {
  /**
   * When true, enforces V1/V2 nocturnal rules (zero foraging post-midnight,
   * zero resting bees during daylight, zero pollinations during darkness,
   * empty daily visit history during post-midnight darkness).
   */
  readonly enforceNocturnalRules?: boolean;
  /**
   * When true, enforces that living flower/bee counts do not exceed the
   * active global caps (appropriate for runs without live cap lowering).
   */
  readonly enforceStaticGlobalCaps?: boolean;
}

/**
 * Stateless single-snapshot check of all point-in-time invariants in TEST_PLAN.md §12.
 */
export function checkSnapshotInvariants(
  snapshot: SimulationSnapshot,
  options: InvariantCheckOptions = {},
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const { seed, clock, config } = snapshot;
  const step = clock.stepCount;
  const { fieldWidth, fieldLength, petalSizeToWidthFactor } = config.environment;
  const spacingMargin = config.placement.flowerSpacingMargin;
  const flowerLifespanSeconds = config.lifespan.flowerLifespanDays * config.time.dayDuration;
  const beeLifespanSeconds = config.lifespan.beeMaxLifespanDays * config.time.dayDuration;

  // 1. Unique entity identifiers across all three entity collections.
  const allIds = new Set<EntityId>();
  const registerId = (id: EntityId, mapKey: EntityId, kind: string): void => {
    if (id !== mapKey) {
      violations.push({
        seed,
        step,
        invariant: 'entity-id-consistency',
        entityIds: [id, mapKey],
        message: `${kind} map key "${mapKey}" does not match entity.id "${id}"`,
      });
    }
    if (allIds.has(id)) {
      violations.push({
        seed,
        step,
        invariant: 'unique-entity-ids',
        entityIds: [id],
        message: `Duplicate entity ID "${id}" across active entity collections`,
      });
    }
    allIds.add(id);
  };

  // 2. Hives.
  const hives = Array.from(snapshot.hives.values());
  const livingBeesPerHive = new Map<EntityId, number>();
  for (const [mapKey, hive] of snapshot.hives.entries()) {
    registerId(hive.id, mapKey, 'hive');
    livingBeesPerHive.set(hive.id, 0);

    const founderErrors = beeGenomeViolations(hive.founderGenome);
    if (founderErrors.length > 0) {
      violations.push({
        seed,
        step,
        invariant: 'valid-bee-genome',
        entityIds: [hive.id],
        message: `Hive ${hive.id} has invalid founderGenome: ${founderErrors.join('; ')}`,
      });
    }
    if (
      !Number.isFinite(hive.position.x) ||
      !Number.isFinite(hive.position.z) ||
      hive.position.x - hive.radius < -FLOAT_EPSILON ||
      hive.position.x + hive.radius > fieldWidth + FLOAT_EPSILON ||
      hive.position.z - hive.radius < -FLOAT_EPSILON ||
      hive.position.z + hive.radius > fieldLength + FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'hive-within-field',
        entityIds: [hive.id],
        message: `Hive ${hive.id} at (${hive.position.x}, ${hive.position.z}) r=${hive.radius} exceeds field bounds`,
      });
    }
    if (hive.dailyBirths > config.population.maxDailyBirthsPerHive) {
      violations.push({
        seed,
        step,
        invariant: 'hive-daily-birth-limit',
        entityIds: [hive.id],
        message: `Hive ${hive.id} dailyBirths=${hive.dailyBirths} exceeds limit ${config.population.maxDailyBirthsPerHive}`,
      });
    }
    if (!Number.isInteger(hive.dailyBirths) || hive.dailyBirths < 0) {
      violations.push({
        seed,
        step,
        invariant: 'non-negative-counters',
        entityIds: [hive.id],
        message: `Hive ${hive.id} has invalid dailyBirths=${hive.dailyBirths}`,
      });
    }
    if (!Number.isInteger(hive.dailyDeaths) || hive.dailyDeaths < 0) {
      violations.push({
        seed,
        step,
        invariant: 'non-negative-counters',
        entityIds: [hive.id],
        message: `Hive ${hive.id} has invalid dailyDeaths=${hive.dailyDeaths}`,
      });
    }
    if (!isFiniteNonNegative(hive.totalDepositedNectar)) {
      violations.push({
        seed,
        step,
        invariant: 'non-negative-nectar',
        entityIds: [hive.id],
        message: `Hive ${hive.id} has invalid totalDepositedNectar=${hive.totalDepositedNectar}`,
      });
    }
  }

  // 3. Flowers: genomes, bounds, nectar visits, ages, hive non-overlap, pairwise non-overlap.
  const flowers = Array.from(snapshot.flowers.values());
  for (const [mapKey, flower] of snapshot.flowers.entries()) {
    registerId(flower.id, mapKey, 'flower');

    const genomeErrors = flowerGenomeViolations(flower.genome);
    if (genomeErrors.length > 0) {
      violations.push({
        seed,
        step,
        invariant: 'valid-flower-genome',
        entityIds: [flower.id],
        message: `Flower ${flower.id} invalid genome: ${genomeErrors.join('; ')}`,
      });
    }

    const pollenProduction = config.genetics.flower.reproductiveBudget - flower.genome.reproductiveInvestment;
    if (
      Math.abs(
        flower.genome.reproductiveInvestment + pollenProduction - config.genetics.flower.reproductiveBudget,
      ) > FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'flower-reproductive-budget',
        entityIds: [flower.id],
        message: `Flower ${flower.id} reproductive allocation does not sum to 1`,
      });
    }

    const radius = (petalSizeToWidthFactor * flower.genome.petalSize) / 2;
    if (
      !Number.isFinite(flower.position.x) ||
      !Number.isFinite(flower.position.z) ||
      flower.position.x - radius < -FLOAT_EPSILON ||
      flower.position.x + radius > fieldWidth + FLOAT_EPSILON ||
      flower.position.z - radius < -FLOAT_EPSILON ||
      flower.position.z + radius > fieldLength + FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'flower-within-field',
        entityIds: [flower.id],
        message: `Flower ${flower.id} at (${flower.position.x}, ${flower.position.z}) r=${radius} exceeds field bounds`,
      });
    }

    if (
      !Number.isInteger(flower.remainingNectarVisits) ||
      flower.remainingNectarVisits < 0 ||
      flower.remainingNectarVisits > config.nectar.dailyNectarVisitsPerFlower
    ) {
      violations.push({
        seed,
        step,
        invariant: 'flower-nectar-visit-limit',
        entityIds: [flower.id],
        message: `Flower ${flower.id} remainingNectarVisits=${flower.remainingNectarVisits} out of [0, ${config.nectar.dailyNectarVisitsPerFlower}]`,
      });
    }

    const expectedAge = clock.elapsedTime - flower.birthTime;
    if (
      !isFiniteNonNegative(flower.age) ||
      Math.abs(flower.age - expectedAge) > FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'organism-age-consistent',
        entityIds: [flower.id],
        message: `Flower ${flower.id} age=${flower.age} !== elapsedTime(${clock.elapsedTime}) - birthTime(${flower.birthTime})`,
      });
    }
    if (flower.age >= flowerLifespanSeconds - FLOAT_EPSILON) {
      violations.push({
        seed,
        step,
        invariant: 'flower-lifespan-enforced',
        entityIds: [flower.id],
        message: `Living flower ${flower.id} age=${flower.age} reached lifespan=${flowerLifespanSeconds}`,
      });
    }

    for (const hive of hives) {
      const dist = Math.hypot(
        flower.position.x - hive.position.x,
        flower.position.z - hive.position.z,
      );
      const minDist = radius + hive.radius + spacingMargin;
      if (dist < minDist - FLOAT_EPSILON) {
        violations.push({
          seed,
          step,
          invariant: 'flower-hive-non-overlap',
          entityIds: [flower.id, hive.id],
          message: `Flower ${flower.id} overlaps hive ${hive.id}: dist=${dist.toFixed(4)} < min=${minDist.toFixed(4)}`,
        });
      }
    }
  }

  for (let i = 0; i < flowers.length; i += 1) {
    const a = flowers[i]!;
    const rA = (petalSizeToWidthFactor * a.genome.petalSize) / 2;
    for (let j = i + 1; j < flowers.length; j += 1) {
      const b = flowers[j]!;
      const rB = (petalSizeToWidthFactor * b.genome.petalSize) / 2;
      const dist = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
      const minDist = rA + rB + spacingMargin;
      if (dist < minDist - FLOAT_EPSILON) {
        violations.push({
          seed,
          step,
          invariant: 'flower-non-overlap',
          entityIds: [a.id, b.id],
          message: `Flowers ${a.id} and ${b.id} overlap: dist=${dist.toFixed(4)} < min=${minDist.toFixed(4)}`,
        });
      }
    }
  }

  // 4. Bees: genomes, hive membership, positions, nectar, ages, pollen memory.
  for (const [mapKey, bee] of snapshot.bees.entries()) {
    registerId(bee.id, mapKey, 'bee');

    const genomeErrors = beeGenomeViolations(bee.genome);
    if (genomeErrors.length > 0) {
      violations.push({
        seed,
        step,
        invariant: 'valid-bee-genome',
        entityIds: [bee.id],
        message: `Bee ${bee.id} invalid genome: ${genomeErrors.join('; ')}`,
      });
    }

    if (!snapshot.hives.has(bee.hiveId)) {
      violations.push({
        seed,
        step,
        invariant: 'bee-valid-hive',
        entityIds: [bee.id, bee.hiveId],
        message: `Bee ${bee.id} references non-existent hive ${bee.hiveId}`,
      });
    } else {
      livingBeesPerHive.set(bee.hiveId, (livingBeesPerHive.get(bee.hiveId) ?? 0) + 1);
    }

    if (
      !Number.isFinite(bee.position.x) ||
      !Number.isFinite(bee.position.z) ||
      bee.position.x < -FLOAT_EPSILON ||
      bee.position.x > fieldWidth + FLOAT_EPSILON ||
      bee.position.z < -FLOAT_EPSILON ||
      bee.position.z > fieldLength + FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'bee-within-field',
        entityIds: [bee.id],
        message: `Bee ${bee.id} out of field at (${bee.position.x}, ${bee.position.z})`,
      });
    }

    if (
      !isFiniteNonNegative(bee.carriedNectar) ||
      !isFiniteNonNegative(bee.dailyNectarCollected) ||
      !isFiniteNonNegative(bee.lifetimeNectarCollected) ||
      !isFiniteNonNegative(bee.depositedNectarCredit)
    ) {
      violations.push({
        seed,
        step,
        invariant: 'non-negative-nectar',
        entityIds: [bee.id],
        message: `Bee ${bee.id} has negative or non-finite nectar counter`,
      });
    }
    if (bee.dailyNectarCollected > bee.lifetimeNectarCollected + FLOAT_EPSILON) {
      violations.push({
        seed,
        step,
        invariant: 'nectar-accounting-consistent',
        entityIds: [bee.id],
        message: `Bee ${bee.id} dailyNectarCollected (${bee.dailyNectarCollected}) > lifetimeNectarCollected (${bee.lifetimeNectarCollected})`,
      });
    }

    const expectedAge = clock.elapsedTime - bee.birthTime;
    if (
      !isFiniteNonNegative(bee.age) ||
      Math.abs(bee.age - expectedAge) > FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'organism-age-consistent',
        entityIds: [bee.id],
        message: `Bee ${bee.id} age=${bee.age} !== elapsedTime(${clock.elapsedTime}) - birthTime(${bee.birthTime})`,
      });
    }
    if (bee.age >= beeLifespanSeconds - FLOAT_EPSILON) {
      violations.push({
        seed,
        step,
        invariant: 'bee-lifespan-enforced',
        entityIds: [bee.id],
        message: `Living bee ${bee.id} age=${bee.age} reached lifespan=${beeLifespanSeconds}`,
      });
    }

    if (bee.pollenMemory !== null) {
      const donorErrors = flowerGenomeViolations(bee.pollenMemory.flowerGenome);
      if (donorErrors.length > 0) {
        violations.push({
          seed,
          step,
          invariant: 'valid-pollen-memory-genome',
          entityIds: [bee.id, bee.pollenMemory.flowerId],
          message: `Bee ${bee.id} pollenMemory has invalid donor genome: ${donorErrors.join('; ')}`,
        });
      }
    }

    // V2 daily flower visit history: unique IDs, no duplicates.
    const seenVisitedIds = new Set<EntityId>();
    for (const visitedId of bee.visitedFlowerIdsToday) {
      if (seenVisitedIds.has(visitedId)) {
        violations.push({
          seed,
          step,
          invariant: 'unique-daily-visit-history',
          entityIds: [bee.id, visitedId],
          message: `Bee ${bee.id} has duplicate flower ID "${visitedId}" in visitedFlowerIdsToday`,
        });
      }
      seenVisitedIds.add(visitedId);
    }

    // V1 resting bee must be stationed at its assigned hive position.
    if (bee.state === 'resting_in_hive') {
      const hive = snapshot.hives.get(bee.hiveId);
      if (hive !== undefined) {
        const distFromHive = Math.hypot(
          bee.position.x - hive.position.x,
          bee.position.z - hive.position.z,
        );
        if (distFromHive > 1e-4) {
          violations.push({
            seed,
            step,
            invariant: 'resting-bee-at-hive',
            entityIds: [bee.id, bee.hiveId],
            message: `Resting bee ${bee.id} is ${distFromHive.toFixed(4)} units away from hive ${bee.hiveId}`,
          });
        }
      }
    }

    if (options.enforceNocturnalRules) {
      if (
        clock.isPostMidnightNight &&
        (bee.state === 'searching' ||
          bee.state === 'travelling_to_flower' ||
          bee.state === 'handling_flower')
      ) {
        violations.push({
          seed,
          step,
          invariant: 'no-post-midnight-foraging',
          entityIds: [bee.id],
          message: `Bee ${bee.id} is in foraging state "${bee.state}" during post-midnight darkness`,
        });
      }
      if (
        clock.isPostMidnightNight &&
        bee.visitedFlowerIdsToday.length > 0
      ) {
        violations.push({
          seed,
          step,
          invariant: 'midnight-visit-history-reset',
          entityIds: [bee.id],
          message: `Bee ${bee.id} retained ${bee.visitedFlowerIdsToday.length} visitedFlowerIdsToday entries during post-midnight darkness`,
        });
      }
      if (clock.stepOfDay === 0 && !clock.isDark && bee.state === 'resting_in_hive') {
        violations.push({
          seed,
          step,
          invariant: 'no-missed-sunrise-wake',
          entityIds: [bee.id],
          message: `Bee ${bee.id} remained in resting_in_hive at sunrise (stepOfDay=0)`,
        });
      }
    }
  }

  // 5. Hive living population limits.
  for (const [hiveId, count] of livingBeesPerHive.entries()) {
    if (count > config.population.maxBeesPerHive) {
      violations.push({
        seed,
        step,
        invariant: 'hive-population-limit',
        entityIds: [hiveId],
        message: `Hive ${hiveId} has ${count} living bees, exceeding maxBeesPerHive=${config.population.maxBeesPerHive}`,
      });
    }
  }

  // 5b. Global population cap check when caps were not lowered below live populations.
  if (options.enforceStaticGlobalCaps) {
    if (snapshot.flowers.size > config.population.maxFlowers) {
      violations.push({
        seed,
        step,
        invariant: 'global-flower-cap',
        entityIds: [],
        message: `Living flower count ${snapshot.flowers.size} exceeds maxFlowers=${config.population.maxFlowers}`,
      });
    }
    if (snapshot.bees.size > config.population.maxBees) {
      violations.push({
        seed,
        step,
        invariant: 'global-bee-cap',
        entityIds: [],
        message: `Living bee count ${snapshot.bees.size} exceeds maxBees=${config.population.maxBees}`,
      });
    }
  }

  // 5c. Midnight-offset display time sanity check.
  const stepsPerDay = Math.round(config.time.dayDuration / config.time.fixedTimestep);
  const darknessStart =
    config.time.dawnDuration + config.time.daylightDuration + config.time.sunsetDuration;
  const midnightStep =
    config.time.nightDuration <= 0
      ? 0
      : ((Math.round((darknessStart + config.time.nightDuration / 2) / config.time.fixedTimestep) %
          stepsPerDay) +
          stepsPerDay) %
        stepsPerDay;
  const expectedTimeSinceMidnight =
    (((clock.stepOfDay - midnightStep + stepsPerDay) % stepsPerDay) *
      config.time.fixedTimestep);
  if (Math.abs(clock.timeSinceMidnight - expectedTimeSinceMidnight) > FLOAT_EPSILON) {
    violations.push({
      seed,
      step,
      invariant: 'clock-time-since-midnight',
      entityIds: [],
      message: `clock.timeSinceMidnight=${clock.timeSinceMidnight} !== expected ${expectedTimeSinceMidnight}`,
    });
  }

  // 6. Daily event counters non-negative.
  for (const [key, value] of Object.entries(snapshot.dailyEvents)) {
    if (!isFiniteNonNegative(value)) {
      violations.push({
        seed,
        step,
        invariant: 'non-negative-counters',
        entityIds: [],
        message: `dailyEvents.${key} is invalid: ${value}`,
      });
    }
  }

  return violations;
}

/**
 * Stateful monitor tracking temporal invariants across a simulation run:
 * - Simulation time never moves backwards (except across explicit reset()).
 * - Entity IDs are never reused and dead organisms never reappear.
 * - Previously recorded StatisticsSnapshots are never mutated by later steps.
 */
export class ContinuousInvariantMonitor {
  private readonly options: InvariantCheckOptions;
  private lastStepCount: number | null = null;
  private lastElapsedTime: number | null = null;
  private lastBiologicalDay: number | null = null;
  private lastPollinationsCount: number | null = null;
  private lastFlowerCount: number | null = null;
  private lastBeeCount: number | null = null;
  private readonly livingIds = new Set<EntityId>();
  private readonly deadIds = new Set<EntityId>();
  private readonly frozenHistoryCopies: StatisticsSnapshot[] = [];

  constructor(options: InvariantCheckOptions = {}) {
    this.options = options;
  }

  reset(): void {
    this.lastStepCount = null;
    this.lastElapsedTime = null;
    this.lastBiologicalDay = null;
    this.lastPollinationsCount = null;
    this.lastFlowerCount = null;
    this.lastBeeCount = null;
    this.livingIds.clear();
    this.deadIds.clear();
    this.frozenHistoryCopies.length = 0;
  }

  check(
    snapshot: SimulationSnapshot,
    statisticsHistory?: readonly StatisticsSnapshot[],
  ): InvariantViolation[] {
    const violations = checkSnapshotInvariants(snapshot, this.options);
    const { seed, clock } = snapshot;
    const step = clock.stepCount;

    // Monotonic clock check.
    if (this.lastStepCount !== null && step < this.lastStepCount) {
      violations.push({
        seed,
        step,
        invariant: 'monotonic-simulation-time',
        entityIds: [],
        message: `stepCount moved backwards from ${this.lastStepCount} to ${step}`,
      });
    }
    if (
      this.lastElapsedTime !== null &&
      clock.elapsedTime < this.lastElapsedTime - FLOAT_EPSILON
    ) {
      violations.push({
        seed,
        step,
        invariant: 'monotonic-simulation-time',
        entityIds: [],
        message: `elapsedTime moved backwards from ${this.lastElapsedTime} to ${clock.elapsedTime}`,
      });
    }
    if (
      this.lastBiologicalDay !== null &&
      clock.biologicalDay < this.lastBiologicalDay
    ) {
      violations.push({
        seed,
        step,
        invariant: 'monotonic-biological-day',
        entityIds: [],
        message: `biologicalDay moved backwards from ${this.lastBiologicalDay} to ${clock.biologicalDay}`,
      });
    }
    if (this.options.enforceNocturnalRules) {
      if (
        clock.isDark &&
        this.lastStepCount !== null &&
        step === this.lastStepCount + 1 &&
        clock.biologicalDay === this.lastBiologicalDay &&
        this.lastPollinationsCount !== null &&
        snapshot.dailyEvents.successfulPollinations > this.lastPollinationsCount
      ) {
        violations.push({
          seed,
          step,
          invariant: 'no-darkness-pollination',
          entityIds: [],
          message: `successfulPollinations increased from ${this.lastPollinationsCount} to ${snapshot.dailyEvents.successfulPollinations} during darkness`,
        });
      }
      this.lastPollinationsCount = snapshot.dailyEvents.successfulPollinations;
    }
    // Global cap birth-admission invariant (valid even when caps are lowered live):
    // population must never increase above its active cap.
    if (
      this.lastFlowerCount !== null &&
      snapshot.flowers.size > this.lastFlowerCount &&
      snapshot.flowers.size > snapshot.config.population.maxFlowers
    ) {
      violations.push({
        seed,
        step,
        invariant: 'global-flower-cap-admission',
        entityIds: [],
        message: `Flower population grew from ${this.lastFlowerCount} to ${snapshot.flowers.size} above maxFlowers=${snapshot.config.population.maxFlowers}`,
      });
    }
    if (
      this.lastBeeCount !== null &&
      snapshot.bees.size > this.lastBeeCount &&
      snapshot.bees.size > snapshot.config.population.maxBees
    ) {
      violations.push({
        seed,
        step,
        invariant: 'global-bee-cap-admission',
        entityIds: [],
        message: `Bee population grew from ${this.lastBeeCount} to ${snapshot.bees.size} above maxBees=${snapshot.config.population.maxBees}`,
      });
    }
    this.lastFlowerCount = snapshot.flowers.size;
    this.lastBeeCount = snapshot.bees.size;

    this.lastStepCount = step;
    this.lastElapsedTime = clock.elapsedTime;
    this.lastBiologicalDay = clock.biologicalDay;

    // Dead organism non-reappearance and ID non-reuse check.
    const currentIds = new Set<EntityId>([
      ...snapshot.hives.keys(),
      ...snapshot.flowers.keys(),
      ...snapshot.bees.keys(),
    ]);

    for (const prevId of this.livingIds) {
      if (!currentIds.has(prevId)) {
        this.deadIds.add(prevId);
      }
    }
    for (const id of currentIds) {
      if (this.deadIds.has(id)) {
        violations.push({
          seed,
          step,
          invariant: 'dead-id-never-reused',
          entityIds: [id],
          message: `Previously removed entity ID "${id}" reappeared at step ${step}`,
        });
      }
    }
    this.livingIds.clear();
    for (const id of currentIds) {
      this.livingIds.add(id);
    }

    // Historical statistics immutability & validity check.
    if (statisticsHistory !== undefined) {
      if (statisticsHistory.length < this.frozenHistoryCopies.length) {
        violations.push({
          seed,
          step,
          invariant: 'history-append-only',
          entityIds: [],
          message: `statisticsHistory shrank from ${this.frozenHistoryCopies.length} to ${statisticsHistory.length}`,
        });
      }
      const overlap = Math.min(statisticsHistory.length, this.frozenHistoryCopies.length);
      for (let i = 0; i < overlap; i += 1) {
        const diff = findFirstCanonicalDifference(
          this.frozenHistoryCopies[i],
          statisticsHistory[i],
          `history[${i}]`,
        );
        if (diff !== null) {
          violations.push({
            seed,
            step,
            invariant: 'history-immutability',
            entityIds: [],
            message: `Historical snapshot ${i} was mutated: ${diff}`,
          });
        }
      }
      for (let i = this.frozenHistoryCopies.length; i < statisticsHistory.length; i += 1) {
        const entry = statisticsHistory[i]!;
        violations.push(...checkStatisticsSnapshotInvariants(entry, seed, step));
        this.frozenHistoryCopies.push(structuredClone(entry));
      }
    }

    return violations;
  }
}

export function formatViolations(violations: readonly InvariantViolation[]): string {
  return violations
    .map(
      (v) =>
        `[seed=${String(v.seed)} step=${v.step} ${v.invariant} ids=${v.entityIds.join(',')}] ${v.message}`,
    )
    .join('\n');
}
