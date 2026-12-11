/**
 * Independent integration tests for V2 Global Flower and Bee Spawn Caps
 * (TEST_PLAN.md §20.4, DESIGN.md §8.6, §9.1, §19, ARCHITECTURE.md §5.5, §10.1).
 */
import { describe, expect, it } from 'vitest';
import { SimulationController } from '../../src/app/simulationController.ts';
import {
  ContinuousInvariantMonitor,
  REFERENCE_BEE_GENOME,
  createConstantRng,
  createRealEngine,
  findFirstCanonicalDifference,
  makeBeeGenome,
  makeFlowerGenome,
  toCanonicalState,
} from '../fixtures/index.ts';

describe('V2 §20.4 — Global Spawn Caps', () => {
  it('applies valid independent caps while running or paused, rejects invalid values atomically, and preserves defaults', () => {
    const engine = createRealEngine({ seed: 'v2-caps-api' });
    expect(engine.getPopulationCaps()).toEqual({ maxFlowers: 2000, maxBees: 2000 });
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);
    expect(engine.getSnapshot().hives.size).toBe(3);

    const controller = new SimulationController({
      engine,
      initialRunning: false, // paused
    });

    // Valid edit while paused updates caps immediately without restarting or killing organisms
    expect(controller.setPopulationCaps({ maxFlowers: 12 })).toBe(true);
    expect(controller.getUiState().populationCaps).toEqual({ maxFlowers: 12, maxBees: 2000 });
    expect(engine.getSnapshot().config.population.maxFlowers).toBe(12);
    expect(engine.getSnapshot().config.population.maxBees).toBe(2000);
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().clock.stepCount).toBe(0);

    // Edit other species independently while running
    controller.play();
    engine.stepMany(5);
    expect(controller.setPopulationCaps({ maxBees: 15 })).toBe(true);
    expect(controller.getUiState().populationCaps).toEqual({ maxFlowers: 12, maxBees: 15 });
    expect(engine.getSnapshot().clock.stepCount).toBe(5);
    expect(engine.getSnapshot().bees.size).toBe(45);

    // Invalid commands return false and leave active limits completely unchanged (including atomic mixed object)
    for (const invalid of [
      { maxFlowers: 0 },
      { maxFlowers: -10 },
      { maxFlowers: 2001 },
      { maxFlowers: 10.5 },
      { maxFlowers: Number.NaN },
      { maxFlowers: Number.POSITIVE_INFINITY },
      { maxBees: 0 },
      { maxBees: 2001 },
      { maxBees: 2.2 },
      { maxFlowers: 500, maxBees: 2001 }, // one valid + one invalid -> atomic rejection!
      { maxFlowers: 0, maxBees: 500 },
    ]) {
      expect(controller.setPopulationCaps(invalid)).toBe(false);
      expect(engine.getPopulationCaps()).toEqual({ maxFlowers: 12, maxBees: 15 });
      expect(controller.getUiState().populationCaps).toEqual({ maxFlowers: 12, maxBees: 15 });
    }

    controller.dispose();
  });

  it('admits 1 flower at cap-1, blocks at cap, reserves pending births across simultaneous same-step pollinations, and NEVER increments flowerReproductionSpaceFailures', () => {
    const red = { r: 230, g: 50, b: 50 };
    const beeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    const flwG = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0.8,
    });

    // 3 living flowers, maxFlowers = 4 -> only 1 global slot free; 3 bees finish pollinations simultaneously!
    const engine = createRealEngine({
      seed: 'v2-flower-cap-same-step',
      config: { population: { maxFlowers: 4 } },
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 10 }, founderGenome: beeG }));

        const positions = [
          { x: 30, z: 50 },
          { x: 50, z: 50 },
          { x: 70, z: 50 },
        ];
        for (const pos of positions) {
          const flwId = h.nextId('flower');
          h.addFlower(h.createFlower({ id: flwId, genome: flwG, position: pos }));

          const bee = h.createBee({ id: h.nextId('bee'), hiveId, genome: beeG, position: pos });
          bee.pollenMemory = { flowerId: `donor-${flwId}`, flowerGenome: flwG, hasPollen: true };
          bee.state = 'handling_flower';
          bee.targetFlowerId = flwId;
          bee.handlingRemaining = 0.05;
          h.addBee(bee);
        }
      },
    });

    const monitor = new ContinuousInvariantMonitor({
      enforceNocturnalRules: true,
      enforceStaticGlobalCaps: true,
    });

    // Step 1: 3 simultaneous pollinations compete for 1 slot -> exactly 1 admitted, 2 blocked by cap!
    engine.step();
    const snap1 = engine.getSnapshot();
    expect(snap1.flowers.size).toBe(4);
    expect(snap1.dailyEvents.flowerBirths).toBe(1);
    expect(snap1.dailyEvents.successfulPollinations).toBe(1);
    // CRITICAL V2 REQUIREMENT: flower cap rejections MUST NOT increment flowerReproductionSpaceFailures!
    expect(snap1.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
    expect(monitor.check(snap1, engine.getStatisticsHistory())).toEqual([]);

    // Now at exact cap (4/4): another pollination must be rejected without space failure or deferred spawn
    const engineAtCap = createRealEngine({
      seed: 'v2-flower-at-cap',
      config: { population: { maxFlowers: 1 } },
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 10, z: 10 }, founderGenome: beeG }));
        const flwId = h.nextId('flower');
        h.addFlower(h.createFlower({ id: flwId, genome: flwG, position: { x: 50, z: 50 } }));
        const bee = h.createBee({ id: h.nextId('bee'), hiveId, genome: beeG, position: { x: 50, z: 50 } });
        bee.pollenMemory = { flowerId: 'external-donor', flowerGenome: flwG, hasPollen: true };
        bee.state = 'handling_flower';
        bee.targetFlowerId = flwId;
        bee.handlingRemaining = 0.05;
        h.addBee(bee);
      },
    });
    engineAtCap.step();
    const snapCap = engineAtCap.getSnapshot();
    expect(snapCap.flowers.size).toBe(1);
    expect(snapCap.dailyEvents.flowerBirths).toBe(0);
    expect(snapCap.dailyEvents.successfulPollinations).toBe(0);
    expect(snapCap.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
  });

  it('enforces global maxBees across simultaneous multi-hive deposits, consumes bee credit, and retains per-hive 50 living & 20 daily limits', () => {
    let hive1Id = '';
    let hive2Id = '';
    let bee1Id = '';
    let bee2Id = '';

    // 2 hives with 2 bees each (4 living total); maxBees = 5 -> only 1 global slot across BOTH hives!
    const engine = createRealEngine({
      seed: 'v2-bee-cap-multi-hive',
      config: { population: { maxBees: 5 } },
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        hive1Id = h.nextId('hive');
        hive2Id = h.nextId('hive');
        h.addHive(h.createHive({ id: hive1Id, position: { x: 25, z: 50 }, founderGenome: REFERENCE_BEE_GENOME }));
        h.addHive(h.createHive({ id: hive2Id, position: { x: 75, z: 50 }, founderGenome: REFERENCE_BEE_GENOME }));

        bee1Id = h.nextId('bee');
        const b1 = h.createBee({ id: bee1Id, hiveId: hive1Id, genome: REFERENCE_BEE_GENOME, position: { x: 25, z: 50 } });
        b1.state = 'depositing';
        b1.carriedNectar = 10; // 2 reproduction attempts
        h.addBee(b1);
        h.addBee(h.createBee({ id: h.nextId('bee'), hiveId: hive1Id, genome: REFERENCE_BEE_GENOME, position: { x: 25, z: 50 } }));

        bee2Id = h.nextId('bee');
        const b2 = h.createBee({ id: bee2Id, hiveId: hive2Id, genome: REFERENCE_BEE_GENOME, position: { x: 75, z: 50 } });
        b2.state = 'depositing';
        b2.carriedNectar = 10; // 2 reproduction attempts
        h.addBee(b2);
        h.addBee(h.createBee({ id: h.nextId('bee'), hiveId: hive2Id, genome: REFERENCE_BEE_GENOME, position: { x: 75, z: 50 } }));
      },
    });

    const monitor = new ContinuousInvariantMonitor({
      enforceNocturnalRules: true,
      enforceStaticGlobalCaps: true,
    });

    // Step 1: 4 total reproduction attempts across 2 hives compete for 1 global bee slot
    engine.step();
    const snap = engine.getSnapshot();
    expect(snap.bees.size).toBe(5);
    expect(snap.dailyEvents.beeBirths).toBe(1);
    expect(snap.dailyEvents.beeReproductionLimitFailures).toBe(3);
    // Both depositing bees consumed their 10 nectar credit (0 remaining) despite cap rejections
    expect(snap.bees.get(bee1Id)!.depositedNectarCredit).toBe(0);
    expect(snap.bees.get(bee2Id)!.depositedNectarCredit).toBe(0);
    expect(monitor.check(snap, engine.getStatisticsHistory())).toEqual([]);

    // Verify per-hive 50-living limit still caps 3 hives at 150 even with maxBees=2000
    const enginePerHive = createRealEngine({
      seed: 'v2-per-hive-retained',
      config: { population: { maxBees: 2000 } },
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hId = h.nextId('hive');
        h.addHive(h.createHive({ id: hId, position: { x: 50, z: 50 }, founderGenome: REFERENCE_BEE_GENOME }));
        for (let i = 0; i < 50; i += 1) {
          const b = h.createBee({ id: h.nextId('bee'), hiveId: hId, genome: REFERENCE_BEE_GENOME, position: { x: 50, z: 50 } });
          if (i === 0) {
            b.state = 'depositing';
            b.carriedNectar = 5;
          }
          h.addBee(b);
        }
      },
    });
    enginePerHive.step();
    expect(enginePerHive.getSnapshot().bees.size).toBe(50);
    expect(enginePerHive.getSnapshot().dailyEvents.beeReproductionLimitFailures).toBe(1);
  });

  it('lowers caps without forced removals, blocks births until room exists, raises caps without replaying blocked spawns, and keeps the other species unaffected', () => {
    const red = { r: 240, g: 30, b: 30 };
    const beeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    const flwG = makeFlowerGenome({
      color: red,
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0.8,
    });

    let hiveId = '';
    const engine = createRealEngine({
      seed: 'v2-cap-lower-raise',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 20, z: 50 }, founderGenome: beeG }));

        // 4 living flowers (2 of them expire at step 2 -> leaves 2 living flowers)
        const f1 = h.nextId('flower');
        h.addFlower(h.createFlower({ id: f1, genome: flwG, position: { x: 40, z: 50 } }));
        h.addFlower(h.createFlower({ id: h.nextId('flower'), genome: flwG, position: { x: 50, z: 50 } }));
        h.addFlower(
          h.createFlower({ id: h.nextId('flower'), genome: flwG, position: { x: 60, z: 50 }, birthTime: -359.9 }),
        );
        h.addFlower(
          h.createFlower({ id: h.nextId('flower'), genome: flwG, position: { x: 70, z: 50 }, birthTime: -359.9 }),
        );

        // Bee A finishes pollinating f1 on step 1
        const beeA = h.createBee({ id: h.nextId('bee'), hiveId, genome: beeG, position: { x: 40, z: 50 } });
        beeA.pollenMemory = { flowerId: 'donor-a', flowerGenome: flwG, hasPollen: true };
        beeA.state = 'handling_flower';
        beeA.targetFlowerId = f1;
        beeA.handlingRemaining = 0.05;
        h.addBee(beeA);

        // Bee B deposits 5 nectar on step 1 -> bee birth MUST STILL SUCCEED even though maxFlowers is lowered!
        const beeB = h.createBee({ id: h.nextId('bee'), hiveId, genome: beeG, position: { x: 20, z: 50 } });
        beeB.state = 'depositing';
        beeB.carriedNectar = 5;
        h.addBee(beeB);
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });

    // Lower maxFlowers to 3 (below current 4 living flowers); keep maxBees at 2000
    expect(engine.setPopulationCaps({ maxFlowers: 3 })).toBe(true);
    // Zero forced removals!
    expect(engine.getSnapshot().flowers.size).toBe(4);

    // Step 1: flower birth blocked (4 >= 3), bee birth SUCCEEDS (other species unaffected!)
    engine.step();
    const snap1 = engine.getSnapshot();
    expect(snap1.flowers.size).toBe(4);
    expect(snap1.dailyEvents.flowerBirths).toBe(0);
    expect(snap1.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
    expect(snap1.bees.size).toBe(3); // 2 + 1 newborn!
    expect(snap1.dailyEvents.beeBirths).toBe(1);
    expect(monitor.check(snap1, engine.getStatisticsHistory())).toEqual([]);

    // Step 2: 2 aging flowers expire naturally -> living flowers drops to 2 (below cap 3)
    // Blocked birth from step 1 MUST NOT replay!
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(2);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(0);

    // Raising cap to 10 also does NOT replay previously blocked spawn!
    expect(engine.setPopulationCaps({ maxFlowers: 10 })).toBe(true);
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(2);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(0);
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
  });

  it('restarts deterministically with capped initial placement (cap=1, partial flower patch, even hive staffing) and preserves active caps on restart', () => {
    const engineA = createRealEngine({ seed: 'v2-cap-restart' });
    const engineB = createRealEngine({ seed: 'v2-cap-restart' });

    // Set low caps via live command (must NOT restart yet)
    expect(engineA.setPopulationCaps({ maxFlowers: 4, maxBees: 5 })).toBe(true);
    expect(engineA.getSnapshot().flowers.size).toBe(60);
    expect(engineA.getSnapshot().bees.size).toBe(45);

    // Restart with same seed -> active caps (4 flowers = 1 patch of 3 + partial patch of 1; 5 bees across 3 hives = 2, 2, 1)
    engineA.reset();
    const snap45 = engineA.getSnapshot();
    expect(snap45.hives.size).toBe(3); // hives never counted toward cap
    expect(snap45.flowers.size).toBe(4);
    expect(snap45.bees.size).toBe(5);

    // Verify even distribution across 3 hives: [2, 2, 1]
    const countsByHive = new Map<string, number>();
    for (const hiveId of snap45.hives.keys()) countsByHive.set(hiveId, 0);
    for (const bee of snap45.bees.values()) {
      countsByHive.set(bee.hiveId, (countsByHive.get(bee.hiveId) ?? 0) + 1);
    }
    expect(Array.from(countsByHive.values()).sort((a, b) => b - a)).toEqual([2, 2, 1]);

    // Twin engine with same caps & seed produces bit-for-bit identical capped initial world!
    engineB.setPopulationCaps({ maxFlowers: 4, maxBees: 5 });
    engineB.reset();
    expect(
      findFirstCanonicalDifference(
        toCanonicalState(snap45, engineA.getStatisticsHistory()),
        toCanonicalState(engineB.getSnapshot(), engineB.getStatisticsHistory()),
      ),
    ).toBeNull();

    // Test minimum cap = 1 for both species
    expect(engineA.setPopulationCaps({ maxFlowers: 1, maxBees: 1 })).toBe(true);
    engineA.reset();
    const snap11 = engineA.getSnapshot();
    expect(snap11.hives.size).toBe(3);
    expect(snap11.flowers.size).toBe(1);
    expect(snap11.bees.size).toBe(1);
    const monitor = new ContinuousInvariantMonitor({
      enforceNocturnalRules: true,
      enforceStaticGlobalCaps: true,
    });
    expect(monitor.check(snap11, engineA.getStatisticsHistory())).toEqual([]);
  });

  it('preserves deterministic execution and speed independence when live cap edits occur at identical fixed-step boundaries', () => {
    const seed = 'v2-cap-determinism-speed';
    const edits: ReadonlyMap<number, { maxFlowers?: number; maxBees?: number }> = new Map([
      [200, { maxFlowers: 55 }],
      [600, { maxBees: 30 }],
      [1500, { maxFlowers: 120, maxBees: 80 }],
      [2150, { maxFlowers: 40 }],
    ]);
    const totalSteps = 2500;

    // Run 1: single-step 1x execution
    const run1x = createRealEngine({ seed });
    for (let s = 1; s <= totalSteps; s += 1) {
      const edit = edits.get(s);
      if (edit) expect(run1x.setPopulationCaps(edit)).toBe(true);
      run1x.step();
    }

    // Run 2: batched execution (10x / 50x chunks stopping at exact edit boundaries)
    const runBatched = createRealEngine({ seed });
    const editSteps = Array.from(edits.keys()).sort((a, b) => a - b);
    let current = 0;
    for (const targetEditStep of editSteps) {
      const stepsBefore = targetEditStep - 1 - current;
      if (stepsBefore > 0) {
        runBatched.stepMany(stepsBefore);
        current += stepsBefore;
      }
      expect(runBatched.setPopulationCaps(edits.get(targetEditStep)!)).toBe(true);
      runBatched.step();
      current += 1;
    }
    if (totalSteps > current) {
      runBatched.stepMany(totalSteps - current);
    }

    const diff = findFirstCanonicalDifference(
      toCanonicalState(run1x.getSnapshot(), run1x.getStatisticsHistory()),
      toCanonicalState(runBatched.getSnapshot(), runBatched.getStatisticsHistory()),
    );
    expect(diff).toBeNull();
    expect(run1x.getPopulationCaps()).toEqual({ maxFlowers: 40, maxBees: 80 });
  });

  it('TEST_PLAN §20.4: lowering flower cap from 100 living to 80 keeps all 100, blocks at 100 and 80, permits one birth at 79 back to 80, and blocks again at 80 (plus equivalent bee cap lowering)', () => {
    const red = { r: 230, g: 40, b: 40 };
    const beeG = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });
    // Small petalSize=2 (2 + 6 + 6 + 2*3 = 20) -> radius 0.4, easy spacing on 8-unit grid
    const flwG = makeFlowerGenome({
      color: red,
      petalSize: 2,
      corollaDepth: 6,
      corollaWidth: 6,
      nectarProduction: 3,
      reproductiveInvestment: 0.9,
    });

    const engine = createRealEngine({
      seed: 'v2-cap-100-80-79-80',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 96, z: 96 }, founderGenome: beeG }));

        const persistentFlowerIds: string[] = [];
        for (let i = 0; i < 100; i += 1) {
          const col = i % 10;
          const row = Math.floor(i / 10);
          const pos = { x: 8 + col * 8, z: 8 + row * 8 };
          // 0..78 stay alive; 79 expires on step 3 (80->79); 80..99 expire on step 2 (100->80)
          const birthTime = i >= 80 ? -359.9 : i === 79 ? -359.85 : 0;
          const flwId = h.nextId('flower');
          h.addFlower(h.createFlower({ id: flwId, genome: flwG, position: pos, birthTime }));
          if (i < 4) {
            persistentFlowerIds.push(flwId);
          }
        }

        // 4 bees finish pollinating on steps 1, 2, 3, and 4 respectively
        for (let b = 0; b < 4; b += 1) {
          const targetId = persistentFlowerIds[b]!;
          const pos = { x: 8 + b * 8, z: 8 };
          const bee = h.createBee({ id: h.nextId('bee'), hiveId, genome: beeG, position: pos });
          bee.pollenMemory = { flowerId: `donor-${b}`, flowerGenome: flwG, hasPollen: true };
          bee.state = 'handling_flower';
          bee.targetFlowerId = targetId;
          bee.handlingRemaining = 0.05 * (b + 1);
          h.addBee(bee);
        }
      },
    });

    const monitor = new ContinuousInvariantMonitor({ enforceNocturnalRules: true });
    expect(engine.getSnapshot().flowers.size).toBe(100);

    // Lower cap to 80 -> all 100 living flowers remain intact
    expect(engine.setPopulationCaps({ maxFlowers: 80 })).toBe(true);
    expect(engine.getSnapshot().flowers.size).toBe(100);

    // Step 1 (100 living >= 80): bee 0 pollination blocked without space failure
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(100);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(0);
    expect(engine.getSnapshot().dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Step 2 (20 flowers expire -> 80 living == 80): bee 1 pollination still blocked at exact cap 80!
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(80);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(0);
    expect(engine.getSnapshot().dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Step 3 (1 flower expires -> 79 living < 80): bee 2 pollination ADMITTED, bringing living 79 -> 80!
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(80);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(1);
    expect(engine.getSnapshot().dailyEvents.successfulPollinations).toBe(1);
    expect(engine.getSnapshot().dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Step 4 (80 living == 80 again): bee 3 pollination blocked again!
    engine.step();
    expect(engine.getSnapshot().flowers.size).toBe(80);
    expect(engine.getSnapshot().dailyEvents.flowerBirths).toBe(1);
    expect(engine.getSnapshot().dailyEvents.flowerReproductionSpaceFailures).toBe(0);
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);

    // Equivalent bee cap lowering below live count (10 -> 8 -> 7 -> 8) + restart preservation
    const beeEngine = createRealEngine({
      seed: 'v2-bee-cap-10-8-7-8',
      createRng: () => createConstantRng(0.05),
      setupWorld: (_w, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(h.createHive({ id: hiveId, position: { x: 50, z: 50 }, founderGenome: REFERENCE_BEE_GENOME }));
        // 10 living bees: 7 persistent (0..6), 1 expires at step 3 (idx 7), 2 expire at step 2 (idx 8, 9)
        for (let i = 0; i < 10; i += 1) {
          const birthTime = i >= 8 ? -599.9 : i === 7 ? -599.85 : 0;
          const bee = h.createBee({
            id: h.nextId('bee'),
            hiveId,
            genome: REFERENCE_BEE_GENOME,
            position: { x: 50, z: 50 },
            birthTime,
          });
          // Bees 0, 1, 2 deposit on steps 1, 2, 3 (v=2.5 u/s = 0.125 u/step -> 0, 0.15, 0.30 units)
          if (i < 3) {
            bee.position = { x: 50 + i * 0.15, z: 50 };
            bee.state = i === 0 ? 'depositing' : 'returning_to_hive';
            bee.carriedNectar = 5;
          }
          h.addBee(bee);
        }
      },
    });
    expect(beeEngine.setPopulationCaps({ maxBees: 8 })).toBe(true);
    expect(beeEngine.getSnapshot().bees.size).toBe(10); // zero forced removals

    // Step 1 (10 >= 8): bee 0 blocked
    beeEngine.step();
    expect(beeEngine.getSnapshot().bees.size).toBe(10);
    expect(beeEngine.getSnapshot().dailyEvents.beeBirths).toBe(0);

    // Step 2 (2 expire -> 8 == 8): bee 1 still blocked at 8
    beeEngine.step();
    expect(beeEngine.getSnapshot().bees.size).toBe(8);
    expect(beeEngine.getSnapshot().dailyEvents.beeBirths).toBe(0);

    // Step 3 (1 expires -> 7 < 8): bee 2 admitted, bringing living 7 -> 8!
    beeEngine.step();
    expect(beeEngine.getSnapshot().bees.size).toBe(8);
    expect(beeEngine.getSnapshot().dailyEvents.beeBirths).toBe(1);

    // Restart preserves active caps (maxFlowers=2000, maxBees=8)
    beeEngine.reset();
    expect(beeEngine.getPopulationCaps()).toEqual({ maxFlowers: 2000, maxBees: 8 });
  });
});
