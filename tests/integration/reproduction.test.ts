/**
 * Independent integration tests for INT-03 (Complete Bee Reproduction Cycle)
 * and INT-06 (Simultaneous Hive Population & Daily Birth Limits)
 * (TEST_PLAN.md §11, DESIGN.md §9).
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  REFERENCE_BEE_GENOME,
  beeGenomeViolations,
  createConstantRng,
  createRealEngine,
} from '../fixtures/index.ts';

describe('INT-03 — Complete Bee Reproduction Cycle', () => {
  it('deposits nectar, consumes reproduction credit, spawns valid mutated offspring at hive, and starts offspring participating on the next step', () => {
    let hiveId = '';
    let parentId = '';

    const engine = createRealEngine({
      seed: 'int-03-bee-repro',
      // 0.1 -> 50% bee reproduction probability succeeds; 0-pt physical mutation (0.1 < 0.2)
      createRng: () => createConstantRng(0.1),
      setupWorld: (_world, h) => {
        hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 40, z: 40 },
            founderGenome: REFERENCE_BEE_GENOME,
          }),
        );

        parentId = h.nextId('bee');
        const parent = h.createBee({
          id: parentId,
          hiveId,
          genome: REFERENCE_BEE_GENOME,
          // Start slightly away from hive in returning_to_hive state with 7 carried nectar
          position: { x: 40.02, z: 40 },
        });
        parent.state = 'returning_to_hive';
        parent.carriedNectar = 7;
        h.addBee(parent);
      },
    });

    const monitor = new ContinuousInvariantMonitor();
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);

    // Step 1: parent arrives at hive, deposits 7 nectar, attempts 1 reproduction (cost 5 -> 2 credit left),
    // Stage 7 spawns newborn at hive with age=0, exemptFromDailySurvival=true.
    engine.step();
    const snap1 = engine.getSnapshot();
    expect(snap1.bees.size).toBe(2);
    expect(snap1.hives.get(hiveId)!.totalDepositedNectar).toBe(7);
    expect(snap1.hives.get(hiveId)!.dailyBirths).toBe(1);
    expect(snap1.dailyEvents.beeBirths).toBe(1);

    const parentAfter = snap1.bees.get(parentId)!;
    expect(parentAfter.carriedNectar).toBe(0);
    expect(parentAfter.depositedNectarCredit).toBe(2);
    expect(parentAfter.offspringCount).toBe(1);
    expect(parentAfter.state).toBe('searching');

    const child = Array.from(snap1.bees.values()).find((b) => b.id !== parentId)!;
    expect(child).toBeDefined();
    expect(child.hiveId).toBe(hiveId);
    expect(child.age).toBe(0);
    expect(child.birthTime).toBeCloseTo(0.05, 10);
    expect(child.carriedNectar).toBe(0);
    expect(child.depositedNectarCredit).toBe(0);
    expect(child.exemptFromDailySurvival).toBe(true);
    expect(child.position).toEqual({ x: 40, z: 40 });
    expect(beeGenomeViolations(child.genome)).toEqual([]);

    expect(monitor.check(snap1, engine.getStatisticsHistory())).toEqual([]);

    // Step 2: newborn begins participating (moves away from hive while searching/exploring, age=0.05)
    engine.step();
    const snap2 = engine.getSnapshot();
    const childStep2 = snap2.bees.get(child.id)!;
    expect(childStep2.age).toBeCloseTo(0.05, 10);
    const movedDist = Math.hypot(
      childStep2.position.x - 40,
      childStep2.position.z - 40,
    );
    expect(movedDist).toBeGreaterThan(0);
    expect(monitor.check(snap2, engine.getStatisticsHistory())).toEqual([]);
  });
});

describe('INT-06 — Simultaneous Population and Daily Birth Limits', () => {
  it('enforces maxBeesPerHive (50) across multiple simultaneous deposits in the same step without queueing', () => {
    let hiveId = '';

    const engine = createRealEngine({
      seed: 'int-06-living-cap',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_world, h) => {
        hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 50, z: 50 },
            founderGenome: REFERENCE_BEE_GENOME,
          }),
        );

        // 48 living bees; 4 of them deposit 10 nectar each simultaneously -> 8 attempts, only 2 slots free
        for (let i = 0; i < 48; i += 1) {
          const bee = h.createBee({
            id: h.nextId('bee'),
            hiveId,
            genome: REFERENCE_BEE_GENOME,
            position: { x: 50, z: 50 },
          });
          if (i < 4) {
            bee.state = 'depositing';
            bee.carriedNectar = 10;
          }
          h.addBee(bee);
        }
      },
    });

    const monitor = new ContinuousInvariantMonitor();
    engine.step();

    const snap = engine.getSnapshot();
    expect(snap.bees.size).toBe(50);
    expect(snap.hives.get(hiveId)!.dailyBirths).toBe(2);
    expect(snap.dailyEvents.beeBirths).toBe(2);
    expect(snap.dailyEvents.beeReproductionLimitFailures).toBe(6);
    expect(monitor.check(snap, engine.getStatisticsHistory())).toEqual([]);

    // Subsequent steps must not release any queued/deferred births
    engine.stepMany(10);
    expect(engine.getSnapshot().bees.size).toBe(50);
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
  });

  it('enforces maxDailyBirthsPerHive (20) across simultaneous deposits and resets daily counter on the next day', () => {
    let hiveId = '';

    const engine = createRealEngine({
      seed: 'int-06-daily-cap',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_world, h) => {
        hiveId = h.nextId('hive');
        const hive = h.createHive({
          id: hiveId,
          position: { x: 50, z: 50 },
          founderGenome: REFERENCE_BEE_GENOME,
        });
        hive.dailyBirths = 18; // only 2 daily births remaining today
        h.addHive(hive);

        // 3 bees depositing 10 nectar each simultaneously -> 6 attempts, only 2 permitted
        for (let i = 0; i < 3; i += 1) {
          const bee = h.createBee({
            id: h.nextId('bee'),
            hiveId,
            genome: REFERENCE_BEE_GENOME,
            position: { x: 50, z: 50 },
          });
          bee.state = 'depositing';
          bee.carriedNectar = 10;
          bee.dailyNectarCollected = 10;
          bee.lifetimeNectarCollected = 10;
          h.addBee(bee);
        }
      },
    });

    const monitor = new ContinuousInvariantMonitor();
    engine.step();

    const snap1 = engine.getSnapshot();
    expect(snap1.bees.size).toBe(5); // 3 existing + 2 newborns
    expect(snap1.hives.get(hiveId)!.dailyBirths).toBe(20);
    expect(snap1.dailyEvents.beeBirths).toBe(2);
    expect(snap1.dailyEvents.beeReproductionLimitFailures).toBe(4);
    expect(monitor.check(snap1, engine.getStatisticsHistory())).toEqual([]);

    // Advance across Day 1 boundary (2399 more steps)
    engine.stepMany(2399);
    const snapDay2 = engine.getSnapshot();
    expect(snapDay2.clock.day).toBe(2);
    expect(snapDay2.hives.get(hiveId)!.dailyBirths).toBe(0);
    // Day 1 historical snapshot captured dailyBirths === 20 before reset
    const day1Stats = engine.getStatisticsHistory()[1]!;
    expect(day1Stats.hives[0]!.dailyBirths).toBe(20);
    expect(day1Stats.events.beeReproductionLimitFailures).toBe(4);
    expect(monitor.check(snapDay2, engine.getStatisticsHistory())).toEqual([]);
  });
});
