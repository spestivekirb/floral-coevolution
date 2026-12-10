/**
 * Independent integration tests for INT-04 (Daily Lifecycle),
 * INT-05 (Lifespan Expiration), and INT-10 (Extinction)
 * (TEST_PLAN.md §11, DESIGN.md §10, §15, §16).
 */
import { describe, expect, it } from 'vitest';
import { SceneSynchronizer } from '../../src/rendering/index.ts';
import {
  ContinuousInvariantMonitor,
  REFERENCE_BEE_GENOME,
  REFERENCE_FLOWER_GENOME,
  createRealEngine,
  formatViolations,
  makeBeeGenome,
} from '../fixtures/index.ts';

describe('INT-04 — Daily Lifecycle (Midnight Biological Boundary & Sunrise Wake)', () => {
  it('evaluates survival at midnight, preserves carried/credit nectar for outside returning bees, keeps resting bees resting until sunrise, and performs no biological reset at sunrise', () => {
    // Non-matching bee colour + selectivity=1 prevents unintended foraging during the lifecycle test
    const slowNonForagingBeeGenome = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 7,
      bodyWidth: 6,
      flightSpeed: 1, // 0.9 u/s -> diagonal distance 125.86 takes 139.8s (> 105s midnight!)
      detectionRadius: 6,
    });
    const restingBeeGenome = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

    let hiveId = '';
    let flowerId = '';
    let outsideSurvivorId = '';
    let restingSurvivorId = '';
    let starvingId = '';
    let newbornId = '';

    const engine = createRealEngine({
      seed: 'int-04-daily',
      setupWorld: (_world, h) => {
        hiveId = h.nextId('hive');
        const hive = h.createHive({
          id: hiveId,
          position: { x: 10, z: 10 },
          founderGenome: restingBeeGenome,
        });
        hive.dailyBirths = 2;
        hive.dailyDeaths = 1;
        hive.totalDepositedNectar = 15;
        h.addHive(hive);

        flowerId = h.nextId('flower');
        const flower = h.createFlower({
          id: flowerId,
          genome: REFERENCE_FLOWER_GENOME, // RGB(200,60,120) != RGB(0,0,0)
          position: { x: 25, z: 25 },
        });
        flower.remainingNectarVisits = 0; // depleted
        h.addFlower(flower);

        // Slow quota-satisfied bee far from hive: still in returning_to_hive_for_night at midnight (105s)
        // and even at sunrise (120s), proving carriedNectar & depositedNectarCredit survive midnight!
        outsideSurvivorId = h.nextId('bee');
        const outsideSurvivor = h.createBee({
          id: outsideSurvivorId,
          hiveId,
          genome: slowNonForagingBeeGenome,
          position: { x: 99, z: 99 },
          birthTime: 0,
          exemptFromDailySurvival: false,
        });
        outsideSurvivor.dailyNectarCollected = 3; // exact survival threshold
        outsideSurvivor.lifetimeNectarCollected = 3;
        outsideSurvivor.carriedNectar = 3; // undeposited counts for survival (ECO-76) & retained across midnight
        outsideSurvivor.depositedNectarCredit = 4; // retained across midnight
        outsideSurvivor.pollenMemory = {
          flowerId,
          flowerGenome: REFERENCE_FLOWER_GENOME,
          hasPollen: true,
        };
        h.addBee(outsideSurvivor);

        // Quota-satisfied bee near hive: returns predictively, deposits 0 carried, rests inside hive before midnight
        restingSurvivorId = h.nextId('bee');
        const restingSurvivor = h.createBee({
          id: restingSurvivorId,
          hiveId,
          genome: restingBeeGenome,
          position: { x: 12, z: 10 },
          birthTime: 0,
          exemptFromDailySurvival: false,
        });
        restingSurvivor.dailyNectarCollected = 3;
        restingSurvivor.lifetimeNectarCollected = 3;
        restingSurvivor.depositedNectarCredit = 2;
        h.addBee(restingSurvivor);

        starvingId = h.nextId('bee');
        const starving = h.createBee({
          id: starvingId,
          hiveId,
          genome: restingBeeGenome,
          position: { x: 50, z: 50 },
          birthTime: 0,
          exemptFromDailySurvival: false,
        });
        starving.dailyNectarCollected = 2; // below 3 -> starves at midnight
        starving.lifetimeNectarCollected = 2;
        starving.carriedNectar = 2;
        starving.depositedNectarCredit = 3;
        h.addBee(starving);

        newbornId = h.nextId('bee');
        const newborn = h.createBee({
          id: newbornId,
          hiveId,
          genome: restingBeeGenome,
          position: { x: 50, z: 50 },
          birthTime: 60,
          exemptFromDailySurvival: true,
        });
        h.addBee(newborn);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Advance to step 2099 (104.95s, just before Midnight 1 biological boundary)
    engine.stepMany(2099);
    const beforeMidnightSnap = engine.getSnapshot();
    expect(beforeMidnightSnap.bees.size).toBe(4);
    expect(beforeMidnightSnap.clock.day).toBe(1);
    expect(beforeMidnightSnap.clock.biologicalDay).toBe(1);
    expect(beforeMidnightSnap.clock.isPostMidnightNight).toBe(false);
    expect(beforeMidnightSnap.bees.get(restingSurvivorId)!.state).toBe('resting_in_hive');
    expect(beforeMidnightSnap.bees.get(outsideSurvivorId)!.state).toBe('returning_to_hive_for_night');

    // Step 2100 (105.0s): crosses Midnight 1 biological boundary (biologicalDay 1 -> 2)
    engine.step();
    const midnight1Snap = engine.getSnapshot();
    expect(midnight1Snap.clock.day).toBe(1);
    expect(midnight1Snap.clock.biologicalDay).toBe(2);
    expect(midnight1Snap.clock.stepOfDay).toBe(2100);
    expect(midnight1Snap.clock.isDark).toBe(true);
    expect(midnight1Snap.clock.isPostMidnightNight).toBe(true);

    // Survival evaluation
    expect(midnight1Snap.bees.has(outsideSurvivorId)).toBe(true);
    expect(midnight1Snap.bees.has(restingSurvivorId)).toBe(true);
    expect(midnight1Snap.bees.has(starvingId)).toBe(false);
    expect(midnight1Snap.bees.has(newbornId)).toBe(true);

    // Outside surviving bee: daily nectar & pollen cleared, carried & credit retained, MUST stay returning_to_hive_for_night!
    const outSurv = midnight1Snap.bees.get(outsideSurvivorId)!;
    expect(outSurv.dailyNectarCollected).toBe(0);
    expect(outSurv.pollenMemory).toBeNull();
    expect(outSurv.carriedNectar).toBe(3);
    expect(outSurv.depositedNectarCredit).toBe(4);
    expect(outSurv.lifetimeNectarCollected).toBe(3);
    expect(outSurv.state).toBe('returning_to_hive_for_night');

    // Resting bee stays resting inside hive across midnight; credit preserved
    const restSurv = midnight1Snap.bees.get(restingSurvivorId)!;
    expect(restSurv.state).toBe('resting_in_hive');
    expect(restSurv.dailyNectarCollected).toBe(0);
    expect(restSurv.depositedNectarCredit).toBe(2);

    // Newborn exemption cleared for future complete biological days AND forced into post-midnight night return
    const newbornAfter = midnight1Snap.bees.get(newbornId)!;
    expect(newbornAfter.exemptFromDailySurvival).toBe(false);
    expect(newbornAfter.state).toBe('returning_to_hive_for_night');

    // Flower replenished to 4 daily visits at midnight
    expect(midnight1Snap.flowers.get(flowerId)!.remainingNectarVisits).toBe(4);

    // Hive daily counters reset, totalDepositedNectar retained
    const hiveAfter = midnight1Snap.hives.get(hiveId)!;
    expect(hiveAfter.dailyBirths).toBe(0);
    expect(hiveAfter.dailyDeaths).toBe(0);
    expect(hiveAfter.totalDepositedNectar).toBe(15);

    // Biological Day 1 historical snapshot captured starvation death & pre-reset counters
    const history = engine.getStatisticsHistory();
    expect(history).toHaveLength(2); // Day 0 + Bio Day 1
    const day1Stats = history[1]!;
    expect(day1Stats.day).toBe(1);
    expect(day1Stats.beePopulation).toBe(3);
    expect(day1Stats.events.beeStarvationDeaths).toBe(1);
    expect(day1Stats.events.beeDeaths).toBe(1);
    expect(day1Stats.hives[0]!.dailyBirths).toBe(2);
    expect(day1Stats.hives[0]!.dailyDeaths).toBe(2); // 1 prior + 1 starvation
    expect(midnight1Snap.dailyEvents.beeStarvationDeaths).toBe(0);

    expect(monitor.check(midnight1Snap, history)).toEqual([]);

    // Step 2400 (120.0s, Sunrise Day 2): lighting day advances without a biological reset;
    // resting bee wakes up, late outside returner transitions to daytime 'returning_to_hive'!
    engine.stepMany(300);
    const sunrise2Snap = engine.getSnapshot();
    expect(sunrise2Snap.clock.day).toBe(2);
    expect(sunrise2Snap.clock.biologicalDay).toBe(2);
    expect(sunrise2Snap.clock.stepOfDay).toBe(0);
    expect(sunrise2Snap.clock.isDark).toBe(false);
    expect(sunrise2Snap.bees.size).toBe(3);
    expect(sunrise2Snap.bees.get(restingSurvivorId)!.state).toBe('searching');
    expect(sunrise2Snap.bees.get(outsideSurvivorId)!.state).toBe('returning_to_hive');
    expect(engine.getStatisticsHistory()).toHaveLength(2); // no extra snapshot at sunrise

    // Advance across Midnight 2 boundary (step 4500) -> all 3 bees had 0 nectar collected on Bio Day 2 and starve
    engine.stepMany(2100);
    const midnight2Snap = engine.getSnapshot();
    expect(midnight2Snap.clock.biologicalDay).toBe(3);
    expect(midnight2Snap.bees.size).toBe(0);
    const day2Stats = engine.getStatisticsHistory()[2]!;
    expect(day2Stats.events.beeStarvationDeaths).toBe(3);
    expect(monitor.check(midnight2Snap, engine.getStatisticsHistory())).toEqual([]);
  });
});

describe('INT-05 — Individual Lifespan Expiration', () => {
  it('removes flowers and bees at their exact individual birthTime + lifespan rather than at a common daily boundary', () => {
    let flwEarlyId = '';
    let flwMiddayId = '';
    let beeEarlyId = '';
    let beeMiddayId = '';

    const engine = createRealEngine({
      seed: 'int-05-lifespans',
      // Disable starvation so exact 5-day lifespans govern bee death
      config: { lifespan: { beeMinDailyNectar: 0 } },
      setupWorld: (_world, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 50, z: 50 },
            founderGenome: REFERENCE_BEE_GENOME,
          }),
        );

        flwEarlyId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: flwEarlyId,
            genome: REFERENCE_FLOWER_GENOME,
            position: { x: 10, z: 10 },
            birthTime: 0, // dies at 360.0s = step 7200
          }),
        );

        flwMiddayId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: flwMiddayId,
            genome: REFERENCE_FLOWER_GENOME,
            position: { x: 90, z: 90 },
            birthTime: 45, // dies at 405.0s = step 8100 (mid-day 4)
          }),
        );

        beeEarlyId = h.nextId('bee');
        h.addBee(
          h.createBee({
            id: beeEarlyId,
            hiveId,
            genome: makeBeeGenome({ colorSelectivity: 1, preferredColor: { r: 0, g: 0, b: 0 } }),
            position: { x: 50, z: 50 },
            birthTime: 0, // dies at 600.0s = step 12000
          }),
        );

        beeMiddayId = h.nextId('bee');
        h.addBee(
          h.createBee({
            id: beeMiddayId,
            hiveId,
            genome: makeBeeGenome({ colorSelectivity: 1, preferredColor: { r: 0, g: 0, b: 0 } }),
            position: { x: 50, z: 50 },
            birthTime: 30, // dies at 630.0s = step 12600 (mid-day 6)
          }),
        );
      },
    });

    // Step 7199 (359.95s): both flowers alive
    engine.stepMany(7199);
    expect(engine.getFlowerById(flwEarlyId)).not.toBeNull();
    expect(engine.getFlowerById(flwMiddayId)).not.toBeNull();

    // Step 7200 (360.0s): early flower dies; midday flower still alive
    engine.step();
    expect(engine.getFlowerById(flwEarlyId)).toBeNull();
    expect(engine.getFlowerById(flwMiddayId)).not.toBeNull();

    // Step 8099 (404.95s): midday flower still alive
    engine.stepMany(899);
    expect(engine.getFlowerById(flwMiddayId)).not.toBeNull();

    // Step 8100 (405.0s, mid-day 4): midday flower dies independently of daily boundary
    engine.step();
    expect(engine.getSnapshot().clock.stepOfDay).toBe(900);
    expect(engine.getFlowerById(flwMiddayId)).toBeNull();

    // Step 11999 (599.95s): both bees alive
    engine.stepMany(3899);
    expect(engine.getBeeById(beeEarlyId)).not.toBeNull();
    expect(engine.getBeeById(beeMiddayId)).not.toBeNull();

    // Step 12000 (600.0s): early bee dies; midday bee still alive
    engine.step();
    expect(engine.getBeeById(beeEarlyId)).toBeNull();
    expect(engine.getBeeById(beeMiddayId)).not.toBeNull();

    // Step 12599 (629.95s): midday bee still alive
    engine.stepMany(599);
    expect(engine.getBeeById(beeMiddayId)).not.toBeNull();

    // Step 12600 (630.0s, mid-day 6): midday bee dies independently of daily boundary
    engine.step();
    expect(engine.getSnapshot().clock.stepOfDay).toBe(600);
    expect(engine.getBeeById(beeMiddayId)).toBeNull();
  });
});

