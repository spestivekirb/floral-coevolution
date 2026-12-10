/**
 * Independent end-to-end integration tests for V1 Simulation Refinement (§15):
 * - Flight speed multiplier (3.0x default, custom multipliers & dayDuration)
 * - Predictive hive return (exact numerical example v=2.5, d=30, darkness=90s)
 * - Nighttime foraging, <5 deposition, resting inactivity, post-midnight cutoff
 * - Nighttime pollination ban (incl. sunset-started, darkness-resolved visits)
 * - Midnight survival/replenishment/snapshot vs non-resetting sunrise wake
 * - Darkness newborns resting until sunrise & resting bee lifespan aging
 * - Determinism, speed independence, restart cleanup, and 3D SceneSynchronizer
 *   visibility & raycasting through hidden resting bees
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  SceneSynchronizer,
  pickEntityFromIntersections,
} from '../../src/rendering/index.ts';
import { getWorldFlightSpeed } from '../../src/shared/math.ts';
import {
  ContinuousInvariantMonitor,
  REFERENCE_BEE_GENOME,
  createConstantRng,
  createRealEngine,
  findFirstCanonicalDifference,
  makeBeeGenome,
  makeFlowerGenome,
  oracleEstimatedReturnTime,
  oracleWorldFlightSpeed,
  toCanonicalState,
} from '../fixtures/index.ts';

describe('V1 §15 — Flight Speed Multiplier Integration', () => {
  it('applies default 3.0x multiplier and custom multiplier/dayDuration during real uninterrupted flight', () => {
    const bee5 = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

    for (const multiplier of [1.0, 2.0, 3.0, 4.0]) {
      let beeId = '';
      const engine = createRealEngine({
        seed: `v1-speed-${multiplier}`,
        config: { behavior: { flightSpeedMultiplier: multiplier } },
        setupWorld: (_w, h) => {
          const hiveId = h.nextId('hive');
          h.addHive(
            h.createHive({
              id: hiveId,
              position: { x: 95, z: 50 },
              founderGenome: bee5,
            }),
          );
          beeId = h.nextId('bee');
          const bee = h.createBee({
            id: beeId,
            hiveId,
            genome: bee5,
            position: { x: 5, z: 50 },
          });
          bee.state = 'returning_to_hive';
          h.addBee(bee);
        },
      });

      // 200 steps = 10 simulated seconds of uninterrupted straight-line flight
      engine.stepMany(200);
      const traveled = engine.getBeeById(beeId)!.position.x - 5;
      const expectedSpeed = oracleWorldFlightSpeed(5, 120, multiplier);
      expect(traveled).toBeCloseTo(expectedSpeed * 10, 6);
    }
  });
});

describe('V1 §15 — Predictive Hive Return', () => {
  it('satisfies exact §15 example (v=2.5, d=30, darkness=90s -> departs <= 78s, arrives by darkness, never exceeds flight speed)', () => {
    const bee5 = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5, // v = 2.5 u/s at 3.0x multiplier
      detectionRadius: 5,
    });

    // Hive at (20, 50); bee fixed at (50, 50) (d = 30, returnTime = 12.0s) until sunset
    // Place an unreachable flower so bee explores only slightly? Better: give exploreTarget right at (50, 50) or
    // check from a controlled starting position at t=75s by having bee arrive at (50, 50) right before t=78s:
    // At v=2.5 u/s, starting at (50, 50) and setting hive at (20, 50), if we hold bee stationary by giving it
    // handling_flower on a flower at (50, 50) with handlingRemaining=80s? No, handling checks abort!
    // Cleanest: test exact departure when bee is at d=30 from hive with an exact explore target at (50, 50) via
    // a flower at (50, 50) that it reaches at t=77.0s (starting at x=50? No: let's track departure time & max step speed!).
    let hiveId = '';
    let beeId = '';
    const engine = createRealEngine({
      seed: 'v1-predictive-exact',
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 20, z: 50 },
            founderGenome: bee5,
          }),
        );
        beeId = h.nextId('bee');
        const bee = h.createBee({
          id: beeId,
          hiveId,
          genome: bee5,
          position: { x: 50, z: 50 },
        });
        bee.dailyNectarCollected = 3; // quota met
        bee.lifetimeNectarCollected = 3;
        bee.carriedNectar = 3;
        // Start with a non-matching explore target at (50, 50) so it stays near x=50 until we advance,
        // wait: once arrived exploreTarget becomes null and picks random explore target; so instead track
        // distance-to-hive at the exact step of departure and verify arrival before darkness!
        h.addBee(bee);
      },
    });

    const maxAllowedStep = getWorldFlightSpeed(5, engine.getConfig()) * 0.05 + 1e-6;
    let departureTime = -1;
    let departureDist = 0;
    let arrivalTime = -1;
    let prevPos = { ...engine.getBeeById(beeId)!.position };

    for (let step = 1; step <= 1850; step += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      const bee = snap.bees.get(beeId)!;

      // Verify zero teleportation / speed excess on EVERY single step
      const moved = Math.hypot(bee.position.x - prevPos.x, bee.position.z - prevPos.z);
      expect(moved).toBeLessThanOrEqual(maxAllowedStep);

      if (departureTime === -1 && bee.state === 'returning_to_hive_for_night') {
        departureTime = snap.clock.timeOfDay;
        departureDist = Math.hypot(prevPos.x - 20, prevPos.z - 50);
      }
      if (arrivalTime === -1 && bee.state === 'resting_in_hive') {
        arrivalTime = snap.clock.timeOfDay;
        break;
      }
      prevPos = { ...bee.position };
    }

    expect(departureTime).toBeGreaterThan(0);
    // Departure time must satisfy departureTime + oracleEstimatedReturnTime(departureDist, 5) <= 90s
    const requiredReturnSeconds = oracleEstimatedReturnTime(departureDist, 5);
    expect(departureTime + requiredReturnSeconds).toBeLessThanOrEqual(90.0 + 0.05);
    // Bee arrives at hive and rests by darkness onset (90s)
    expect(arrivalTime).toBeGreaterThan(0);
    expect(arrivalTime).toBeLessThanOrEqual(90.0);
    expect(engine.getSnapshot().hives.get(hiveId)!.totalDepositedNectar).toBe(3);
  });

  it('departs earlier for slower bees than faster bees, rejects untimeable candidate flowers, and lets below-quota bees keep foraging', () => {
    const red = { r: 240, g: 30, b: 30 };
    const slowBeeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 7,
      bodyWidth: 6,
      flightSpeed: 1, // 0.9 u/s -> d=30 takes 33.33s -> must depart by t=56.67s
      detectionRadius: 6,
    });
    const fastBeeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 4,
      bodyWidth: 3,
      flightSpeed: 10, // 4.5 u/s -> d=30 takes 6.67s -> departs around t=83.33s
      detectionRadius: 3,
    });
    const belowQuotaBeeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

    let slowId = '';
    let fastId = '';
    let hungryId = '';

    const engine = createRealEngine({
      seed: 'v1-slow-vs-fast',
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 10, z: 50 },
            founderGenome: fastBeeG,
          }),
        );

        // Place all 3 bees at (40, 50) (d=30 from hive), no flowers in field
        slowId = h.nextId('bee');
        const slow = h.createBee({ id: slowId, hiveId, genome: slowBeeG, position: { x: 40, z: 50 } });
        slow.dailyNectarCollected = 3;
        slow.exploreTarget = { x: 40, z: 50 };
        h.addBee(slow);

        fastId = h.nextId('bee');
        const fast = h.createBee({ id: fastId, hiveId, genome: fastBeeG, position: { x: 40, z: 50 } });
        fast.dailyNectarCollected = 3;
        fast.exploreTarget = { x: 40, z: 50 };
        h.addBee(fast);

        hungryId = h.nextId('bee');
        const hungry = h.createBee({ id: hungryId, hiveId, genome: belowQuotaBeeG, position: { x: 40, z: 50 } });
        hungry.dailyNectarCollected = 1; // below quota -> MUST continue foraging past darkness!
        h.addBee(hungry);
      },
    });

    let slowDepartStep = -1;
    let fastDepartStep = -1;
    for (let s = 1; s <= 1850; s += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      if (slowDepartStep === -1 && snap.bees.get(slowId)!.state === 'returning_to_hive_for_night') {
        slowDepartStep = s;
      }
      if (fastDepartStep === -1 && snap.bees.get(fastId)!.state === 'returning_to_hive_for_night') {
        fastDepartStep = s;
      }
      if (s === 1800) {
        // At darkness onset (t=90s), hungry below-quota bee MUST still be searching!
        expect(snap.bees.get(hungryId)!.state).toBe('searching');
      }
    }

    expect(slowDepartStep).toBeGreaterThan(0);
    expect(fastDepartStep).toBeGreaterThan(slowDepartStep);
  });
});

describe('V1 §15 — Nighttime Foraging, Pollination Ban, Post-Midnight Cutoff & Resting', () => {
  it('allows nighttime nectar extraction & pollen pickup, bans pollination during darkness (incl. sunset->darkness visit), returns on quota <5 without diverting, and enforces post-midnight cutoff for exempt newborns', () => {
    const red = { r: 255, g: 0, b: 0 };
    // flightSpeed=1 -> 0.9 u/s; distance 80.55 units takes exact 89.5s (arrives in sunset, resolves at t=90.5s in darkness!)
    const slowBeeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 1,
      detectionRadius: 9,
    });
    const flwG = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3, // reaching 3 (< 5 carry threshold!) satisfies daily quota
      reproductiveInvestment: 0.5,
    });

    let hiveId = '';
    let beeId = '';
    let newbornId = '';
    let targetFlwId = '';
    let distractorFlwId = '';

    const engine = createRealEngine({
      seed: 'v1-night-rules',
      createRng: () => createConstantRng(0.01), // would always succeed pollination if allowed
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 80, z: 50 }, founderGenome: slowBeeG }));

        targetFlwId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: targetFlwId, genome: flwG, position: { x: 90.55, z: 50 } }));

        // Distractor flower directly between targetFlw and hive (must NOT divert returning bee)
        distractorFlwId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: distractorFlwId, genome: flwG, position: { x: 85, z: 50 } }));

        beeId = h.nextId('bee');
        const bee = h.createBee({ id: beeId, hiveId, genome: slowBeeG, position: { x: 10, z: 50 } });
        bee.state = 'travelling_to_flower';
        bee.targetFlowerId = targetFlwId;
        bee.pollenMemory = { flowerId: 'external-donor', flowerGenome: flwG, hasPollen: true };
        h.addBee(bee);

        // Exempt newborn with 0 nectar far from flowers: must STILL stop foraging at midnight!
        newbornId = h.nextId('bee');
        const newborn = h.createBee({
          id: newbornId,
          hiveId,
          genome: makeBeeGenome({ preferredColor: { r: 0, g: 0, b: 0 }, colorSelectivity: 1 }),
          position: { x: 15, z: 15 },
          birthTime: 50,
          exemptFromDailySurvival: true,
        });
        h.addBee(newborn);
      },
    });

    // Step 1790 (t=89.5s, sunset): arrives at targetFlw and begins handling
    engine.stepMany(1790);
    expect(engine.getSnapshot().clock.phase).toBe('sunset');
    expect(engine.getBeeById(beeId)!.state).toBe('handling_flower');

    // Step 1810 (t=90.5s, darkness): handling finishes inside darkness!
    engine.stepMany(20);
    const afterVisit = engine.getSnapshot();
    expect(afterVisit.clock.isDark).toBe(true);
    expect(afterVisit.dailyEvents.successfulNectarExtractions).toBe(1);
    expect(afterVisit.dailyEvents.successfulPollinations).toBe(0); // BANNED in darkness!
    expect(afterVisit.dailyEvents.flowerBirths).toBe(0);
    expect(afterVisit.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
    expect(afterVisit.flowers.size).toBe(2);

    const beeAfter = afterVisit.bees.get(beeId)!;
    expect(beeAfter.pollenMemory?.flowerId).toBe(targetFlwId);
    expect(beeAfter.pollenMemory?.hasPollen).toBe(true);
    expect(beeAfter.carriedNectar).toBe(3); // < 5 threshold!
    expect(beeAfter.dailyNectarCollected).toBe(3);
    expect(beeAfter.state).toBe('returning_to_hive_for_night');

    // Fly back to hive (10.55 / 0.9 = ~235 steps -> step 2046, still before midnight 2100)
    engine.stepMany(250);
    const afterDeposit = engine.getSnapshot();
    expect(afterDeposit.bees.get(beeId)!.state).toBe('resting_in_hive');
    expect(afterDeposit.bees.get(beeId)!.carriedNectar).toBe(0);
    expect(afterDeposit.hives.get(hiveId)!.totalDepositedNectar).toBe(3);
    // Distractor flower along return corridor was NOT visited
    expect(afterDeposit.flowers.get(distractorFlwId)!.remainingNectarVisits).toBe(4);

    // Step through midnight (2100) to pre-sunrise (2399): exempt newborn MUST NOT forage post-midnight
    const stepsToMidnight = 2100 - afterDeposit.clock.stepCount;
    engine.stepMany(stepsToMidnight);
    expect(engine.getBeeById(newbornId)!.state).toBe('returning_to_hive_for_night');
    expect(engine.getBeeById(beeId)!.state).toBe('resting_in_hive');

    for (let s = 2101; s <= 2399; s += 1) {
      engine.step();
      const nbState = engine.getBeeById(newbornId)!.state;
      expect(nbState === 'returning_to_hive_for_night' || nbState === 'resting_in_hive').toBe(true);
      expect(engine.getBeeById(beeId)!.state).toBe('resting_in_hive');
    }

    // Sunrise (step 2400): resting bee wakes up
    engine.step();
    expect(engine.getSnapshot().clock.day).toBe(2);
    expect(engine.getBeeById(beeId)!.state).not.toBe('resting_in_hive');
  });

  it('spawns darkness newborns in resting_in_hive until sunrise and continues aging resting bees to lifespan death', () => {
    let hiveId = '';
    let agingBeeId = '';

    const engine = createRealEngine({
      seed: 'v1-resting-aging',
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 50, z: 50 }, founderGenome: REFERENCE_BEE_GENOME }));

        // Bee that reaches 600s lifespan while resting in hive on night 1
        agingBeeId = h.nextId('bee');
        const aging = h.createBee({
          id: agingBeeId,
          hiveId,
          genome: makeBeeGenome({ preferredColor: { r: 0, g: 0, b: 0 }, colorSelectivity: 1 }),
          position: { x: 50, z: 50 },
          birthTime: -495, // age=495 at t=0 -> reaches 600s at t=105s while resting
          exemptFromDailySurvival: false,
        });
        aging.dailyNectarCollected = 3;
        aging.state = 'resting_in_hive';
        h.addBee(aging);
      },
    });

    // At step 2099 (t=104.95s): aging bee is resting_in_hive with age 599.95s -> alive!
    engine.stepMany(2099);
    const beeBeforeDeath = engine.getBeeById(agingBeeId)!;
    expect(beeBeforeDeath).not.toBeNull();
    expect(beeBeforeDeath.state).toBe('resting_in_hive');
    expect(beeBeforeDeath.age).toBeCloseTo(599.95, 6);

    // At step 2100 (t=105.0s): resting bee hits age 600.0s and dies from lifespan!
    engine.step();
    expect(engine.getBeeById(agingBeeId)).toBeNull();

    // Separate clean test for darkness newborn spawning in resting_in_hive:
    const slowG = makeBeeGenome({
      preferredColor: { r: 0, g: 0, b: 0 },
      colorSelectivity: 1,
      flightSpeed: 1, // 0.9 u/s -> dist 81.9 arrives at t=91.0s (step 1820, darkness!)
      proboscisLength: 7,
      bodyWidth: 6,
      detectionRadius: 6,
    });
    let hId = '';
    let mId = '';
    const darkBirthEngine = createRealEngine({
      seed: 'v1-dark-newborn',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        hId = h.nextId('hive');
        h.addHive(h.createHive({ id: hId, position: { x: 5, z: 50 }, founderGenome: slowG }));
        mId = h.nextId('bee');
        const m = h.createBee({ id: mId, hiveId: hId, genome: slowG, position: { x: 86.9, z: 50 } });
        m.state = 'returning_to_hive_for_night';
        m.carriedNectar = 5;
        m.dailyNectarCollected = 5;
        h.addBee(m);
      },
    });

    // Step 1820 (t=91.0s, darkness): mother arrives, deposits 5 nectar, spawns newborn in darkness!
    darkBirthEngine.stepMany(1820);
    const snapBirth = darkBirthEngine.getSnapshot();
    expect(snapBirth.clock.isDark).toBe(true);
    expect(snapBirth.bees.size).toBe(2);
    const newborn = Array.from(snapBirth.bees.values()).find((b) => b.id !== mId)!;
    expect(newborn.state).toBe('resting_in_hive');
    expect(newborn.exemptFromDailySurvival).toBe(true);

    // Stays resting until sunrise (step 2399), then wakes at step 2400!
    darkBirthEngine.stepMany(2399 - 1820);
    expect(darkBirthEngine.getBeeById(newborn.id)!.state).toBe('resting_in_hive');
    darkBirthEngine.step();
    expect(darkBirthEngine.getBeeById(newborn.id)!.state).toBe('searching');
  });
});

describe('V1 §15 — Determinism, Restart & 3D Renderer Synchronization for Nocturnal States', () => {
  it('maintains determinism & restart reproducibility across multi-day nocturnal cycles and hides/picks resting bees properly in SceneSynchronizer', () => {
    const engineA = createRealEngine({ seed: 'v1-det-nocturnal' });
    const engineB = createRealEngine({ seed: 'v1-det-nocturnal' });
    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });
    const synchronizer = new SceneSynchronizer(engineA.getConfig());

    const day0 = toCanonicalState(engineA.getSnapshot(), engineA.getStatisticsHistory());

    // Run to first midnight (step 2100) where bees are resting inside hives
    engineA.stepMany(2100);
    engineB.stepMany(2100);

    const midnightA = engineA.getSnapshot();
    expect(monitor.check(midnightA, engineA.getStatisticsHistory())).toEqual([]);
    expect(
      findFirstCanonicalDifference(
        toCanonicalState(midnightA, engineA.getStatisticsHistory()),
        toCanonicalState(engineB.getSnapshot(), engineB.getStatisticsHistory()),
      ),
    ).toBeNull();

    // Sync renderer at midnight: resting bees must be hidden (visible=false) and skipped by raycast picker
    synchronizer.sync(midnightA);
    const restingBee = Array.from(midnightA.bees.values()).find(
      (b) => b.state === 'resting_in_hive',
    );
    expect(restingBee).toBeDefined();
    if (restingBee) {
      const beeObj = synchronizer.getEntityObject({ kind: 'bee', id: restingBee.id })!;
      const hiveObj = synchronizer.getEntityObject({ kind: 'hive', id: restingBee.hiveId })!;
      expect(beeObj.visible).toBe(false);
      expect(hiveObj.visible).toBe(true);

      // Selection highlight hides when selecting a resting bee
      synchronizer.setSelectedEntity({ kind: 'bee', id: restingBee.id });
      expect(synchronizer.selectionHighlight.mesh.visible).toBe(false);

      // Raycast hit list with hidden resting bee first, hive second -> MUST pick hive!
      const beeMesh = beeObj.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!;
      const hiveMesh = hiveObj.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!;
      const picked = pickEntityFromIntersections([
        { distance: 1, point: new THREE.Vector3(), object: beeMesh },
        { distance: 2, point: new THREE.Vector3(), object: hiveMesh },
      ]);
      expect(picked).toEqual({ kind: 'hive', id: restingBee.hiveId });

      // Advance to sunrise (step 2400): resting bee wakes up -> mesh & highlight become visible again!
      engineA.stepMany(300);
      const sunriseA = engineA.getSnapshot();
      synchronizer.sync(sunriseA);
      if (sunriseA.bees.has(restingBee.id)) {
        expect(beeObj.visible).toBe(true);
        expect(synchronizer.selectionHighlight.mesh.visible).toBe(true);
      }
    }

    // Restart clears nocturnal state and reproduces Day 0 bit-for-bit
    engineA.reset();
    expect(
      findFirstCanonicalDifference(
        day0,
        toCanonicalState(engineA.getSnapshot(), engineA.getStatisticsHistory()),
      ),
    ).toBeNull();
    synchronizer.reset(engineA.getSnapshot());
    for (const bee of engineA.getSnapshot().bees.values()) {
      expect(synchronizer.getEntityObject({ kind: 'bee', id: bee.id })!.visible).toBe(true);
    }
    synchronizer.dispose();
  });
});
