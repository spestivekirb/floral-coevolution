import { describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import {
  distance2D,
  getFlowerRadius,
  isWithinField,
} from '../../../src/shared/math.ts';
import type {
  Bee,
  Flower,
  Hive,
  SimulationSnapshot,
  Vec2,
} from '../../../src/shared/types.ts';
import {
  createSimulationEngine,
  getMinimumFlowerSpacing,
  type EcologyStepDelegate,
  type SimulationStepContext,
} from '../../../src/simulation/core/index.ts';
import { createEmptyDailyEventCounters } from '../../../src/simulation/entities/index.ts';
import {
  createTestAnalyticsProvider,
  createTestGeneticsProvider,
  makeValidBeeGenome,
  makeValidFlowerGenome,
} from './fixtures.ts';

function serializeSnapshot(snapshot: SimulationSnapshot): string {
  return JSON.stringify({
    seed: snapshot.seed,
    clock: snapshot.clock,
    dailyEvents: snapshot.dailyEvents,
    hives: Array.from(snapshot.hives.values()),
    flowers: Array.from(snapshot.flowers.values()),
    bees: Array.from(snapshot.bees.values()),
  });
}

describe('world initialization (SIM-01..SIM-12)', () => {
  it('SIM-01..SIM-11: initializes 100x100 field, 20 patches of 3 identical flowers, 3 hives of 15 bees, valid placement, unique IDs', () => {
    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        analytics: createTestAnalyticsProvider(),
      },
      { seed: 42 },
    );

    const snap = engine.getSnapshot();
    const config = engine.getConfig();

    // SIM-01: World dimensions
    expect(config.environment.fieldWidth).toBe(100);
    expect(config.environment.fieldLength).toBe(100);

    // SIM-02, SIM-05, SIM-06: Population counts
    expect(snap.flowers.size).toBe(60);
    expect(snap.hives.size).toBe(3);
    expect(snap.bees.size).toBe(45);

    // SIM-03 & SIM-04: 20 patches of 3 genetically identical flowers positioned closely
    const flowers = Array.from(snap.flowers.values());
    for (let p = 0; p < 20; p += 1) {
      const f0 = flowers[p * 3]!;
      const f1 = flowers[p * 3 + 1]!;
      const f2 = flowers[p * 3 + 2]!;
      expect(f1.genome).toEqual(f0.genome);
      expect(f2.genome).toEqual(f0.genome);
      expect(distance2D(f0.position, f1.position)).toBeLessThanOrEqual(
        config.placement.initialPatchSpreadRadius + 1e-6,
      );
      expect(distance2D(f0.position, f2.position)).toBeLessThanOrEqual(
        config.placement.initialPatchSpreadRadius + 1e-6,
      );
    }

    // SIM-07: Each hive initially contains 15 bees and dailyBirths === 0
    for (const hive of snap.hives.values()) {
      const members = Array.from(snap.bees.values()).filter(
        (bee) => bee.hiveId === hive.id,
      );
      expect(members.length).toBe(15);
      expect(hive.dailyBirths).toBe(0);
      expect(hive.dailyDeaths).toBe(0);
      expect(hive.totalDepositedNectar).toBe(0);
    }

    // SIM-08 & SIM-09: Initial organism age, nectar, survival exemption
    for (const flower of flowers) {
      expect(flower.age).toBe(0);
      expect(flower.birthTime).toBe(0);
      expect(flower.remainingNectarVisits).toBe(
        config.nectar.dailyNectarVisitsPerFlower,
      );
      expect(flower.offspringCount).toBe(0);
    }
    for (const bee of snap.bees.values()) {
      expect(bee.age).toBe(0);
      expect(bee.birthTime).toBe(0);
      expect(bee.carriedNectar).toBe(0);
      expect(bee.dailyNectarCollected).toBe(0);
      expect(bee.lifetimeNectarCollected).toBe(0);
      expect(bee.depositedNectarCredit).toBe(0);
      expect(bee.exemptFromDailySurvival).toBe(false);
    }

    // SIM-10: All hives and flowers satisfy spatial placement constraints
    const hives = Array.from(snap.hives.values());
    for (let i = 0; i < hives.length; i += 1) {
      const hive = hives[i]!;
      expect(
        isWithinField(
          hive.position,
          hive.radius,
          config.environment.fieldWidth,
          config.environment.fieldLength,
        ),
      ).toBe(true);
      for (let j = i + 1; j < hives.length; j += 1) {
        const other = hives[j]!;
        expect(distance2D(hive.position, other.position)).toBeGreaterThanOrEqual(
          hive.radius + other.radius + config.placement.flowerSpacingMargin - 1e-9,
        );
      }
    }

    for (let i = 0; i < flowers.length; i += 1) {
      const flower = flowers[i]!;
      const radius = getFlowerRadius(flower.genome.petalSize, config);
      expect(
        isWithinField(
          flower.position,
          radius,
          config.environment.fieldWidth,
          config.environment.fieldLength,
        ),
      ).toBe(true);

      for (const hive of hives) {
        expect(distance2D(flower.position, hive.position)).toBeGreaterThanOrEqual(
          radius + hive.radius + config.placement.flowerSpacingMargin - 1e-9,
        );
      }

      for (let j = i + 1; j < flowers.length; j += 1) {
        const other = flowers[j]!;
        const minSpacing = getMinimumFlowerSpacing(
          flower.genome.petalSize,
          other.genome.petalSize,
          config,
        );
        expect(distance2D(flower.position, other.position)).toBeGreaterThanOrEqual(
          minSpacing - 1e-9,
        );
      }
    }

    // SIM-11: All identifiers globally unique across hives, flowers, and bees
    const allIds = [
      ...snap.hives.keys(),
      ...snap.flowers.keys(),
      ...snap.bees.keys(),
    ];
    expect(new Set(allIds).size).toBe(allIds.length);

    // Day 0 initial statistics snapshot recorded
    expect(engine.getStatisticsHistory().length).toBe(1);
    const day0 = engine.getLatestStatistics();
    expect(day0).not.toBeNull();
    expect(day0!.day).toBe(0);
    expect(day0!.elapsedTime).toBe(0);
    expect(day0!.flowerPopulation).toBe(60);
    expect(day0!.beePopulation).toBe(45);
  });

  it('SIM-10 edge case: places all 60 max-size (petalSize=10) flowers cleanly without overlap', () => {
    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(10) },
      { seed: 'max-petal-size' },
    );
    const snap = engine.getSnapshot();
    expect(snap.flowers.size).toBe(60);

    const flowers = Array.from(snap.flowers.values());
    const minSpacing = getMinimumFlowerSpacing(10, 10);
    for (let i = 0; i < flowers.length; i += 1) {
      for (let j = i + 1; j < flowers.length; j += 1) {
        expect(
          distance2D(flowers[i]!.position, flowers[j]!.position),
        ).toBeGreaterThanOrEqual(minSpacing - 1e-9);
      }
    }
  });

  it('SIM-12: identical seeds and configurations produce identical worlds; different seeds differ', () => {
    const engineA = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      { seed: 'reproducible-seed-1' },
    );
    const engineB = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      { seed: 'reproducible-seed-1' },
    );
    const engineC = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      { seed: 'different-seed-2' },
    );

    expect(serializeSnapshot(engineA.getSnapshot())).toBe(
      serializeSnapshot(engineB.getSnapshot()),
    );
    expect(serializeSnapshot(engineA.getSnapshot())).not.toBe(
      serializeSnapshot(engineC.getSnapshot()),
    );
  });
});