describe('INT-10 — Extinction', () => {
  it('removes extinct populations without spontaneous respawns, produces valid empty statistics, advances time, and keeps rendering synchronized', () => {
    const engine = createRealEngine({
      seed: 'int-10-extinction',
      // No flowers -> all bees starve at end of Day 1
      config: { population: { initialFlowerPatches: 0 } },
    });

    const monitor = new ContinuousInvariantMonitor();
    const synchronizer = new SceneSynchronizer(engine.getConfig());
    synchronizer.sync(engine.getSnapshot());
    expect(synchronizer.getEntityCounts()).toEqual({ hives: 3, flowers: 0, bees: 45 });

    // Run 6 full days (14,400 steps)
    for (let day = 1; day <= 6; day += 1) {
      engine.stepMany(2400);
      const snap = engine.getSnapshot();
      const history = engine.getStatisticsHistory();
      const violations = monitor.check(snap, history);
      expect(violations, formatViolations(violations)).toEqual([]);

      // All bees extinct from Day 1 boundary onward; hives persist; zero spontaneous respawns
      expect(snap.bees.size).toBe(0);
      expect(snap.flowers.size).toBe(0);
      expect(snap.hives.size).toBe(3);
      expect(snap.clock.day).toBe(day + 1);

      const latest = engine.getLatestStatistics()!;
      expect(latest.flowerPopulation).toBe(0);
      expect(latest.beePopulation).toBe(0);
      expect(latest.flowerTraits).toBeNull();
      expect(latest.beeTraits).toBeNull();
      expect(latest.flowerColorDistribution).toEqual([]);
      expect(latest.beePreferredColorDistribution).toEqual([]);
      for (const h of latest.hives) {
        expect(h.population).toBe(0);
        expect(h.traits).toBeNull();
        expect(h.preferredColorDistribution).toEqual([]);
      }

      // Renderer handles extinct world cleanly
      synchronizer.sync(snap);
      expect(synchronizer.getEntityCounts()).toEqual({ hives: 3, flowers: 0, bees: 0 });
    }

    synchronizer.dispose();
  });
});
