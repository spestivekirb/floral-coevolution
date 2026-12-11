import { describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import {
  distance2D,
  getFlowerRadius,
  isWithinField,
} from '../../../src/shared/math.ts';
import type {
  BeeBirthQueueOutcome,
  Flower,
  FlowerBirthQueueOutcome,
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

describe('simulation clock, day phases, midnight/sunrise boundaries, and reset (SIM-13..SIM-18, §7.3)', () => {
  it('SIM-13..SIM-16 (V1 midnight boundary): fires biological boundary at midnight (step 2100) and sunrise hook at dawn (step 2400) without drift', () => {
    const boundaryDays: number[] = [];
    const sunriseSteps: number[] = [];
    const phasesSeenDuringUpdates = new Set<string>();

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(ctx, captureDailySnapshot) {
        boundaryDays.push(ctx.world.clock.biologicalDay - 1);
        captureDailySnapshot();
        for (const hive of ctx.world.hives.values()) {
          hive.dailyBirths = 0;
          hive.dailyDeaths = 0;
        }
        ctx.world.dailyEvents = createEmptyDailyEventCounters();
      },
      processSunrise(ctx) {
        sunriseSteps.push(ctx.world.clock.stepCount);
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
    expect(afterOne.clock.biologicalDay).toBe(1);
    expect(afterOne.clock.phase).toBe('dawn');
    expect(afterOne.clock.isDark).toBe(false);
    expect(afterOne.clock.isPostMidnightNight).toBe(false);
    for (const flower of afterOne.flowers.values()) {
      expect(flower.age).toBeCloseTo(0.05, 12);
    }
    expect(boundaryDays).toEqual([]);
    expect(sunriseSteps).toEqual([]);

    // Step to immediately before first midnight (step 2099, t = 104.95s)
    engine.stepMany(2098);
    const beforeMidnight = engine.getSnapshot();
    expect(beforeMidnight.clock.stepCount).toBe(2099);
    expect(beforeMidnight.clock.day).toBe(1);
    expect(beforeMidnight.clock.biologicalDay).toBe(1);
    expect(beforeMidnight.clock.phase).toBe('night');
    expect(beforeMidnight.clock.isDark).toBe(true);
    expect(beforeMidnight.clock.isPostMidnightNight).toBe(false);
    expect(boundaryDays).toEqual([]);
    expect(sunriseSteps).toEqual([]);

    // Step 2100 (t = 105s, first midnight): triggers biological daily boundary once, biologicalDay -> 2
    engine.step();
    const atMidnight1 = engine.getSnapshot();
    expect(atMidnight1.clock.stepCount).toBe(2100);
    expect(atMidnight1.clock.day).toBe(1);
    expect(atMidnight1.clock.biologicalDay).toBe(2);
    expect(atMidnight1.clock.stepOfDay).toBe(2100);
    expect(atMidnight1.clock.timeOfDay).toBe(105);
    expect(atMidnight1.clock.phase).toBe('night');
    expect(atMidnight1.clock.isDark).toBe(true);
    expect(atMidnight1.clock.isPostMidnightNight).toBe(true);
    expect(boundaryDays).toEqual([1]);
    expect(sunriseSteps).toEqual([]);

    // SIM-14: Step 2400 (t = 120s, Day 2 sunrise): lighting day -> 2, triggers processSunrise WITHOUT biological reset
    engine.stepMany(300);
    const atDay2 = engine.getSnapshot();
    expect(atDay2.clock.stepCount).toBe(2400);
    expect(atDay2.clock.day).toBe(2);
    expect(atDay2.clock.biologicalDay).toBe(2);
    expect(atDay2.clock.stepOfDay).toBe(0);
    expect(atDay2.clock.timeOfDay).toBe(0);
    expect(atDay2.clock.elapsedTime).toBe(120);
    expect(atDay2.clock.phase).toBe('dawn');
    expect(atDay2.clock.isDark).toBe(false);
    expect(atDay2.clock.isPostMidnightNight).toBe(false);
    expect(boundaryDays).toEqual([1]);
    expect(sunriseSteps).toEqual([2400]);

    expect(phasesSeenDuringUpdates).toEqual(
      new Set(['dawn', 'daylight', 'sunset', 'night']),
    );

    // SIM-15 & SIM-16: Advance 9 more days (total 10 days = 24,000 steps) with zero drift
    engine.stepMany(2400 * 9);
    const atDay11 = engine.getSnapshot();
    expect(atDay11.clock.stepCount).toBe(24000);
    expect(atDay11.clock.day).toBe(11);
    expect(atDay11.clock.biologicalDay).toBe(11);
    expect(atDay11.clock.stepOfDay).toBe(0);
    expect(atDay11.clock.timeOfDay).toBe(0);
    expect(atDay11.clock.elapsedTime).toBe(1200);
    expect(boundaryDays).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(sunriseSteps).toEqual([
      2400, 4800, 7200, 9600, 12000, 14400, 16800, 19200, 21600, 24000,
    ]);

    // History has Day 0 + biological Days 1..10 = 11 snapshots
    expect(engine.getStatisticsHistory().map((s) => s.day)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    ]);
  });

  it('derives midnight and sunrise steps dynamically for custom lighting schedules without resetting counters at sunrise', () => {
    const boundarySteps: number[] = [];
    const sunriseSteps: number[] = [];

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(ctx, captureDailySnapshot) {
        boundarySteps.push(ctx.world.clock.stepCount);
        captureDailySnapshot();
        for (const hive of ctx.world.hives.values()) {
          hive.dailyBirths = 0;
          hive.dailyDeaths = 0;
        }
        ctx.world.dailyEvents = createEmptyDailyEventCounters();
      },
      processSunrise(ctx) {
        sunriseSteps.push(ctx.world.clock.stepCount);
      },
      updateBeesAndInteractions(ctx) {
        // Record a post-midnight event between midnight (step 1050) and sunrise (step 1200)
        if (ctx.world.clock.stepCount === 1100) {
          ctx.world.dailyEvents.totalNectarCollected += 7;
        }
      },
    };

    // Custom 60s day: dawn 5, daylight 35, sunset 5, night 15 -> midnight 52.5s (step 1050), sunrise 60s (step 1200)
    const engine = createSimulationEngine(
      {
        genetics: createTestGeneticsProvider(),
        ecology,
        analytics: createTestAnalyticsProvider(),
      },
      {
        seed: 21,
        config: {
          time: {
            dayDuration: 60,
            dawnDuration: 5,
            daylightDuration: 35,
            sunsetDuration: 5,
            nightDuration: 15,
          },
        },
      },
    );

    engine.stepMany(1200);
    expect(boundarySteps).toEqual([1050]);
    expect(sunriseSteps).toEqual([1200]);
    // Sunrise must NOT reset biological counters accumulated after midnight
    expect(engine.getSnapshot().dailyEvents.totalNectarCollected).toBe(7);
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getSnapshot().clock.biologicalDay).toBe(2);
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
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount === 1) {
          expect(
            ctx.queueFlowerBirth(makeValidFlowerGenome(), { x: 50, z: 50 }),
          ).toBe('queued');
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

  it('TEST_PLAN §7.3 & §20.3: transitions lighting phases at exact V2 boundaries (15s, 75s, 90s, 105s, 120s) with midnight-based display time', () => {
    const engine = createSimulationEngine({}, { seed: 5 });

    // Dawn: [0, 15) -> steps 0..299, starts at Day 1, 00:15 (timeSinceMidnight = 15s)
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
    expect(engine.getSnapshot().clock.biologicalDay).toBe(1);
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(15, 10);
    engine.stepMany(299); // 14.95s
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(29.95, 10);

    // Daylight: [15, 75) -> steps 300..1499
    engine.step(); // step 300 = 15.0s (00:30)
    expect(engine.getSnapshot().clock.phase).toBe('daylight');
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(30, 10);
    engine.stepMany(1199); // step 1499 = 74.95s
    expect(engine.getSnapshot().clock.phase).toBe('daylight');

    // Sunset: [75, 90) -> steps 1500..1799
    engine.step(); // step 1500 = 75.0s (01:30)
    expect(engine.getSnapshot().clock.phase).toBe('sunset');
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(90, 10);
    engine.stepMany(299); // step 1799 = 89.95s
    expect(engine.getSnapshot().clock.phase).toBe('sunset');

    // Night (pre-midnight): [90, 105) -> steps 1800..2099
    engine.step(); // step 1800 = 90.0s (01:45)
    expect(engine.getSnapshot().clock.phase).toBe('night');
    expect(engine.getSnapshot().clock.isDark).toBe(true);
    expect(engine.getSnapshot().clock.isPostMidnightNight).toBe(false);
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(105, 10);
    engine.stepMany(299); // step 2099 = 104.95s (01:59)
    expect(engine.getSnapshot().clock.biologicalDay).toBe(1);
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(119.95, 10);

    // Night (post-midnight): [105, 120) -> steps 2100..2399
    engine.step(); // step 2100 = 105.0s (Day 2, 00:00)
    expect(engine.getSnapshot().clock.biologicalDay).toBe(2);
    expect(engine.getSnapshot().clock.day).toBe(1);
    expect(engine.getSnapshot().clock.phase).toBe('night');
    expect(engine.getSnapshot().clock.isDark).toBe(true);
    expect(engine.getSnapshot().clock.isPostMidnightNight).toBe(true);
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBe(0);
    engine.stepMany(299); // step 2399 = 119.95s (00:14)
    expect(engine.getSnapshot().clock.phase).toBe('night');
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(14.95, 10);

    // Next day Dawn: step 2400 = 120.0s (Day 2, 00:15 without biologicalDay increment or wrap)
    engine.step();
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getSnapshot().clock.biologicalDay).toBe(2);
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
    expect(engine.getSnapshot().clock.timeSinceMidnight).toBeCloseTo(15, 10);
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
  it('executes stages in exact ARCHITECTURE §7.4 order at midnight (step 2100) and captures daily snapshot before resets', () => {
    const events: string[] = [];
    let snapshotBeesAtDay1 = -1;
    let starvationDeathsInDay1Snapshot = -1;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans(ctx) {
        if (ctx.world.clock.stepCount === 2100) {
          events.push('stage2:lifespans');
          // Kill one flower on the exact midnight boundary to verify Stage 2 runs before Stage 3 snapshot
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
      processSunrise() {
        events.push('stage3:sunrise');
      },
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount === 2100) {
          events.push('stage4-6:interactions');
          // Queue a newborn bee during darkness; it must NOT yet be in world.bees until Stage 7
          const countBefore = ctx.world.bees.size;
          const firstHiveId = ctx.world.hives.keys().next().value!;
          const outcome = ctx.queueBeeBirth(firstHiveId, makeValidBeeGenome());
          expect(outcome).toBe('queued');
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

    // V1 refinement: biological day 1 completes at midnight (step 2100, t = 105s) instead of 2400
    engine.stepMany(2100);

    expect(events).toEqual([
      'stage2:lifespans',
      'stage3:survival',
      'stage3:captureSnapshot',
      'stage3:resetCounters',
      'stage4-6:interactions',
    ]);

    // Biological Day 1 snapshot saw post-starvation bee count (45 - 1 = 44) and starvation counter = 1
    expect(snapshotBeesAtDay1).toBe(44);
    expect(starvationDeathsInDay1Snapshot).toBe(1);

    // After Stage 7 applied the pending newborn, biological Day 2 starts with 45 bees (44 + 1 newborn)
    const snap = engine.getSnapshot();
    expect(snap.bees.size).toBe(45);
    expect(snap.flowers.size).toBe(59);
    // Daily counters were reset before Stage 4-6; newborn applied in Stage 7 incremented biological Day 2 beeBirths to 1
    expect(snap.dailyEvents.beeStarvationDeaths).toBe(0);
    expect(snap.dailyEvents.flowerDeaths).toBe(0);
    expect(snap.dailyEvents.beeBirths).toBe(1);

    // Newborn born at midnight (t = 105s, isDark === true) starts at age 0, exempt, and resting_in_hive
    const newborn = Array.from(snap.bees.values()).find((b) => b.birthTime === 105);
    expect(newborn).toBeDefined();
    expect(newborn!.age).toBe(0);
    expect(newborn!.exemptFromDailySurvival).toBe(true);
    expect(newborn!.state).toBe('resting_in_hive');
  });

  it('spawns daytime newborn bees in searching state and darkness newborn bees in resting_in_hive state', () => {
    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        const hiveId = ctx.world.hives.keys().next().value!;
        // Step 500 = 25s (daylight, isDark === false)
        // Step 1800 = 90s (night, isDark === true)
        if (ctx.world.clock.stepCount === 500 || ctx.world.clock.stepCount === 1800) {
          expect(ctx.queueBeeBirth(hiveId, makeValidBeeGenome())).toBe('queued');
        }
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      {
        seed: 19,
        config: {
          population: {
            hiveCount: 1,
            initialBeesPerHive: 1,
            maxBeesPerHive: 10,
            maxDailyBirthsPerHive: 10,
            initialFlowerPatches: 0,
          },
        },
      },
    );

    engine.stepMany(500);
    const daytimeNewborn = Array.from(engine.getSnapshot().bees.values()).find(
      (b) => b.birthTime === 25,
    );
    expect(daytimeNewborn).toBeDefined();
    expect(daytimeNewborn!.state).toBe('searching');
    expect(daytimeNewborn!.exemptFromDailySurvival).toBe(true);

    engine.stepMany(1300); // step 1800 = 90s (night begins)
    const nightNewborn = Array.from(engine.getSnapshot().bees.values()).find(
      (b) => b.birthTime === 90,
    );
    expect(nightNewborn).toBeDefined();
    expect(nightNewborn!.state).toBe('resting_in_hive');
    expect(nightNewborn!.exemptFromDailySurvival).toBe(true);
  });

  it('SIM-33: prevents overlapping simultaneous flower births within the same step', () => {
    let secondOutcome: FlowerBirthQueueOutcome = 'queued';
    let nonOverlappingOutcome: FlowerBirthQueueOutcome = 'invalid_position';

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount !== 1) return;
        const genome = makeValidFlowerGenome({ petalSize: 5 });
        const spot: Vec2 = { x: 50, z: 50 };
        expect(ctx.queueFlowerBirth(genome, spot)).toBe('queued');
        // Same or overlapping spot in same step MUST be rejected as invalid_position
        secondOutcome = ctx.queueFlowerBirth(genome, { x: 50.5, z: 50 });

        // Using ctx.findFlowerOffspringPosition MUST find a non-overlapping spot around pending birth
        const alt = ctx.findFlowerOffspringPosition(spot, 5);
        expect(alt).not.toBeNull();
        expect(distance2D(spot, alt!)).toBeGreaterThanOrEqual(
          getMinimumFlowerSpacing(5, 5) - 1e-9,
        );
        nonOverlappingOutcome = ctx.queueFlowerBirth(genome, alt!);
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
    expect(secondOutcome).toBe('invalid_position');
    expect(nonOverlappingOutcome).toBe('queued');

    const snap = engine.getSnapshot();
    expect(snap.flowers.size).toBe(2);
    expect(snap.dailyEvents.flowerBirths).toBe(2);
  });

  it('enforces hive living and daily birth limits across simultaneous pending bee births without double-counting', () => {
    const observedResults: BeeBirthQueueOutcome[] = [];
    let effectivePopDuringStep = 0;
    let effectiveDailyDuringStep = 0;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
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
    expect(observedResults).toEqual([
      'queued',
      'queued',
      'hive_daily_birth_limit',
    ]);
    expect(effectivePopDuringStep).toBe(4);
    expect(effectiveDailyDuringStep).toBe(2);

    const snap = engine.getSnapshot();
    const hive = Array.from(snap.hives.values())[0]!;
    expect(snap.bees.size).toBe(4);
    expect(hive.dailyBirths).toBe(2);
    expect(snap.dailyEvents.beeBirths).toBe(2);
  });

  it('enforces maxBeesPerHive living cap across simultaneous pending births', () => {
    const results: BeeBirthQueueOutcome[] = [];

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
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
    expect(results).toEqual(['queued', 'hive_population_limit']);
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
      processSunrise() {},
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
    expect(() =>
      (snap.bees as unknown as Map<string, unknown>).clear(),
    ).toThrow(TypeError);
    expect(() =>
      (snap.bees as unknown as Map<string, unknown>).delete(firstBeeId),
    ).toThrow(TypeError);
    expect(() => (snap.flowers as Map<string, Flower>).clear()).toThrow(
      TypeError,
    );
    expect(() => (snap.hives as Map<string, Hive>).clear()).toThrow(TypeError);

    // Snapshot clock, dailyEvents, and config are frozen
    expect(() => {
      (snap.clock as { day: number }).day = 999;
    }).toThrow(TypeError);
    expect(() => {
      (snap.clock as { biologicalDay: number }).biologicalDay = 999;
    }).toThrow(TypeError);
    expect(() => {
      (snap.clock as { isDark: boolean }).isDark = true;
    }).toThrow(TypeError);
    expect(() => {
      (snap.clock as { isPostMidnightNight: boolean }).isPostMidnightNight = true;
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
      (beeView as { carriedNectar: number }).carriedNectar = 999;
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

  it('exposes Bee.visitedFlowerIdsToday as a frozen insertion-ordered readonly array in snapshots', () => {
    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        const bee = Array.from(ctx.world.bees.values())[0];
        if (!bee) return;
        if (ctx.world.clock.stepCount === 1) {
          bee.visitedFlowerIdsToday.add('flower-9');
          bee.visitedFlowerIdsToday.add('flower-2');
          bee.visitedFlowerIdsToday.add('flower-9');
        } else if (ctx.world.clock.stepCount === 2) {
          bee.visitedFlowerIdsToday.add('flower-5');
        }
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      {
        seed: 61,
        config: {
          population: {
            hiveCount: 1,
            initialBeesPerHive: 1,
            initialFlowerPatches: 0,
          },
        },
      },
    );

    engine.step();
    const snap1 = engine.getSnapshot();
    const beeSnap1 = Array.from(snap1.bees.values())[0]!;
    expect(Array.isArray(beeSnap1.visitedFlowerIdsToday)).toBe(true);
    expect(Object.isFrozen(beeSnap1.visitedFlowerIdsToday)).toBe(true);
    expect(beeSnap1.visitedFlowerIdsToday).toEqual(['flower-9', 'flower-2']);
    expect(() => {
      (beeSnap1.visitedFlowerIdsToday as string[]).push('flower-99');
    }).toThrow(TypeError);

    engine.step();
    const snap2 = engine.getSnapshot();
    const beeSnap2 = Array.from(snap2.bees.values())[0]!;
    expect(beeSnap2.visitedFlowerIdsToday).toEqual([
      'flower-9',
      'flower-2',
      'flower-5',
    ]);
    // Previous snapshot remains isolated from subsequent mutations
    expect(beeSnap1.visitedFlowerIdsToday).toEqual(['flower-9', 'flower-2']);
  });
});

describe('global flower and bee population caps (DESIGN §9.1, TEST_PLAN §20.4)', () => {
  it('caps initial flower patches with partial final patch and distributes initial bees evenly across hives while excluding hives from caps', () => {
    // Low flower cap = 5 (one full patch of 3 + one partial patch of 2) and cap = 1 for bees across 3 hives
    const engineLow = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      {
        seed: 101,
        config: {
          population: { maxFlowers: 5, maxBees: 1 },
        },
      },
    );
    const snapLow = engineLow.getSnapshot();
    expect(snapLow.hives.size).toBe(3);
    expect(snapLow.flowers.size).toBe(5);
    expect(snapLow.bees.size).toBe(1);

    // Patch 0 has 3 identical flowers; partial patch 1 has 2 identical flowers
    const flowers = Array.from(snapLow.flowers.values());
    expect(flowers[1]!.genome).toEqual(flowers[0]!.genome);
    expect(flowers[2]!.genome).toEqual(flowers[0]!.genome);
    expect(flowers[4]!.genome).toEqual(flowers[3]!.genome);

    // Hive worker counts: [1, 0, 0]
    const hiveIdsLow = Array.from(snapLow.hives.keys());
    const countsLow = hiveIdsLow.map(
      (id) =>
        Array.from(snapLow.bees.values()).filter((b) => b.hiveId === id).length,
    );
    expect(countsLow).toEqual([1, 0, 0]);

    // Low flower cap = 1 and bee cap = 5 across 3 hives -> [2, 2, 1]
    const engineFive = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      {
        seed: 101,
        config: {
          population: { maxFlowers: 1, maxBees: 5 },
        },
      },
    );
    const snapFive = engineFive.getSnapshot();
    expect(snapFive.hives.size).toBe(3);
    expect(snapFive.flowers.size).toBe(1);
    expect(snapFive.bees.size).toBe(5);
    const countsFive = Array.from(snapFive.hives.keys()).map(
      (id) =>
        Array.from(snapFive.bees.values()).filter((b) => b.hiveId === id).length,
    );
    expect(countsFive).toEqual([2, 2, 1]);

    // Same seed reproduces identical capped initialization
    const engineFiveRepeat = createSimulationEngine(
      { genetics: createTestGeneticsProvider() },
      {
        seed: 101,
        config: {
          population: { maxFlowers: 1, maxBees: 5 },
        },
      },
    );
    expect(serializeSnapshot(engineFive.getSnapshot())).toBe(
      serializeSnapshot(engineFiveRepeat.getSnapshot()),
    );
  });

  it('enforces global flower and bee caps across same-step pending births with distinct outcomes', () => {
    const flowerOutcomes: FlowerBirthQueueOutcome[] = [];
    const beeOutcomes: BeeBirthQueueOutcome[] = [];
    let effectiveFlowersBefore = 0;
    let effectiveFlowersAfter = 0;
    let canAdmitFlowerAfter = true;
    let effectiveBeesBefore = 0;
    let effectiveBeesAfter = 0;
    let canAdmitBeeAfter = true;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        if (ctx.world.clock.stepCount !== 1) return;
        const hiveIds = Array.from(ctx.world.hives.keys());
        const hiveA = hiveIds[0]!;
        const hiveB = hiveIds[1]!;

        // Flowers: 1 living, maxFlowers = 2 -> first queues, second rejects as population_cap (even on overlapping spot)
        effectiveFlowersBefore = ctx.getEffectiveFlowerPopulation();
        expect(ctx.canAdmitFlowerBirth()).toBe(true);
        flowerOutcomes.push(
          ctx.queueFlowerBirth(makeValidFlowerGenome(), { x: 50, z: 50 }),
        );
        effectiveFlowersAfter = ctx.getEffectiveFlowerPopulation();
        canAdmitFlowerAfter = ctx.canAdmitFlowerBirth();
        flowerOutcomes.push(
          ctx.queueFlowerBirth(makeValidFlowerGenome(), { x: 70, z: 70 }),
        );
        flowerOutcomes.push(
          ctx.queueFlowerBirth(makeValidFlowerGenome(), { x: 50, z: 50 }),
        );

        // Bees: 2 living across 2 hives, maxBees = 3, maxBeesPerHive = 50, maxDailyBirthsPerHive = 20
        // First birth at hiveA reserves global capacity; second birth at hiveB must hit global_population_cap
        effectiveBeesBefore = ctx.getEffectiveBeePopulation();
        expect(ctx.canAdmitBeeBirth(hiveA)).toBe(true);
        expect(ctx.canAdmitBeeBirth(hiveB)).toBe(true);
        beeOutcomes.push(ctx.queueBeeBirth(hiveA, makeValidBeeGenome()));
        effectiveBeesAfter = ctx.getEffectiveBeePopulation();
        canAdmitBeeAfter = ctx.canAdmitBeeBirth(hiveB);
        beeOutcomes.push(ctx.queueBeeBirth(hiveB, makeValidBeeGenome()));
        beeOutcomes.push(ctx.queueBeeBirth('missing-hive', makeValidBeeGenome()));
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      {
        seed: 202,
        config: {
          population: {
            initialFlowerPatches: 1,
            flowersPerInitialPatch: 1,
            hiveCount: 2,
            initialBeesPerHive: 1,
            maxBeesPerHive: 50,
            maxDailyBirthsPerHive: 20,
            maxFlowers: 2,
            maxBees: 3,
          },
        },
      },
    );

    engine.step();

    expect(effectiveFlowersBefore).toBe(1);
    expect(effectiveFlowersAfter).toBe(2);
    expect(canAdmitFlowerAfter).toBe(false);
    expect(flowerOutcomes).toEqual([
      'queued',
      'population_cap',
      'population_cap',
    ]);

    expect(effectiveBeesBefore).toBe(2);
    expect(effectiveBeesAfter).toBe(3);
    expect(canAdmitBeeAfter).toBe(false);
    expect(beeOutcomes).toEqual([
      'queued',
      'global_population_cap',
      'missing_hive',
    ]);

    const snap = engine.getSnapshot();
    expect(snap.flowers.size).toBe(2);
    expect(snap.bees.size).toBe(3);
  });

  it('supports live cap updates without killing existing organisms, rejects invalid values atomically, and persists across reset', () => {
    let attemptedFlowerOutcome: FlowerBirthQueueOutcome | null = null;
    let attemptedBeeOutcome: BeeBirthQueueOutcome | null = null;
    let tryBirths = false;

    const ecology: EcologyStepDelegate = {
      processExpiredLifespans() {},
      processDailyBoundary(_ctx, capture) {
        capture();
      },
      processSunrise() {},
      updateBeesAndInteractions(ctx) {
        if (!tryBirths) return;
        const hiveId = ctx.world.hives.keys().next().value!;
        attemptedFlowerOutcome = ctx.queueFlowerBirth(
          makeValidFlowerGenome(),
          { x: 50, z: 50 },
        );
        attemptedBeeOutcome = ctx.queueBeeBirth(hiveId, makeValidBeeGenome());
      },
    };

    const engine = createSimulationEngine(
      { genetics: createTestGeneticsProvider(), ecology },
      { seed: 303 },
    );

    expect(engine.getPopulationCaps()).toEqual({ maxFlowers: 2000, maxBees: 2000 });
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);

    // Reject invalid cap updates without mutating active limits (including atomic partial failure)
    expect(engine.setPopulationCaps({})).toBe(false);
    expect(engine.setPopulationCaps({ maxFlowers: 0 })).toBe(false);
    expect(engine.setPopulationCaps({ maxFlowers: -5 })).toBe(false);
    expect(engine.setPopulationCaps({ maxFlowers: 2001 })).toBe(false);
    expect(engine.setPopulationCaps({ maxFlowers: 10.5 })).toBe(false);
    expect(engine.setPopulationCaps({ maxBees: Number.NaN })).toBe(false);
    expect(engine.setPopulationCaps({ maxBees: Number.POSITIVE_INFINITY })).toBe(
      false,
    );
    expect(engine.setPopulationCaps({ maxFlowers: 100, maxBees: 2001 })).toBe(
      false,
    );
    expect(engine.getPopulationCaps()).toEqual({ maxFlowers: 2000, maxBees: 2000 });

    // Lower maxFlowers below current 60 without killing existing flowers or affecting maxBees
    expect(engine.setPopulationCaps({ maxFlowers: 10 })).toBe(true);
    expect(engine.getPopulationCaps()).toEqual({ maxFlowers: 10, maxBees: 2000 });
    expect(engine.getSnapshot().config.population.maxFlowers).toBe(10);
    expect(engine.getSnapshot().config.population.maxBees).toBe(2000);
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);

    // Lower maxBees below current 45 without killing existing bees
    expect(engine.setPopulationCaps({ maxBees: 10 })).toBe(true);
    expect(engine.getSnapshot().bees.size).toBe(45);

    // While live counts exceed caps, births are rejected (not queued/deferred)
    tryBirths = true;
    engine.step();
    expect(attemptedFlowerOutcome).toBe('population_cap');
    expect(attemptedBeeOutcome).toBe('global_population_cap');
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);

    // Raising caps permits future births without replaying earlier blocked attempts
    tryBirths = false;
    expect(engine.setPopulationCaps({ maxFlowers: 100, maxBees: 100 })).toBe(true);
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);

    tryBirths = true;
    engine.step();
    expect(attemptedFlowerOutcome).toBe('queued');
    expect(attemptedBeeOutcome).toBe('queued');
    expect(engine.getSnapshot().flowers.size).toBe(61);
    expect(engine.getSnapshot().bees.size).toBe(46);

    // Active live caps persist across reset() and cap initial populations on restart
    tryBirths = false;
    expect(engine.setPopulationCaps({ maxFlowers: 7, maxBees: 8 })).toBe(true);
    engine.reset();
    const afterReset = engine.getSnapshot();
    expect(afterReset.config.population.maxFlowers).toBe(7);
    expect(afterReset.config.population.maxBees).toBe(8);
    expect(afterReset.flowers.size).toBe(7);
    expect(afterReset.bees.size).toBe(8);
    expect(afterReset.hives.size).toBe(3);
  });
});