describe('simulation clock, day phases, and reset (SIM-13..SIM-18, §7.3)', () => {
  it('SIM-13..SIM-16: exact fixed timestep, 2,400-step day boundary, multi-day precision, once-per-day boundary hook', () => {
    const boundaryDays: number[] = [];
    const phasesSeenDuringUpdates = new Set<string>();

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(ctx, captureDailySnapshot) {
        boundaryDays.push(ctx.world.clock.day - 1);
        captureDailySnapshot();
        for (const hive of ctx.world.hives.values()) {
          hive.dailyBirths = 0;
          hive.dailyDeaths = 0;
        }
        ctx.world.dailyEvents = createEmptyDailyEventCounters();
      },
      updateBeesAndInteractions(ctx) {
        phasesSeenDuringUpdates.add(ctx.world.clock.phase);
      },
    };

    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        ecology,
        analytics: createTestAnalyticsProvider(),
      },
      { seed: 10 },
    );

    // SIM-13: One simulation step advances by 0.05s and updates entity ages
    engine.step();
    const afterOne = engine.getSnapshot();
    expect(afterOne.clock.stepCount).toBe(1);
    expect(afterOne.clock.stepOfDay).toBe(1);
    expect(afterOne.clock.elapsedTime).toBeCloseTo(0.05, 12);
    expect(afterOne.clock.day).toBe(1);
    expect(afterOne.clock.phase).toBe('dawn');
    for (const flower of afterOne.flowers.values()) {
      expect(flower.age).toBeCloseTo(0.05, 12);
    }
    expect(boundaryDays).toEqual([]);

    // Step to just before day 1 ends (step 2399)
    engine.stepMany(2398);
    const beforeBoundary = engine.getSnapshot();
    expect(beforeBoundary.clock.stepCount).toBe(2399);
    expect(beforeBoundary.clock.day).toBe(1);
    expect(beforeBoundary.clock.stepOfDay).toBe(2399);
    expect(beforeBoundary.clock.phase).toBe('night');
    expect(boundaryDays).toEqual([]);

    // SIM-14: Step 2400 crosses exactly into Day 2 and triggers daily boundary once
    engine.step();
    const atDay2 = engine.getSnapshot();
    expect(atDay2.clock.stepCount).toBe(2400);
    expect(atDay2.clock.day).toBe(2);
    expect(atDay2.clock.stepOfDay).toBe(0);
    expect(atDay2.clock.timeOfDay).toBe(0);
    expect(atDay2.clock.elapsedTime).toBe(120);
    expect(atDay2.clock.phase).toBe('dawn');
    expect(boundaryDays).toEqual([1]);

    // Night did not disable biological updates (§7.3)
    expect(phasesSeenDuringUpdates).toEqual(
      new Set(['dawn', 'daylight', 'sunset', 'night']),
    );

    // SIM-15 & SIM-16: Advance 9 more days (total 10 days = 24,000 steps) with zero drift
    engine.stepMany(2400 * 9);
    const atDay11 = engine.getSnapshot();
    expect(atDay11.clock.stepCount).toBe(24000);
    expect(atDay11.clock.day).toBe(11);
    expect(atDay11.clock.stepOfDay).toBe(0);
    expect(atDay11.clock.timeOfDay).toBe(0);
    expect(atDay11.clock.elapsedTime).toBe(1200);
    expect(boundaryDays).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    // History has Day 0 + Days 1..10 = 11 snapshots
    expect(engine.getStatisticsHistory().map((s) => s.day)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('SIM-11: entity IDs are never reused after removal and subsequent births within a run', () => {
    let removedId = '';
    const ecology: EcologyStepDelegate = {
      processExpiredLifespans(ctx) {
        if (ctx.world.clock.stepCount === 1) {
          removedId = ctx.world.flowers.keys().next().value!;
          ctx.removeFlowerNow(removedId);
        }
      },
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount === 1) {
          expect(
            ctx.queueFlowerBirth(makeValidFlowerGenome(), { x: 50, z: 50 }),
          ).toBe(true);
        }
      },
    };

    const engine = createSimulationEngine(
      {
        ecology,
        setupWorld(_world, helpers) {
          helpers.addFlower(
            helpers.createFlower({
              id: helpers.nextId('flower'),
              genome: makeValidFlowerGenome(),
              position: { x: 20, z: 20 },
            }),
          );
        },
      },
      { seed: 31 },
    );

    engine.step();
    const snap = engine.getSnapshot();
    expect(removedId).toBe('flower-1');
    expect(snap.flowers.has(removedId)).toBe(false);
    const newFlowerIds = Array.from(snap.flowers.keys());
    expect(newFlowerIds).toEqual(['flower-2']);
  });

  it('TEST_PLAN §7.3: transitions lighting phases at exact boundaries (10s, 80s, 90s, 120s)', () => {
    const engine = createSimulationEngine({}, { seed: 5 });

    // Dawn: [0, 10) -> steps 0..199
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
    engine.stepMany(199); // 9.95s
    expect(engine.getSnapshot().clock.phase).toBe('dawn');

    // Daylight: [10, 80) -> steps 200..1599
    engine.step(); // step 200 = 10.0s
    expect(engine.getSnapshot().clock.phase).toBe('daylight');
    engine.stepMany(1399); // step 1599 = 79.95s
    expect(engine.getSnapshot().clock.phase).toBe('daylight');

    // Sunset: [80, 90) -> steps 1600..1799
    engine.step(); // step 1600 = 80.0s
    expect(engine.getSnapshot().clock.phase).toBe('sunset');
    engine.stepMany(199); // step 1799 = 89.95s
    expect(engine.getSnapshot().clock.phase).toBe('sunset');

    // Night: [90, 120) -> steps 1800..2399
    engine.step(); // step 1800 = 90.0s
    expect(engine.getSnapshot().clock.phase).toBe('night');
    engine.stepMany(599); // step 2399 = 119.95s
    expect(engine.getSnapshot().clock.phase).toBe('night');

    // Next day Dawn: step 2400 = 120.0s (timeOfDay = 0)
    engine.step();
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
  });

  it('SIM-17: stepMany(N) is identical to N individual step() calls and rejects invalid counts', () => {
    const engineSingle = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      { seed: 77 },
    );
    const engineBatch = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      { seed: 77 },
    );

    for (let i = 0; i < 50; i += 1) {
      engineSingle.step();
    }
    engineBatch.stepMany(50);

    expect(serializeSnapshot(engineBatch.getSnapshot())).toBe(
      serializeSnapshot(engineSingle.getSnapshot()),
    );

    engineBatch.stepMany(0);
    expect(engineBatch.getSnapshot().clock.stepCount).toBe(50);

    expect(() => engineBatch.stepMany(-1)).toThrow();
    expect(() => engineBatch.stepMany(1.5)).toThrow();
  });

  it('SIM-18: reset restores exact initial state, IDs, clock, history, and RNG with same or new seed', () => {
    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        analytics: createTestAnalyticsProvider(),
      },
      { seed: 2026 },
    );

    const initialSerialized = serializeSnapshot(engine.getSnapshot());
    engine.stepMany(2500);
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getStatisticsHistory().length).toBe(2);

    // Reset reusing existing seed reproduces identical world
    engine.reset();
    expect(engine.getSnapshot().clock.stepCount).toBe(0);
    expect(engine.getStatisticsHistory().length).toBe(1);
    expect(serializeSnapshot(engine.getSnapshot())).toBe(initialSerialized);

    // Reset with new seed produces a fresh distinct world
    engine.reset({ seed: 9999 });
    expect(engine.getSnapshot().seed).toBe(9999);
    expect(serializeSnapshot(engine.getSnapshot())).not.toBe(initialSerialized);
  });
});

