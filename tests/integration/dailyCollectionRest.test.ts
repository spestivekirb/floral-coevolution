/**
 * Independent integration tests for V2 Daily Collection Completion -> Return to Rest
 * (TEST_PLAN.md §20.5, DESIGN.md §§6.8–6.10, §7.4, ARCHITECTURE.md §§5.4–5.5).
 */
import { describe, expect, it } from 'vitest';
import { SceneSynchronizer } from '../../src/rendering/index.ts';
import {
  ContinuousInvariantMonitor,
  createConstantRng,
  createRealEngine,
  formatViolations,
  makeBeeGenome,
  makeFlowerGenome,
} from '../fixtures/index.ts';

describe('V2 §20.5 — Daily Collection Completion & Resting', () => {
  it('does not finish the day at 3 or 4 daily nectar in daylight, immediately returns to rest at 5 or >5, and separates carried, daily, and credited nectar', () => {
    const red = { r: 235, g: 40, b: 40 };
    const beeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5, // 2.5 u/s
      detectionRadius: 5,
    });
    const flwNectar2 = makeFlowerGenome({
      color: red,
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0,
    });
    const flwNectar3 = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0,
    });

    let hiveId = '';
    let beeDay4Id = '';
    let beeDay5PartialCarryId = '';
    let beeDay6ExceedId = '';
    let beeCarryOverOrdinaryId = '';

    const engine = createRealEngine({
      seed: 'v2-daily-rest-separation',
      createRng: () => createConstantRng(0.05), // reproduction succeeds whenever credit >= 5
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 45, z: 50 }, founderGenome: beeG }));

        const fA = h.nextId('flower');
        h.addFlower(h.createFlower({ id: fA, genome: flwNectar2, position: { x: 50, z: 50 } }));
        const fB = h.nextId('flower');
        h.addFlower(h.createFlower({ id: fB, genome: flwNectar2, position: { x: 54, z: 50 } }));
        const fC = h.nextId('flower');
        h.addFlower(h.createFlower({ id: fC, genome: flwNectar3, position: { x: 58, z: 50 } }));
        const fD = h.nextId('flower');
        h.addFlower(h.createFlower({ id: fD, genome: flwNectar2, position: { x: 62, z: 50 } }));

        // 1. Bee reaching daily=4 in daylight -> must stay 'searching' (NOT finish day!)
        beeDay4Id = h.nextId('bee');
        const b4 = h.createBee({ id: beeDay4Id, hiveId, genome: beeG, position: { x: 50, z: 50 } });
        b4.dailyNectarCollected = 2;
        b4.lifetimeNectarCollected = 2;
        b4.carriedNectar = 2;
        b4.state = 'handling_flower';
        b4.targetFlowerId = fA;
        b4.handlingRemaining = 0.05;
        h.addBee(b4);

        // 2. Bee reaching EXACTLY daily=5 with carried < 5 (carried=0 before visit -> carried=2 after)
        //    plus existing personal credit=3 -> 3+2=5 credit triggers 1 reproduction attempt on deposit, then rests!
        beeDay5PartialCarryId = h.nextId('bee');
        const b5 = h.createBee({ id: beeDay5PartialCarryId, hiveId, genome: beeG, position: { x: 54, z: 50 } });
        b5.dailyNectarCollected = 3;
        b5.lifetimeNectarCollected = 3;
        b5.carriedNectar = 0; // already deposited earlier today
        b5.depositedNectarCredit = 3;
        b5.state = 'handling_flower';
        b5.targetFlowerId = fB;
        b5.handlingRemaining = 0.05;
        h.addBee(b5);

        // 3. Bee exceeding daily target (3 + 3 = 6 > 5) -> enters returning_to_hive_for_night immediately
        beeDay6ExceedId = h.nextId('bee');
        const b6 = h.createBee({ id: beeDay6ExceedId, hiveId, genome: beeG, position: { x: 58, z: 50 } });
        b6.dailyNectarCollected = 3;
        b6.lifetimeNectarCollected = 3;
        b6.carriedNectar = 3;
        b6.state = 'handling_flower';
        b6.targetFlowerId = fC;
        b6.handlingRemaining = 0.05;
        h.addBee(b6);

        // 4. Bee with carry-over nectar (carried=4, daily=1) extracting 2 -> carried=6 >= 5, daily=3 < 5!
        //    Must enter ordinary 'returning_to_hive', deposit 6 (1 repro attempt, 1 credit left), and resume 'searching'!
        beeCarryOverOrdinaryId = h.nextId('bee');
        const bCarry = h.createBee({ id: beeCarryOverOrdinaryId, hiveId, genome: beeG, position: { x: 62, z: 50 } });
        bCarry.carriedNectar = 4;
        bCarry.dailyNectarCollected = 1;
        bCarry.lifetimeNectarCollected = 4;
        bCarry.state = 'handling_flower';
        bCarry.targetFlowerId = fD;
        bCarry.handlingRemaining = 0.05;
        h.addBee(bCarry);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Step 1: all 4 bees resolve their flower visits during Dawn/Daylight
    engine.step();
    const s1 = engine.getSnapshot();
    expect(s1.bees.get(beeDay4Id)!.dailyNectarCollected).toBe(4);
    expect(s1.bees.get(beeDay4Id)!.state).toBe('searching');

    expect(s1.bees.get(beeDay5PartialCarryId)!.dailyNectarCollected).toBe(5);
    expect(s1.bees.get(beeDay5PartialCarryId)!.carriedNectar).toBe(2);
    expect(s1.bees.get(beeDay5PartialCarryId)!.state).toBe('returning_to_hive_for_night');

    expect(s1.bees.get(beeDay6ExceedId)!.dailyNectarCollected).toBe(6);
    expect(s1.bees.get(beeDay6ExceedId)!.carriedNectar).toBe(6);
    expect(s1.bees.get(beeDay6ExceedId)!.state).toBe('returning_to_hive_for_night');

    expect(s1.bees.get(beeCarryOverOrdinaryId)!.dailyNectarCollected).toBe(3);
    expect(s1.bees.get(beeCarryOverOrdinaryId)!.carriedNectar).toBe(6);
    expect(s1.bees.get(beeCarryOverOrdinaryId)!.state).toBe('returning_to_hive');

    // Advance 200 steps (10s, still Dawn/Daylight) so all returning bees reach hive & deposit
    engine.stepMany(200);
    const s201 = engine.getSnapshot();
    expect(s201.clock.isDark).toBe(false);

    // Partial-carry day-5 bee deposited 2 (3+2=5 credit -> 1 repro attempt, 0 credit left) and RESTS in daylight!
    const b5After = s201.bees.get(beeDay5PartialCarryId)!;
    expect(b5After.carriedNectar).toBe(0);
    expect(b5After.depositedNectarCredit).toBe(0);
    expect(b5After.offspringCount).toBe(1);
    expect(b5After.state).toBe('resting_in_hive');

    // Exceed-target day-6 bee deposited 6 (1 repro attempt, 1 credit left) and RESTS in daylight!
    const b6After = s201.bees.get(beeDay6ExceedId)!;
    expect(b6After.carriedNectar).toBe(0);
    expect(b6After.depositedNectarCredit).toBe(1);
    expect(b6After.offspringCount).toBe(1);
    expect(b6After.state).toBe('resting_in_hive');

    // Ordinary carry-over bee deposited 6 (1 repro attempt, 1 credit left) and RESUMED foraging (NOT resting)!
    const bCarryAfter = s201.bees.get(beeCarryOverOrdinaryId)!;
    expect(bCarryAfter.offspringCount).toBeGreaterThanOrEqual(1);
    expect(bCarryAfter.state).not.toBe('resting_in_hive');

    const violations = monitor.check(s201, engine.getStatisticsHistory());
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it('keeps daylight-arriving day-complete bee hidden and inactive through midnight with survival, reset, and aging intact, wakes at sunrise, releases late sunrise returners, and preserves dark quota-3 return', () => {
    const slowNonForagingBee = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 7,
      bodyWidth: 6,
      flightSpeed: 1, // 0.9 u/s = 0.045 units/step
      detectionRadius: 6,
    });
    const red = { r: 240, g: 40, b: 40 };
    const nightForagerBee = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 1, // 0.9 u/s -> 81.9 units takes 91.0s (arrives in pre-midnight darkness!)
      detectionRadius: 9,
    });
    const flwNectar3 = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0,
    });

    let hiveId = '';
    let earlyRestBeeId = '';
    let lateSunriseBeeId = '';
    let darkQuota3BeeId = '';

    const engine = createRealEngine({
      seed: 'v2-daily-rest-lifecycle',
      createRng: () => createConstantRng(0.99), // no extra bee spawns
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 2, z: 2 }, founderGenome: slowNonForagingBee }));

        // 1. Bee that finishes daily collection early in Dawn and arrives at hive at step 10 (t=0.5s)
        earlyRestBeeId = h.nextId('bee');
        const early = h.createBee({
          id: earlyRestBeeId,
          hiveId,
          genome: slowNonForagingBee,
          position: { x: 2.45, z: 2 },
        });
        early.state = 'returning_to_hive_for_night';
        early.carriedNectar = 3;
        early.dailyNectarCollected = 5;
        early.lifetimeNectarCollected = 5;
        h.addBee(early);

        // 2. Day-complete bee still returning across sunrise (arrives at step 2410 = 120.5s):
        //    distance = 2410 * 0.045 = 108.45 along diagonal from (2, 2)
        const dir = 1 / Math.SQRT2;
        lateSunriseBeeId = h.nextId('bee');
        const late = h.createBee({
          id: lateSunriseBeeId,
          hiveId,
          genome: slowNonForagingBee,
          position: { x: 2 + 108.45 * dir, z: 2 + 108.45 * dir },
        });
        late.state = 'returning_to_hive_for_night';
        late.carriedNectar = 4;
        late.dailyNectarCollected = 5;
        late.lifetimeNectarCollected = 5;
        h.addBee(late);

        // 3. Below-quota bee foraging in pre-midnight darkness that reaches exactly 3 (<5) at t=92s
        const nightFlwId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: nightFlwId, genome: flwNectar3, position: { x: 86.9, z: 50 } }));
        darkQuota3BeeId = h.nextId('bee');
        const darkB = h.createBee({
          id: darkQuota3BeeId,
          hiveId,
          genome: nightForagerBee,
          position: { x: 5, z: 50 }, // dist 81.9 -> arrives at t=91.0s (step 1820), finishes handling at t=92.0s (step 1840)
        });
        darkB.state = 'travelling_to_flower';
        darkB.targetFlowerId = nightFlwId;
        h.addBee(darkB);
      },
    });

    const synchronizer = new SceneSynchronizer(engine.getConfig());
    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Step 20 (t=1.0s, Dawn): earlyRestBee arrived, deposited 3, is resting_in_hive & HIDDEN in renderer!
    engine.stepMany(20);
    const s20 = engine.getSnapshot();
    synchronizer.sync(s20);
    expect(s20.clock.phase).toBe('dawn');
    expect(s20.bees.get(earlyRestBeeId)!.state).toBe('resting_in_hive');
    expect(s20.bees.get(earlyRestBeeId)!.carriedNectar).toBe(0);
    expect(synchronizer.getEntityObject({ kind: 'bee', id: earlyRestBeeId })!.visible).toBe(false);

    // Step 1840 (t=92.0s, pre-midnight darkness): darkQuota3Bee reaches daily=3 (<5) -> MUST still enter returning_to_hive_for_night!
    engine.stepMany(1840 - 20);
    const s1840 = engine.getSnapshot();
    expect(s1840.clock.isDark).toBe(true);
    expect(s1840.bees.get(darkQuota3BeeId)!.dailyNectarCollected).toBe(3);
    expect(s1840.bees.get(darkQuota3BeeId)!.state).toBe('returning_to_hive_for_night');
    // earlyRestBee stayed resting & aged continuously
    expect(s1840.bees.get(earlyRestBeeId)!.state).toBe('resting_in_hive');
    expect(s1840.bees.get(earlyRestBeeId)!.age).toBeCloseTo(92.0, 6);

    // Step 2100 (exact midnight): earlyRestBee survives, dailyNectarCollected resets to 0, stays resting_in_hive!
    engine.stepMany(2100 - 1840);
    const s2100 = engine.getSnapshot();
    expect(s2100.clock.biologicalDay).toBe(2);
    const earlyAtMidnight = s2100.bees.get(earlyRestBeeId)!;
    expect(earlyAtMidnight.state).toBe('resting_in_hive');
    expect(earlyAtMidnight.dailyNectarCollected).toBe(0);
    expect(earlyAtMidnight.age).toBeCloseTo(105.0, 6);
    expect(monitor.check(s2100, engine.getStatisticsHistory())).toEqual([]);

    // Step 2400 (exact sunrise): earlyRestBee wakes & becomes visible; lateSunriseBee converts to ordinary returning_to_hive!
    engine.stepMany(300);
    const s2400 = engine.getSnapshot();
    synchronizer.sync(s2400);
    expect(s2400.clock.day).toBe(2);
    expect(s2400.bees.get(earlyRestBeeId)!.state).toBe('searching');
    expect(synchronizer.getEntityObject({ kind: 'bee', id: earlyRestBeeId })!.visible).toBe(true);
    expect(s2400.bees.get(lateSunriseBeeId)!.state).toBe('returning_to_hive');

    // Step 2410: lateSunriseBee arrives, deposits all 4 nectar, and resumes 'searching' (does NOT lose new day to rest!)
    engine.stepMany(10);
    const s2410 = engine.getSnapshot();
    expect(s2410.bees.get(lateSunriseBeeId)!.carriedNectar).toBe(0);
    expect(s2410.bees.get(lateSunriseBeeId)!.state).toBe('searching');
    const violations = monitor.check(s2410, engine.getStatisticsHistory());
    expect(violations, formatViolations(violations)).toEqual([]);

    synchronizer.dispose();
  });
});
