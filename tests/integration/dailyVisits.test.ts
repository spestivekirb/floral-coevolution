/**
 * Independent integration tests for V2 Daily Flower Visit History
 * (TEST_PLAN.md §20.2, DESIGN.md §6.4, §6.6, §10.3, ARCHITECTURE.md §5.4).
 *
 * Uses real production simulation subsystems with controlled worlds and
 * deterministic RNG doubles.
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createConstantRng,
  createRealEngine,
  createScriptedRng,
  formatViolations,
  makeBeeGenome,
  makeFlowerGenome,
} from '../fixtures/index.ts';

describe('V2 §20.2 — Daily Flower Visit History', () => {
  it('excludes previously visited flowers for that bee until midnight while allowing other bees and distinct identical-genome flowers', () => {
    const red = { r: 240, g: 30, b: 30 };
    const beeGenome = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5, // 16.11 units
    });
    // nectarProduction=1 (4 + 6 + 8 + 2 = 20? wait: 6+6+6+2=20) so carried nectar stays below return threshold (5)
    const flowerGenome = makeFlowerGenome({
      color: red,
      petalSize: 6,
      corollaDepth: 6,
      corollaWidth: 6,
      nectarProduction: 1,
      reproductiveInvestment: 0, // no new flower spawns during visit ordering check
    });

    let hiveId = '';
    let bee1Id = '';
    let bee2Id = '';
    let flowerAId = '';
    let flowerBId = '';
    let flowerCId = '';

    const engine = createRealEngine({
      seed: 'v2-daily-visits-core',
      createRng: () => createConstantRng(0.01),
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 10 }, founderGenome: beeGenome }));

        // Three distinct flowers with IDENTICAL genomes
        flowerAId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flowerAId, genome: flowerGenome, position: { x: 50, z: 50 } }));

        flowerBId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flowerBId, genome: flowerGenome, position: { x: 53, z: 50 } }));

        flowerCId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flowerCId, genome: flowerGenome, position: { x: 56, z: 50 } }));

        // Bee 1 starts finishing a visit to Flower A on step 1
        bee1Id = h.nextId('bee');
        const bee1 = h.createBee({ id: bee1Id, hiveId, genome: beeGenome, position: { x: 50, z: 50 } });
        bee1.state = 'handling_flower';
        bee1.targetFlowerId = flowerAId;
        bee1.handlingRemaining = 0.05;
        h.addBee(bee1);

        // Bee 2 starts near Flower A in searching state (must still be allowed to visit Flower A!)
        bee2Id = h.nextId('bee');
        const bee2 = h.createBee({ id: bee2Id, hiveId, genome: beeGenome, position: { x: 50, z: 50.5 } });
        h.addBee(bee2);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Step 1: Bee 1 completes visit to A
    engine.step();
    const snap1 = engine.getSnapshot();
    expect(snap1.bees.get(bee1Id)!.visitedFlowerIdsToday).toEqual([flowerAId]);

    // Track every flower target Bee 1 selects for the rest of the morning (300 steps = 15s)
    const bee1TargetsAfterA: string[] = [];
    let bee2VisitedA = false;

    for (let s = 2; s <= 400; s += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      const bee1 = snap.bees.get(bee1Id)!;
      const bee2 = snap.bees.get(bee2Id)!;

      if (bee1.targetFlowerId !== null && bee1TargetsAfterA[bee1TargetsAfterA.length - 1] !== bee1.targetFlowerId) {
        bee1TargetsAfterA.push(bee1.targetFlowerId);
      }
      if (bee2.visitedFlowerIdsToday.includes(flowerAId)) {
        bee2VisitedA = true;
      }

      if (s % 50 === 0) {
        const violations = monitor.check(snap, engine.getStatisticsHistory());
        expect(violations, formatViolations(violations)).toEqual([]);
      }
    }

    const snapAfter = engine.getSnapshot();
    const bee1After = snapAfter.bees.get(bee1Id)!;

    // Bee 1 visited A, then B and C (distinct identical-genome flowers), and NEVER re-selected A, B, or C!
    expect(bee1TargetsAfterA).not.toContain(flowerAId);
    expect(bee1After.visitedFlowerIdsToday).toContain(flowerAId);
    expect(bee1After.visitedFlowerIdsToday).toContain(flowerBId);
    expect(bee1After.visitedFlowerIdsToday).toContain(flowerCId);
    expect(bee1After.visitedFlowerIdsToday).toHaveLength(3);

    // Once all 3 eligible flowers are visited, Bee 1 explores without ever selecting any of them again
    for (let s = 0; s < 100; s += 1) {
      engine.step();
      const bee1Now = engine.getBeeById(bee1Id)!;
      expect(bee1Now.targetFlowerId).toBeNull();
      expect(bee1Now.state).toBe('searching');
    }

    // Bee 2 (different bee) WAS able to visit Flower A
    expect(bee2VisitedA).toBe(true);
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
  });

  it('records completed depleted/failed visits, excludes abandoned trips and cancelled handling, and blocks duplicate resolution with zero interaction or RNG effects', () => {
    const red = { r: 220, g: 40, b: 40 };
    // Bee with bodyWidth=1 and flower with corollaWidth=10 -> widthCompat = 0 -> extraction=0, pollen=0, repro=0!
    const mismatchBee = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 1,
      bodyWidth: 1,
      flightSpeed: 8,
      detectionRadius: 10,
    });
    const depletedFailFlower = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 4,
      corollaWidth: 10,
      nectarProduction: 1,
      reproductiveInvestment: 0.5,
    });
    const perfectBee = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    const perfectFlower = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0.5,
    });

    // Part A: Completed depleted/failed visit IS recorded; abandoned travel & cancelled handling are NOT
    let beeFailedId = '';
    let beeAbandonedTravelId = '';
    let beeCancelledHandlingId = '';
    let depletedFlowerId = '';
    let dyingFlowerId = '';
    let cancelledFlowerId = '';

    const engineA = createRealEngine({
      seed: 'v2-visit-outcomes',
      createRng: () => createConstantRng(0.99), // all probabilistic rolls fail
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 50 }, founderGenome: perfectBee }));

        depletedFlowerId = h.nextId('flower');
        const dep = h.createFlower({ id: depletedFlowerId, genome: depletedFailFlower, position: { x: 50, z: 50 } });
        dep.remainingNectarVisits = 0; // depleted
        h.addFlower(dep);

        // Flower that expires from lifespan on step 1 while bee is still en route
        dyingFlowerId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: dyingFlowerId,
            genome: perfectFlower,
            position: { x: 60, z: 50 },
            birthTime: -359.95, // age reaches 360s on step 1 -> dies before arrival
          }),
        );

        // Flower being handled by a quota-satisfied bee that must abort for predictive return on step 1
        cancelledFlowerId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: cancelledFlowerId, genome: perfectFlower, position: { x: 90, z: 50 } }));

        // Bee 1 finishes depleted & all-failed visit on step 1
        beeFailedId = h.nextId('bee');
        const b1 = h.createBee({ id: beeFailedId, hiveId, genome: mismatchBee, position: { x: 50, z: 50 } });
        b1.state = 'handling_flower';
        b1.targetFlowerId = depletedFlowerId;
        b1.handlingRemaining = 0.05;
        h.addBee(b1);

        // Bee 2 travelling to dyingFlowerId (abandoned trip)
        beeAbandonedTravelId = h.nextId('bee');
        const b2 = h.createBee({ id: beeAbandonedTravelId, hiveId, genome: perfectBee, position: { x: 55, z: 50 } });
        b2.state = 'travelling_to_flower';
        b2.targetFlowerId = dyingFlowerId;
        h.addBee(b2);

        // Bee 3 handling cancelledFlowerId with quota already met, far from hive:
        // Wait — at t=0.05s there is plenty of time before darkness, so let's instead test cancelled handling
        // across midnight in a dedicated check below! Here check an ongoing handling that hasn't finished yet.
        beeCancelledHandlingId = h.nextId('bee');
        const b3 = h.createBee({
          id: beeCancelledHandlingId,
          hiveId,
          genome: perfectBee,
          position: { x: 90, z: 50 },
        });
        b3.state = 'handling_flower';
        b3.targetFlowerId = cancelledFlowerId;
        b3.handlingRemaining = 1.0; // still in progress after 1 step
        h.addBee(b3);
      },
    });

    engineA.step();
    const snapA = engineA.getSnapshot();
    // Completed depleted/all-failed visit IS recorded
    expect(snapA.bees.get(beeFailedId)!.visitedFlowerIdsToday).toEqual([depletedFlowerId]);
    // Abandoned travel (target died en route) is NOT recorded
    expect(snapA.bees.get(beeAbandonedTravelId)!.visitedFlowerIdsToday).toEqual([]);
    // Unfinished handling is NOT recorded
    expect(snapA.bees.get(beeCancelledHandlingId)!.visitedFlowerIdsToday).toEqual([]);

    // Part B: Handling cancelled by midnight cutoff is NOT recorded in visitedFlowerIdsToday
    let midBeeId = '';
    let midFlwId = '';
    const engineCancel = createRealEngine({
      seed: 'v2-visit-midnight-cancel',
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 50 }, founderGenome: perfectBee }));
        // Slow bee (0.9 u/s) travelling 94.05 units arrives at t=104.5s (0.5s before midnight 105s),
        // so handling is cancelled at midnight before completing!
        const slowBee = makeBeeGenome({
          preferredColor: red,
          colorSelectivity: 0,
          proboscisLength: 5,
          bodyWidth: 5,
          flightSpeed: 1, // 0.9 u/s
          detectionRadius: 9,
        });
        midFlwId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: midFlwId, genome: perfectFlower, position: { x: 99.05, z: 50 } }));
        midBeeId = h.nextId('bee');
        const b = h.createBee({ id: midBeeId, hiveId, genome: slowBee, position: { x: 5, z: 50 } });
        b.state = 'travelling_to_flower';
        b.targetFlowerId = midFlwId;
        b.dailyNectarCollected = 3; // survives midnight? wait: if quota met, predictive return would abort it!
        // Make it exempt newborn with 0 nectar so it keeps travelling during pre-midnight darkness and survives midnight!
        b.dailyNectarCollected = 0;
        b.exemptFromDailySurvival = true;
        h.addBee(b);
      },
    });
    engineCancel.stepMany(2095); // t = 104.75s: bee is handling midFlwId
    expect(engineCancel.getBeeById(midBeeId)!.state).toBe('handling_flower');
    expect(engineCancel.getBeeById(midBeeId)!.visitedFlowerIdsToday).toEqual([]);
    engineCancel.stepMany(5); // step 2100 = midnight: handling cancelled before resolution
    expect(engineCancel.getBeeById(midBeeId)!.state).toBe('returning_to_hive_for_night');
    expect(engineCancel.getBeeById(midBeeId)!.visitedFlowerIdsToday).toEqual([]);

    // Part C: Duplicate visit resolution guard has ZERO nectar, pollen, offspring, stats, or interaction RNG effects
    let dupBeeId = '';
    let dupFlowerId = '';
    const donorGenome = makeFlowerGenome({
      color: { r: 20, g: 220, b: 40 },
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0.5,
    });
    const scriptedRng = createScriptedRng({
      seed: 'v2-dup-guard',
      nextValues: [0.01],
      boolValues: [true],
      onExhausted: 'repeat-last',
    });

    const engineDup = createRealEngine({
      seed: 'v2-dup-guard',
      createRng: () => scriptedRng,
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 50 }, founderGenome: perfectBee }));
        dupFlowerId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: dupFlowerId, genome: perfectFlower, position: { x: 50, z: 50 } }));

        dupBeeId = h.nextId('bee');
        const bee = h.createBee({ id: dupBeeId, hiveId, genome: perfectBee, position: { x: 50, z: 50 } });
        // Mark dupFlowerId as ALREADY visited today, yet place bee at end of handling on dupFlowerId
        // with carried donor pollen that would otherwise trigger extraction, pollination & memory replacement!
        bee.visitedFlowerIdsToday.add(dupFlowerId);
        bee.pollenMemory = { flowerId: 'other-donor', flowerGenome: donorGenome, hasPollen: true };
        bee.state = 'handling_flower';
        bee.targetFlowerId = dupFlowerId;
        bee.handlingRemaining = 0.05;
        h.addBee(bee);
      },
    });

    const countsBefore = { ...scriptedRng.counts };
    engineDup.step();
    const countsAfter = { ...scriptedRng.counts };
    const snapDup = engineDup.getSnapshot();
    const dupBee = snapDup.bees.get(dupBeeId)!;
    const dupFlower = snapDup.flowers.get(dupFlowerId)!;

    // Zero interaction RNG draws!
    expect(countsAfter).toEqual(countsBefore);
    // Zero nectar, pollen memory unchanged, zero offspring, zero stats increments!
    expect(dupBee.carriedNectar).toBe(0);
    expect(dupBee.dailyNectarCollected).toBe(0);
    expect(dupBee.pollenMemory?.flowerId).toBe('other-donor');
    expect(dupBee.pollenMemory?.hasPollen).toBe(true);
    expect(dupFlower.remainingNectarVisits).toBe(4);
    expect(dupFlower.offspringCount).toBe(0);
    expect(snapDup.flowers.size).toBe(1);
    expect(snapDup.dailyEvents.successfulNectarExtractions).toBe(0);
    expect(snapDup.dailyEvents.failedNectarExtractions).toBe(0);
    expect(snapDup.dailyEvents.successfulPollinations).toBe(0);
    expect(snapDup.dailyEvents.flowerBirths).toBe(0);
    expect(dupBee.visitedFlowerIdsToday).toEqual([dupFlowerId]);
  });

  it('persists visit history through ordinary hive trips and resting, resets at midnight independently of pollen memory, gives newborns empty history, and allows revisit at sunrise', () => {
    const red = { r: 240, g: 30, b: 30 };
    const beeGenome = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5, // 2.5 u/s
      detectionRadius: 5,
    });
    const flowerGenome = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3, // 3+3=6 >= 5 triggers ordinary hive trip
      reproductiveInvestment: 1, // pollenProduction = 0 -> pollenMemory has hasPollen=false, independent of visit history
    });

    let hiveId = '';
    let beeId = '';
    let flower1Id = '';
    let flower2Id = '';

    const engine = createRealEngine({
      seed: 'v2-visit-persistence-reset',
      createRng: () => createConstantRng(0.05), // bee reproduction succeeds on deposit -> spawns newborn with empty history
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 45, z: 50 }, founderGenome: beeGenome }));

        flower1Id = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flower1Id, genome: flowerGenome, position: { x: 50, z: 50 } }));

        flower2Id = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flower2Id, genome: flowerGenome, position: { x: 53, z: 50 } }));

        beeId = h.nextId('bee');
        const bee = h.createBee({ id: beeId, hiveId, genome: beeGenome, position: { x: 50, z: 50 } });
        bee.state = 'handling_flower';
        bee.targetFlowerId = flower1Id;
        bee.handlingRemaining = 0.05;
        h.addBee(bee);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Run until bee completes both flowers and finishes its ordinary hive deposit
    let depositedStep = -1;
    for (let s = 1; s <= 300; s += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      if (snap.hives.get(hiveId)!.totalDepositedNectar >= 6) {
        depositedStep = s;
        break;
      }
    }

    expect(depositedStep).toBeGreaterThan(0);
    const snapAfterDeposit = engine.getSnapshot();
    const parentAfterDeposit = snapAfterDeposit.bees.get(beeId)!;

    // Visit history persisted across the ordinary hive return & deposit!
    expect(parentAfterDeposit.visitedFlowerIdsToday).toEqual([flower1Id, flower2Id]);
    // Newborn spawned on deposit has EMPTY daily visit history!
    const newborn = Array.from(snapAfterDeposit.bees.values()).find((b) => b.id !== beeId);
    expect(newborn).toBeDefined();
    expect(newborn!.visitedFlowerIdsToday).toEqual([]);

    // Also verify a pre-midnight visit right before step 2100 is cleared at midnight:
    // Advance to step 2099 (just before midnight)
    engine.stepMany(2099 - snapAfterDeposit.clock.stepCount);
    const beforeMidnight = engine.getSnapshot();
    expect(beforeMidnight.bees.get(beeId)!.visitedFlowerIdsToday).toEqual([flower1Id, flower2Id]);
    expect(beforeMidnight.bees.get(beeId)!.state).toBe('resting_in_hive'); // resting did NOT clear history!

    // Step 2100 (exact midnight): clears visitedFlowerIdsToday AND pollenMemory
    engine.step();
    const atMidnight = engine.getSnapshot();
    expect(atMidnight.clock.biologicalDay).toBe(2);
    expect(atMidnight.bees.get(beeId)!.visitedFlowerIdsToday).toEqual([]);
    expect(atMidnight.bees.get(beeId)!.pollenMemory).toBeNull();
    expect(monitor.check(atMidnight, engine.getStatisticsHistory())).toEqual([]);

    // Advance to sunrise (step 2400) + 120 steps (6s): bee wakes and revisits flower1 or flower2!
    engine.stepMany(300);
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getBeeById(beeId)!.visitedFlowerIdsToday).toEqual([]);

    let revisitedAfterSunrise = false;
    for (let s = 1; s <= 200; s += 1) {
      engine.step();
      const visited = engine.getBeeById(beeId)!.visitedFlowerIdsToday;
      if (visited.includes(flower1Id) || visited.includes(flower2Id)) {
        revisitedAfterSunrise = true;
        break;
      }
    }
    expect(revisitedAfterSunrise).toBe(true);
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
  });
});