describe('8-stage orchestration, lifecycle queues, stationary entities, and dead targets (SIM-23, SIM-24, SIM-33, SIM-34)', () => {
  it('executes stages in exact ARCHITECTURE §7.4 order and captures daily snapshot before resets', () => {
    const events: string[] = [];
    let snapshotBeesAtDay1 = -1;
    let starvationDeathsInDay1Snapshot = -1;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans(ctx) {
        if (ctx.world.clock.stepCount === 2400) {
          events.push('stage2:lifespans');
          // Kill one flower on the exact day boundary to verify Stage 2 runs before Stage 3 snapshot
          const firstFlowerId = ctx.world.flowers.keys().next().value;
          if (firstFlowerId) {
            ctx.removeFlowerNow(firstFlowerId);
          }
        }
      },
      processDailyBoundary(ctx, captureDailySnapshot) {
        events.push('stage3:survival');
        const firstBeeId = ctx.world.bees.keys().next().value;
        if (firstBeeId) {
          ctx.removeBeeNow(firstBeeId, 'starvation');
        }
        events.push('stage3:captureSnapshot');
        captureDailySnapshot();
        events.push('stage3:resetCounters');
        for (const hive of ctx.world.hives.values()) {
          hive.dailyBirths = 0;
          hive.dailyDeaths = 0;
        }
        ctx.world.dailyEvents = createEmptyDailyEventCounters();
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount === 2400) {
          events.push('stage4-6:interactions');
          // Queue a newborn bee; it must NOT yet be in world.bees until Stage 7
          const countBefore = ctx.world.bees.size;
          const firstHiveId = ctx.world.hives.keys().next().value!;
          const queued = ctx.queueBeeBirth(firstHiveId, makeValidBeeGenome());
          expect(queued).toBe(true);
          expect(ctx.world.bees.size).toBe(countBefore);
        }
      },
    };

    const baseAnalytics = createTestAnalyticsProvider();
    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        ecology,
        analytics: {
          computeStatisticsSnapshot(snapshot, dayNumber) {
            const stats = baseAnalytics.computeStatisticsSnapshot(
              snapshot,
              dayNumber,
            );
            if (dayNumber === 1) {
              snapshotBeesAtDay1 = stats.beePopulation;
              starvationDeathsInDay1Snapshot = stats.events.beeStarvationDeaths;
            }
            return stats;
          },
        },
      },
      { seed: 11 },
    );

    engine.stepMany(2400);

    expect(events).toEqual([
      'stage2:lifespans',
      'stage3:survival',
      'stage3:captureSnapshot',
      'stage3:resetCounters',
      'stage4-6:interactions',
    ]);

    // Day 1 snapshot saw post-starvation bee count (45 - 1 = 44) and starvation counter = 1
    expect(snapshotBeesAtDay1).toBe(44);
    expect(starvationDeathsInDay1Snapshot).toBe(1);

    // After Stage 7 applied the pending newborn, Day 2 starts with 45 bees (44 + 1 newborn)
    const snap = engine.getSnapshot();
    expect(snap.bees.size).toBe(45);
    expect(snap.flowers.size).toBe(59);
    // Daily counters were reset before Stage 4-6; newborn applied in Stage 7 incremented Day 2 beeBirths to 1
    expect(snap.dailyEvents.beeStarvationDeaths).toBe(0);
    expect(snap.dailyEvents.flowerDeaths).toBe(0);
    expect(snap.dailyEvents.beeBirths).toBe(1);

    // Newborn starts at age 0, birthTime = 120, exemptFromDailySurvival = true
    const newborn = Array.from(snap.bees.values()).find((b) => b.birthTime === 120);
    expect(newborn).toBeDefined();
    expect(newborn!.age).toBe(0);
    expect(newborn!.exemptFromDailySurvival).toBe(true);
  });

  it('SIM-33: prevents overlapping simultaneous flower births within the same step', () => {
    let secondQueuedSameSpot = true;
    let nonOverlappingQueued = false;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount !== 1) return;
        const genome = makeValidFlowerGenome({ petalSize: 5 });
        const spot: Vec2 = { x: 50, z: 50 };
        expect(ctx.queueFlowerBirth(genome, spot)).toBe(true);
        // Same or overlapping spot in same step MUST be rejected
        secondQueuedSameSpot = ctx.queueFlowerBirth(genome, { x: 50.5, z: 50 });

        // Using ctx.findFlowerOffspringPosition MUST find a non-overlapping spot around pending birth
        const alt = ctx.findFlowerOffspringPosition(spot, 5);
        expect(alt).not.toBeNull();
        expect(distance2D(spot, alt!)).toBeGreaterThanOrEqual(
          getMinimumFlowerSpacing(5, 5) - 1e-9,
        );
        nonOverlappingQueued = ctx.queueFlowerBirth(genome, alt!);
      },
    };

    const engine = createSimulationEngine(
      {
        ecology,
        setupWorld: () => {
          // Empty world so (50, 50) is unobstructed
        },
      },
      { seed: 3 },
    );

    engine.step();
    expect(secondQueuedSameSpot).toBe(false);
    expect(nonOverlappingQueued).toBe(true);

    const snap = engine.getSnapshot();
    expect(snap.flowers.size).toBe(2);
    expect(snap.dailyEvents.flowerBirths).toBe(2);
  });

  it('enforces hive living and daily birth limits across simultaneous pending bee births without double-counting', () => {
    const observedResults: boolean[] = [];
    let effectivePopDuringStep = 0;
    let effectiveDailyDuringStep = 0;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount !== 1) return;
        const hiveId = ctx.world.hives.keys().next().value!;
        // Config has maxBeesPerHive = 5, initial = 2, maxDailyBirthsPerHive = 2
        // So only 2 births should be allowed (hitting daily limit before living limit 5).
        observedResults.push(ctx.queueBeeBirth(hiveId, makeValidBeeGenome()));
        observedResults.push(ctx.queueBeeBirth(hiveId, makeValidBeeGenome()));
        observedResults.push(ctx.queueBeeBirth(hiveId, makeValidBeeGenome()));
        effectivePopDuringStep = ctx.getEffectiveHivePopulation(hiveId);
        effectiveDailyDuringStep = ctx.getEffectiveHiveDailyBirths(hiveId);
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      {
        seed: 8,
        config: {
          population: {
            hiveCount: 1,
            initialBeesPerHive: 2,
            maxBeesPerHive: 5,
            maxDailyBirthsPerHive: 2,
            initialFlowerPatches: 0,
          },
        },
      },
    );

    engine.step();
    expect(observedResults).toEqual([true, true, false]);
    expect(effectivePopDuringStep).toBe(4);
    expect(effectiveDailyDuringStep).toBe(2);

    const snap = engine.getSnapshot();
    const hive = Array.from(snap.hives.values())[0]!;
    expect(snap.bees.size).toBe(4);
    expect(hive.dailyBirths).toBe(2);
    expect(snap.dailyEvents.beeBirths).toBe(2);
  });

  it('enforces maxBeesPerHive living cap across simultaneous pending births', () => {
    const results: boolean[] = [];

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount !== 1) return;
        const hiveId = ctx.world.hives.keys().next().value!;
        // Living = 4, maxBeesPerHive = 5, maxDailyBirthsPerHive = 20 -> only 1 birth allowed
        results.push(ctx.queueBeeBirth(hiveId, makeValidBeeGenome()));
        results.push(ctx.queueBeeBirth(hiveId, makeValidBeeGenome()));
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      {
        seed: 9,
        config: {
          population: {
            hiveCount: 1,
            initialBeesPerHive: 4,
            maxBeesPerHive: 5,
            maxDailyBirthsPerHive: 20,
            initialFlowerPatches: 0,
          },
        },
      },
    );

    engine.step();
    expect(results).toEqual([true, false]);
    expect(engine.getSnapshot().bees.size).toBe(5);
  });

  it('SIM-23, SIM-24, SIM-34: removed flowers vanish from spatial queries so targeting bees recover, and flowers/hives stay stationary', () => {
    let recovered = false;
    let removedFlowerId = '';

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans(ctx: SimulationStepContext) {
        if (ctx.world.clock.stepCount === 2 && removedFlowerId) {
          ctx.removeFlowerNow(removedFlowerId);
          // Idempotent second call must not double-count flowerDeaths
          ctx.removeFlowerNow(removedFlowerId);
        }
      },
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      updateBeesAndInteractions(ctx: SimulationStepContext) {
        const bee = Array.from(ctx.world.bees.values())[0];
        if (!bee) return;
        if (ctx.world.clock.stepCount === 1) {
          const nearby = ctx.queryFlowersInRadius(bee.position, 20);
          expect(nearby.length).toBe(1);
          bee.targetFlowerId = nearby[0]!.id;
          bee.state = 'travelling_to_flower';
          removedFlowerId = nearby[0]!.id;
        } else if (ctx.world.clock.stepCount === 2) {
          // Flower was removed in Stage 2 -> absent from world and spatial query
          expect(ctx.world.flowers.has(removedFlowerId)).toBe(false);
          expect(ctx.queryFlowersInRadius(bee.position, 20)).toEqual([]);
          if (bee.targetFlowerId && !ctx.world.flowers.has(bee.targetFlowerId)) {
            bee.targetFlowerId = null;
            bee.state = 'searching';
            recovered = true;
          }
        }
      },
    };

    const engine = createSimulationEngine(
      {
        ecology,
        setupWorld(world, helpers) {
          const hive = helpers.createHive({
            id: helpers.nextId('hive'),
            position: { x: 20, z: 20 },
            founderGenome: makeValidBeeGenome(),
          });
          helpers.addHive(hive);

          // Add flower directly to world.flowers to verify spatial index resync
          const flower = helpers.createFlower({
            id: helpers.nextId('flower'),
            genome: makeValidFlowerGenome(),
            position: { x: 30, z: 20 },
          });
          world.flowers.set(flower.id, flower);

          const bee = helpers.createBee({
            id: helpers.nextId('bee'),
            hiveId: hive.id,
            genome: makeValidBeeGenome(),
            position: hive.position,
          });
          helpers.addBee(bee);
        },
      },
      { seed: 12 },
    );

    const initialHivePos = Array.from(engine.getSnapshot().hives.values())[0]!
      .position;
    const initialFlowerPos = Array.from(
      engine.getSnapshot().flowers.values(),
    )[0]!.position;

    engine.step();
    // SIM-24: Hive and flower remain stationary
    expect(Array.from(engine.getSnapshot().hives.values())[0]!.position).toEqual(
      initialHivePos,
    );
    expect(
      Array.from(engine.getSnapshot().flowers.values())[0]!.position,
    ).toEqual(initialFlowerPos);

    engine.step();
    expect(recovered).toBe(true);
    expect(engine.getFlowerById(removedFlowerId)).toBeNull();
    expect(engine.getSnapshot().dailyEvents.flowerDeaths).toBe(1);
    expect(Array.from(engine.getSnapshot().bees.values())[0]!.state).toBe(
      'searching',
    );
  });
});

