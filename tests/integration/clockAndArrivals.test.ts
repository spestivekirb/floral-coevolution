/**
 * Independent integration tests for V2 Clock Schedule and Hive Arrivals
 * (TEST_PLAN.md §20.3, DESIGN.md §2.3, §6.7–§6.10, ARCHITECTURE.md §6.3, §7.5).
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createConstantRng,
  createRealEngine,
  findFirstCanonicalDifference,
  formatViolations,
  makeBeeGenome,
  makeFlowerGenome,
  oracleFormatClockMMSS,
  oracleTimeSinceMidnight,
  toCanonicalState,
} from '../fixtures/index.ts';

describe('V2 §20.3 — Clock Schedule & Derived Midnight Offset', () => {
  it('matches exact default phase transitions and midnight-based display times at steps 0, 300, 1500, 1800, 2099, 2100, and 2400', () => {
    const engine = createRealEngine({ seed: 'v2-clock-default' });

    const checkpoints: readonly {
      step: number;
      lightingDay: number;
      bioDay: number;
      phase: 'dawn' | 'daylight' | 'sunset' | 'night';
      isDark: boolean;
      isPostMidnight: boolean;
      mmss: string;
    }[] = [
      { step: 0, lightingDay: 1, bioDay: 1, phase: 'dawn', isDark: false, isPostMidnight: false, mmss: '00:15' },
      { step: 299, lightingDay: 1, bioDay: 1, phase: 'dawn', isDark: false, isPostMidnight: false, mmss: '00:29' },
      { step: 300, lightingDay: 1, bioDay: 1, phase: 'daylight', isDark: false, isPostMidnight: false, mmss: '00:30' },
      { step: 1499, lightingDay: 1, bioDay: 1, phase: 'daylight', isDark: false, isPostMidnight: false, mmss: '01:29' },
      { step: 1500, lightingDay: 1, bioDay: 1, phase: 'sunset', isDark: false, isPostMidnight: false, mmss: '01:30' },
      { step: 1799, lightingDay: 1, bioDay: 1, phase: 'sunset', isDark: false, isPostMidnight: false, mmss: '01:44' },
      { step: 1800, lightingDay: 1, bioDay: 1, phase: 'night', isDark: true, isPostMidnight: false, mmss: '01:45' },
      { step: 2099, lightingDay: 1, bioDay: 1, phase: 'night', isDark: true, isPostMidnight: false, mmss: '01:59' },
      { step: 2100, lightingDay: 1, bioDay: 2, phase: 'night', isDark: true, isPostMidnight: true, mmss: '00:00' },
      { step: 2399, lightingDay: 1, bioDay: 2, phase: 'night', isDark: true, isPostMidnight: true, mmss: '00:14' },
      { step: 2400, lightingDay: 2, bioDay: 2, phase: 'dawn', isDark: false, isPostMidnight: false, mmss: '00:15' },
    ];

    let currentStep = 0;
    for (const cp of checkpoints) {
      if (cp.step > currentStep) {
        engine.stepMany(cp.step - currentStep);
        currentStep = cp.step;
      }
      const { clock } = engine.getSnapshot();
      expect(clock.stepCount).toBe(cp.step);
      expect(clock.day).toBe(cp.lightingDay);
      expect(clock.biologicalDay).toBe(cp.bioDay);
      expect(clock.phase).toBe(cp.phase);
      expect(clock.isDark).toBe(cp.isDark);
      expect(clock.isPostMidnightNight).toBe(cp.isPostMidnight);
      expect(clock.timeSinceMidnight).toBeCloseTo(oracleTimeSinceMidnight(clock.stepOfDay), 12);
      expect(oracleFormatClockMMSS(clock.timeSinceMidnight)).toBe(cp.mmss);
    }
  });

  it('derives phase boundaries and midnight offset dynamically for a custom 60s schedule (5/35/5/15)', () => {
    // TEST_PLAN §7.2 example: 60s day, 5/35/5/15s, dt=0.05 -> 1200 steps/day, darkness=45s (step 900), midnight=52.5s (step 1050)
    const engine = createRealEngine({
      seed: 'v2-clock-custom',
      config: {
        time: {
          dayDuration: 60,
          dawnDuration: 5,
          daylightDuration: 35,
          sunsetDuration: 5,
          nightDuration: 15,
          fixedTimestep: 0.05,
        },
      },
    });

    // Step 0 (sunrise): offset from midnight step 1050 is 150 steps = 7.5s -> 00:07 Dawn
    const c0 = engine.getSnapshot().clock;
    expect(c0.biologicalDay).toBe(1);
    expect(c0.phase).toBe('dawn');
    expect(c0.timeSinceMidnight).toBeCloseTo(7.5, 12);

    // Step 100 (5s): daylight begins
    engine.stepMany(100);
    expect(engine.getSnapshot().clock.phase).toBe('daylight');

    // Step 800 (40s): sunset begins
    engine.stepMany(700);
    expect(engine.getSnapshot().clock.phase).toBe('sunset');

    // Step 900 (45s): darkness begins
    engine.stepMany(100);
    const c900 = engine.getSnapshot().clock;
    expect(c900.phase).toBe('night');
    expect(c900.isDark).toBe(true);
    expect(c900.isPostMidnightNight).toBe(false);
    expect(c900.timeSinceMidnight).toBeCloseTo(52.5, 12);

    // Step 1049: still Bio Day 1, 59.95s since midnight
    engine.stepMany(149);
    const c1049 = engine.getSnapshot().clock;
    expect(c1049.biologicalDay).toBe(1);
    expect(c1049.timeSinceMidnight).toBeCloseTo(59.95, 12);
    expect(oracleFormatClockMMSS(c1049.timeSinceMidnight)).toBe('00:59');

    // Step 1050 (exact midnight): Bio Day 2, 0.0s since midnight
    engine.step();
    const c1050 = engine.getSnapshot().clock;
    expect(c1050.biologicalDay).toBe(2);
    expect(c1050.day).toBe(1);
    expect(c1050.isPostMidnightNight).toBe(true);
    expect(c1050.timeSinceMidnight).toBeCloseTo(0, 12);
    expect(oracleFormatClockMMSS(c1050.timeSinceMidnight)).toBe('00:00');
    expect(engine.getStatisticsHistory()).toHaveLength(2);

    // Step 1200 (sunrise Day 2): lighting day 2, Bio Day stays 2, 7.5s since midnight, no extra reset
    engine.stepMany(150);
    const c1200 = engine.getSnapshot().clock;
    expect(c1200.day).toBe(2);
    expect(c1200.biologicalDay).toBe(2);
    expect(c1200.phase).toBe('dawn');
    expect(c1200.timeSinceMidnight).toBeCloseTo(7.5, 12);
    expect(engine.getStatisticsHistory()).toHaveLength(2);
  });

  it('retains daylight pollination rules in dawn and sunset while tying predictive return to darkness (90s), not sunset (75s)', () => {
    const red = { r: 230, g: 50, b: 50 };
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
      nectarProduction: 3,
      reproductiveInvestment: 0.5,
    });

    let beeDawnId = '';
    let beeSunsetId = '';
    let flwDawnId = '';
    let flwSunsetId = '';

    const engine = createRealEngine({
      seed: 'v2-dawn-sunset-rules',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 50, z: 50 }, founderGenome: beeGenome }));

        flwDawnId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flwDawnId, genome: flowerGenome, position: { x: 53, z: 50 } }));

        // Place sunset flower 4 units from hive; quota-satisfied bee (2.5 u/s -> return 1.6s)
        // must still be allowed to forage during sunset (t=75..88s) until predictive deadline near 88.4s!
        flwSunsetId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flwSunsetId, genome: flowerGenome, position: { x: 54, z: 50 } }));

        // Bee 1 completes pollination in dawn (step 1 = t=0.05s)
        beeDawnId = h.nextId('bee');
        const b1 = h.createBee({ id: beeDawnId, hiveId, genome: beeGenome, position: { x: 53, z: 50 } });
        b1.state = 'handling_flower';
        b1.targetFlowerId = flwDawnId;
        b1.handlingRemaining = 0.05;
        b1.pollenMemory = { flowerId: 'donor-dawn', flowerGenome, hasPollen: true };
        h.addBee(b1);

        // Bee 2 slow (0.9 u/s) travelling 68.4 units from x=54 to wait? Easier: start at (54, 50)
        // travelling from x=95 to flwSunset (x=54) is 41 units; at speed 1 (0.9 u/s) = 45.55s; wait:
        // let's start beeSunset at x=122? Field is 100. Better: 75s * 0.9 = 67.5 units -> start at x=85, flower at x=17.5!
        const slowBee = makeBeeGenome({
          preferredColor: red,
          colorSelectivity: 0,
          proboscisLength: 7,
          bodyWidth: 6,
          flightSpeed: 1, // 0.9 u/s -> 67.5 units takes exactly 75.0s (arrives right at sunset onset!)
          detectionRadius: 6,
        });
        const sunsetTargetId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: sunsetTargetId, genome: flowerGenome, position: { x: 17.5, z: 50 } }));
        // Put hive near sunsetTarget at (19, 50) (Wait: reuse same hive? No, create 2nd hive right next to sunsetTarget!)
        const hive2Id = h.nextId('hive');
        h.addHive(h.createHive({ id: hive2Id, position: { x: 22, z: 50 }, founderGenome: slowBee }));
        // Return from (17.5, 50) to hive2 (22, 50) is 4.5 units -> 5.0s return time; sunset at 75s leaves 15s until darkness (90s),
        // so even a QUOTA-SATISFIED slow bee completes handling (1s) + pollination during sunset (t=76s)!
        beeSunsetId = h.nextId('bee');
        const b2 = h.createBee({ id: beeSunsetId, hiveId: hive2Id, genome: slowBee, position: { x: 85, z: 50 } });
        b2.dailyNectarCollected = 3; // already quota-satisfied!
        b2.lifetimeNectarCollected = 3;
        b2.state = 'travelling_to_flower';
        b2.targetFlowerId = sunsetTargetId;
        b2.pollenMemory = { flowerId: 'donor-sunset', flowerGenome, hasPollen: true };
        h.addBee(b2);
      },
    });

    // Step 1 (t=0.05s, Dawn): dawn pollination succeeds!
    engine.step();
    expect(engine.getSnapshot().clock.phase).toBe('dawn');
    expect(engine.getSnapshot().dailyEvents.successfulPollinations).toBe(1);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(1);

    // Step 1500 (t=75.0s, Sunset onset): quota-satisfied beeSunset did NOT abort at sunset — it arrives & handles!
    engine.stepMany(1499);
    expect(engine.getSnapshot().clock.phase).toBe('sunset');
    expect(engine.getBeeById(beeSunsetId)!.state).toBe('handling_flower');
    const pollsBeforeSunsetFinish = engine.getSnapshot().dailyEvents.successfulPollinations;

    // Step 1520 (t=76.0s, still Sunset): sunset pollination succeeds!
    engine.stepMany(20);
    expect(engine.getSnapshot().clock.phase).toBe('sunset');
    expect(engine.getSnapshot().dailyEvents.successfulPollinations).toBeGreaterThan(pollsBeforeSunsetFinish);
  });
});

describe('V2 §20.3 — Hive Arrivals Across Darkness & Sunrise Boundaries', () => {
  it('compares pre-darkness, exact-darkness, and dark arrivals (incl. below-quota carry-over resting & midnight survival) plus sunrise late returners', () => {
    const slowBee = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 7,
      bodyWidth: 6,
      flightSpeed: 1, // 0.9 u/s = 0.045 units per 0.05s step
      detectionRadius: 6,
    });

    let hiveId = '';
    let preDarkBeeId = '';
    let exactDarkBeeId = '';
    let duringDarkBelowQuotaId = '';
    let duringDarkQuotaMetId = '';
    let exactSunriseBeeId = '';
    let lateSunriseBeeId = '';

    const engine = createRealEngine({
      seed: 'v2-hive-arrivals',
      createRng: () => createConstantRng(0.99), // disable bee reproduction to keep populations clean
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 5, z: 50 }, founderGenome: slowBee }));

        // Helper: bee starts in ordinary `returning_to_hive` at distance = targetStep * 0.045 from hive x=5
        // Wait: Hive arrival sets state='depositing', then Stage 6 of the SAME step resolves deposit!
        // Verify: distance = 1799 * 0.045 = 80.955 -> arrives at step 1799 (t=89.95s, sunset, isDark=false).
        preDarkBeeId = h.nextId('bee');
        const preDark = h.createBee({
          id: preDarkBeeId,
          hiveId,
          genome: slowBee,
          position: { x: 5 + 1799 * 0.045, z: 50 },
        });
        preDark.state = 'returning_to_hive';
        preDark.carriedNectar = 5; // ordinary carry-over trip
        preDark.dailyNectarCollected = 2; // below quota (carry-over from prior day)
        preDark.lifetimeNectarCollected = 5;
        h.addBee(preDark);

        // Arrives EXACTLY at darkness onset: step 1800 (t=90.0s, isDark=true)
        exactDarkBeeId = h.nextId('bee');
        const exactDark = h.createBee({
          id: exactDarkBeeId,
          hiveId,
          genome: slowBee,
          position: { x: 5 + 1800 * 0.045, z: 50 },
        });
        exactDark.state = 'returning_to_hive';
        exactDark.carriedNectar = 5;
        exactDark.dailyNectarCollected = 2; // below quota -> MUST rest AND later starve at midnight!
        exactDark.lifetimeNectarCollected = 5;
        h.addBee(exactDark);

        // Arrives DURING darkness (step 1900, t=95.0s) via ordinary return while below quota
        duringDarkBelowQuotaId = h.nextId('bee');
        const darkLow = h.createBee({
          id: duringDarkBelowQuotaId,
          hiveId,
          genome: slowBee,
          position: { x: 5 + 1900 * 0.045, z: 50 },
        });
        darkLow.state = 'returning_to_hive';
        darkLow.carriedNectar = 5;
        darkLow.dailyNectarCollected = 1; // below quota -> deposits, rests, starves at midnight!
        darkLow.lifetimeNectarCollected = 5;
        h.addBee(darkLow);

        // Arrives DURING darkness (step 1900, t=95.0s) via ordinary return with quota met
        duringDarkQuotaMetId = h.nextId('bee');
        const darkMet = h.createBee({
          id: duringDarkQuotaMetId,
          hiveId,
          genome: slowBee,
          position: { x: 5 + 1900 * 0.045, z: 50 },
        });
        darkMet.state = 'returning_to_hive';
        darkMet.carriedNectar = 5;
        darkMet.dailyNectarCollected = 3; // meets quota -> deposits, rests, survives midnight, wakes at sunrise!
        darkMet.lifetimeNectarCollected = 5;
        h.addBee(darkMet);

        // Arrives EXACTLY at sunrise (step 2400, t=120.0s): distance = 2400 * 0.045 = 108 -> use diagonal!
        // From (5, 50) to (85, 90) is hypot(80, 40) = 89.4427; wait: 2400 * 0.045 = 108.0!
        // Place hive at (5, 5)? Wait: let's use flightSpeed=1 and place bees on a 2nd hive at (2, 2) where
        // diagonal to (98, 98) is 135.76 units (> 108)! Let's place hive2 at (2, 2)!
        const hive2Id = h.nextId('hive');
        h.addHive(h.createHive({ id: hive2Id, position: { x: 2, z: 2 }, founderGenome: slowBee }));
        const dir = 1 / Math.SQRT2;

        // Exact sunrise arrival: distance = 2400 * 0.045 = 108.0 units along diagonal
        exactSunriseBeeId = h.nextId('bee');
        const exactSun = h.createBee({
          id: exactSunriseBeeId,
          hiveId: hive2Id,
          genome: slowBee,
          position: { x: 2 + 108.0 * dir, z: 2 + 108.0 * dir },
        });
        exactSun.state = 'returning_to_hive_for_night';
        exactSun.carriedNectar = 4;
        exactSun.dailyNectarCollected = 4;
        exactSun.lifetimeNectarCollected = 4;
        h.addBee(exactSun);

        // Late returner arriving 20 steps AFTER sunrise (step 2420): distance = 2420 * 0.045 = 108.9 units
        lateSunriseBeeId = h.nextId('bee');
        const lateSun = h.createBee({
          id: lateSunriseBeeId,
          hiveId: hive2Id,
          genome: slowBee,
          position: { x: 2 + 108.9 * dir, z: 2 + 108.9 * dir },
        });
        lateSun.state = 'returning_to_hive_for_night';
        lateSun.carriedNectar = 3;
        lateSun.dailyNectarCollected = 3;
        lateSun.lifetimeNectarCollected = 3;
        h.addBee(lateSun);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Step 1799 (t=89.95s, sunset, just before darkness): preDarkBee deposits and resumes searching!
    engine.stepMany(1799);
    const snap1799 = engine.getSnapshot();
    expect(snap1799.clock.isDark).toBe(false);
    expect(snap1799.bees.get(preDarkBeeId)!.carriedNectar).toBe(0);
    expect(snap1799.bees.get(preDarkBeeId)!.state).toBe('searching');
    expect(snap1799.hives.get(hiveId)!.totalDepositedNectar).toBe(5);

    // Step 1800 (t=90.0s, exact darkness onset): exactDarkBee arrives, deposits ALL 5 nectar, and RESTS!
    engine.step();
    const snap1800 = engine.getSnapshot();
    expect(snap1800.clock.isDark).toBe(true);
    const exactDarkAfter = snap1800.bees.get(exactDarkBeeId)!;
    expect(exactDarkAfter.carriedNectar).toBe(0);
    expect(exactDarkAfter.state).toBe('resting_in_hive');
    expect(snap1800.hives.get(hiveId)!.totalDepositedNectar).toBe(10);

    // Step 1900 (t=95.0s, pre-midnight darkness): BOTH during-dark ordinary arrivals deposit & rest!
    engine.stepMany(100);
    const snap1900 = engine.getSnapshot();
    expect(snap1900.bees.get(duringDarkBelowQuotaId)!.carriedNectar).toBe(0);
    expect(snap1900.bees.get(duringDarkBelowQuotaId)!.state).toBe('resting_in_hive');
    expect(snap1900.bees.get(duringDarkQuotaMetId)!.carriedNectar).toBe(0);
    expect(snap1900.bees.get(duringDarkQuotaMetId)!.state).toBe('resting_in_hive');
    expect(snap1900.hives.get(hiveId)!.totalDepositedNectar).toBe(20);

    // Step 2100 (exact midnight): below-quota bees (preDark, exactDark, duringDarkBelowQuota) STARVE!
    // Quota-met resting bee + both quota-met in-flight returners SURVIVE!
    engine.stepMany(200);
    const snap2100 = engine.getSnapshot();
    expect(snap2100.clock.biologicalDay).toBe(2);
    expect(snap2100.bees.has(preDarkBeeId)).toBe(false);
    expect(snap2100.bees.has(exactDarkBeeId)).toBe(false);
    expect(snap2100.bees.has(duringDarkBelowQuotaId)).toBe(false);
    expect(snap2100.bees.has(duringDarkQuotaMetId)).toBe(true);
    expect(snap2100.bees.get(duringDarkQuotaMetId)!.state).toBe('resting_in_hive');
    expect(snap2100.bees.has(exactSunriseBeeId)).toBe(true);
    expect(snap2100.bees.get(exactSunriseBeeId)!.state).toBe('returning_to_hive_for_night');
    expect(snap2100.bees.has(lateSunriseBeeId)).toBe(true);
    expect(snap2100.bees.get(lateSunriseBeeId)!.state).toBe('returning_to_hive_for_night');
    expect(monitor.check(snap2100, engine.getStatisticsHistory())).toEqual([]);

    // Step 2400 (exact sunrise):
    // - duringDarkQuotaMet wakes to 'searching'
    // - exactSunriseBee arrives at hive, deposits all 4 nectar, and transitions to 'searching' (not resting!)
    // - lateSunriseBee is still in flight -> converts to ordinary 'returning_to_hive' (does NOT search yet!)
    engine.stepMany(300);
    const snap2400 = engine.getSnapshot();
    expect(snap2400.clock.day).toBe(2);
    expect(snap2400.clock.biologicalDay).toBe(2);
    expect(snap2400.bees.get(duringDarkQuotaMetId)!.state).toBe('searching');
    expect(snap2400.bees.get(exactSunriseBeeId)!.carriedNectar).toBe(0);
    expect(snap2400.bees.get(exactSunriseBeeId)!.state).toBe('searching');
    expect(snap2400.bees.get(lateSunriseBeeId)!.state).toBe('returning_to_hive');
    expect(snap2400.bees.get(lateSunriseBeeId)!.carriedNectar).toBe(3);

    // Step 2420: lateSunriseBee completes its return & deposit BEFORE resuming searching!
    engine.stepMany(20);
    const snap2420 = engine.getSnapshot();
    expect(snap2420.bees.get(lateSunriseBeeId)!.carriedNectar).toBe(0);
    expect(snap2420.bees.get(lateSunriseBeeId)!.state).toBe('searching');
    const violations = monitor.check(snap2420, engine.getStatisticsHistory());
    expect(violations, formatViolations(violations)).toEqual([]);
  });

  it('preserves seeded determinism across V2 phase boundaries, dark arrivals, and sunrise transitions', () => {
    const engineA = createRealEngine({ seed: 'v2-clock-det' });
    const engineB = createRealEngine({ seed: 'v2-clock-det' });

    for (const steps of [300, 1200, 300, 299, 1, 299, 1, 2100]) {
      engineA.stepMany(steps);
      engineB.stepMany(steps);
      const diff = findFirstCanonicalDifference(
        toCanonicalState(engineA.getSnapshot(), engineA.getStatisticsHistory()),
        toCanonicalState(engineB.getSnapshot(), engineB.getStatisticsHistory()),
      );
      expect(diff).toBeNull();
    }
  });
});