describe('read-only snapshot protection (FND-11)', () => {
  it('prevents external callers from mutating authoritative WorldState via snapshots or entity lookups', () => {
    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        analytics: createTestAnalyticsProvider(),
      },
      { seed: 55 },
    );

    const snap = engine.getSnapshot();
    const firstBeeId = snap.bees.keys().next().value!;
    const firstFlowerId = snap.flowers.keys().next().value!;
    const firstHiveId = snap.hives.keys().next().value!;

    // Snapshot maps reject mutation
    expect(snap.bees instanceof Map).toBe(true);
    expect(() => (snap.bees as Map<string, Bee>).clear()).toThrow(TypeError);
    expect(() => (snap.bees as Map<string, Bee>).delete(firstBeeId)).toThrow(
      TypeError,
    );
    expect(() => (snap.flowers as Map<string, Flower>).clear()).toThrow(
      TypeError,
    );
    expect(() => (snap.hives as Map<string, Hive>).clear()).toThrow(TypeError);

    // Snapshot clock, dailyEvents, and config are frozen
    expect(() => {
      (snap.clock as { day: number }).day = 999;
    }).toThrow(TypeError);
    expect(() => {
      (snap.dailyEvents as { beeBirths: number }).beeBirths = 999;
    }).toThrow(TypeError);
    expect(() => {
      (engine.getConfig().environment as { fieldWidth: number }).fieldWidth = 1;
    }).toThrow(TypeError);

    // Entities from snapshot and direct lookup helpers are deeply frozen
    const beeView = engine.getBeeById(firstBeeId)!;
    expect(() => {
      (beeView as Bee).carriedNectar = 999;
    }).toThrow(TypeError);
    expect(() => {
      (beeView.position as { x: number }).x = -50;
    }).toThrow(TypeError);
    expect(() => {
      (beeView.genome.preferredColor as { r: number }).r = 999;
    }).toThrow(TypeError);

    const flowerView = engine.getFlowerById(firstFlowerId)!;
    expect(() => {
      (flowerView as Flower).remainingNectarVisits = 0;
    }).toThrow(TypeError);
    expect(() => {
      (flowerView.genome.color as { g: number }).g = 999;
    }).toThrow(TypeError);

    const hiveView = engine.getHiveById(firstHiveId)!;
    expect(() => {
      (hiveView as Hive).dailyBirths = 999;
    }).toThrow(TypeError);

    const record = engine.getEntityById(firstBeeId);
    expect(record?.kind).toBe('bee');
    expect(engine.getEntityById(firstFlowerId)?.kind).toBe('flower');
    expect(engine.getEntityById(firstHiveId)?.kind).toBe('hive');
    expect(engine.getEntityById('non-existent-id')).toBeNull();

    // History array is frozen against external pushes
    const history = engine.getStatisticsHistory();
    expect(() => {
      (history as unknown[]).push({});
    }).toThrow(TypeError);

    // Authoritative world state remains untouched
    const freshSnap = engine.getSnapshot();
    expect(freshSnap.bees.size).toBe(45);
    expect(freshSnap.flowers.size).toBe(60);
    expect(freshSnap.hives.size).toBe(3);
    expect(freshSnap.clock.day).toBe(1);
    expect(freshSnap.bees.get(firstBeeId)!.carriedNectar).toBe(0);
    expect(freshSnap.flowers.get(firstFlowerId)!.remainingNectarVisits).toBe(
      DEFAULT_SIMULATION_CONFIG.nectar.dailyNectarVisitsPerFlower,
    );
  });
});
