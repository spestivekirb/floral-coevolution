import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../../src/shared/config.ts';
import { distance2D, getWorldDetectionRadius } from '../../../src/shared/math.ts';
import {
  calculateFlowerAttractionScore,
  calculateFlowerSelectionProbabilities,
  detectEligibleFlowers,
  isFlowerEligible,
  selectTargetFlower,
  updateBeeBehaviorAndMovement,
} from '../../../src/simulation/behavior/index.ts';
import { createEcologyStepDelegate } from '../../../src/simulation/ecology/index.ts';
import {
  createControlledRng,
  makeBee,
  makeBeeGenome,
  makeFlower,
  makeFlowerGenome,
  makeHive,
  makeMockGenetics,
  makeMockStepContext,
  makeWorldState,
  specColorSimilarity,
} from './testHelpers.ts';

describe('Flower detection and selection (ECO-01 through ECO-13)', () => {
  it('ECO-01 & ECO-02: maps minimum detection gene (1) to 5 units and maximum (10) to 30 units', () => {
    expect(getWorldDetectionRadius(1)).toBeCloseTo(5, 10);
    expect(getWorldDetectionRadius(10)).toBeCloseTo(30, 10);

    const minBee = makeBee('bee-min', 'hive-1', {
      position: { x: 50, z: 50 },
      genome: makeBeeGenome({
        proboscisLength: 7,
        bodyWidth: 6,
        flightSpeed: 6,
        detectionRadius: 1,
        colorSelectivity: 0,
      }),
    });
    const at5 = makeFlower('f-at-5', { position: { x: 55, z: 50 } });
    const beyond5 = makeFlower('f-beyond-5', { position: { x: 55.01, z: 50 } });

    expect(isFlowerEligible(minBee, at5, specColorSimilarity)).toBe(true);
    expect(isFlowerEligible(minBee, beyond5, specColorSimilarity)).toBe(false);

    const maxBee = makeBee('bee-max', 'hive-1', {
      position: { x: 50, z: 50 },
      genome: makeBeeGenome({
        proboscisLength: 4,
        bodyWidth: 3,
        flightSpeed: 3,
        detectionRadius: 10,
        colorSelectivity: 0,
      }),
    });
    const at30 = makeFlower('f-at-30', { position: { x: 80, z: 50 } });
    const beyond30 = makeFlower('f-beyond-30', { position: { x: 80.01, z: 50 } });

    expect(isFlowerEligible(maxBee, at30, specColorSimilarity)).toBe(true);
    expect(isFlowerEligible(maxBee, beyond30, specColorSimilarity)).toBe(false);
  });

  it('ECO-03: excludes flowers outside detection radius', () => {
    const bee = makeBee('bee-1', 'hive-1', {
      position: { x: 10, z: 10 },
      genome: makeBeeGenome({
        proboscisLength: 7,
        bodyWidth: 6,
        flightSpeed: 6,
        detectionRadius: 1, // 5 world units
        colorSelectivity: 0,
      }),
    });
    const inside = makeFlower('f-in', { position: { x: 13, z: 14 } }); // dist = 5
    const outside = makeFlower('f-out', { position: { x: 16, z: 10 } }); // dist = 6
    const world = makeWorldState({ flowers: [inside, outside], bees: [bee] });
    const { ctx } = makeMockStepContext({ world, rng: createControlledRng() });

    const eligible = detectEligibleFlowers(bee, ctx, specColorSimilarity);
    expect(eligible.map((f) => f.id)).toEqual(['f-in']);
  });

  it('ECO-04 & ECO-05: excludes flowers below colour selectivity and includes exact threshold', () => {
    const flowerColor = { r: 255, g: 0, b: 0 };
    const preferredColor = { r: 0, g: 0, b: 0 };
    const exactSim = specColorSimilarity(flowerColor, preferredColor);

    const strictBee = makeBee('bee-strict', 'hive-1', {
      position: { x: 50, z: 50 },
      genome: makeBeeGenome({
        preferredColor,
        colorSelectivity: exactSim + 0.001,
      }),
    });
    const exactBee = makeBee('bee-exact', 'hive-1', {
      position: { x: 50, z: 50 },
      genome: makeBeeGenome({
        preferredColor,
        colorSelectivity: exactSim,
      }),
    });
    const flower = makeFlower('f-red', {
      position: { x: 52, z: 50 },
      genome: makeFlowerGenome({ color: flowerColor }),
    });

    expect(isFlowerEligible(strictBee, flower, specColorSimilarity)).toBe(false);
    expect(isFlowerEligible(exactBee, flower, specColorSimilarity)).toBe(true);
  });

  it('ECO-06: excludes the most recently visited flower', () => {
    const bee = makeBee('bee-1', 'hive-1', {
      position: { x: 50, z: 50 },
      lastVisitedFlowerId: 'f-1',
    });
    const f1 = makeFlower('f-1', { position: { x: 51, z: 50 } });
    const f2 = makeFlower('f-2', { position: { x: 52, z: 50 } });
    const world = makeWorldState({ flowers: [f1, f2], bees: [bee] });
    const { ctx } = makeMockStepContext({ world, rng: createControlledRng() });

    const eligible = detectEligibleFlowers(bee, ctx, specColorSimilarity);
    expect(eligible.map((f) => f.id)).toEqual(['f-2']);
  });

  it('ECO-07: dead flowers cannot be selected even if returned by a stale spatial query', () => {
    const bee = makeBee('bee-1', 'hive-1', { position: { x: 50, z: 50 } });
    const alive = makeFlower('f-alive', { position: { x: 52, z: 50 } });
    const dead = makeFlower('f-dead', { position: { x: 51, z: 50 } });
    const world = makeWorldState({ flowers: [alive], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng(),
      queryFlowersInRadius: () => [dead, alive],
    });

    const eligible = detectEligibleFlowers(bee, ctx, specColorSimilarity);
    expect(eligible.map((f) => f.id)).toEqual(['f-alive']);
  });

  it('ECO-08: depleted flowers remain eligible for detection and selection', () => {
    const bee = makeBee('bee-1', 'hive-1', { position: { x: 50, z: 50 } });
    const depleted = makeFlower('f-depleted', {
      position: { x: 51, z: 50 },
      remainingNectarVisits: 0,
    });
    const world = makeWorldState({ flowers: [depleted], bees: [bee] });
    const { ctx } = makeMockStepContext({ world, rng: createControlledRng() });

    const eligible = detectEligibleFlowers(bee, ctx, specColorSimilarity);
    expect(eligible.map((f) => f.id)).toEqual(['f-depleted']);
  });

  it('ECO-09: explores within field boundaries when no eligible flowers exist and detects newly in-range flowers', () => {
    const bee = makeBee('bee-1', 'hive-1', {
      position: { x: 10, z: 10 },
      state: 'searching',
    });
    const world = makeWorldState({ flowers: [], bees: [bee] });
    const rng = createControlledRng({ floatValues: [80, 90] });
    const { ctx } = makeMockStepContext({ world, rng });

    updateBeeBehaviorAndMovement(bee, ctx, specColorSimilarity);

    expect(bee.state).toBe('searching');
    expect(bee.exploreTarget).toEqual({ x: 80, z: 90 });
    expect(bee.position.x).toBeGreaterThan(10);
    expect(bee.position.z).toBeGreaterThan(10);
    expect(bee.position.x).toBeGreaterThanOrEqual(0);
    expect(bee.position.x).toBeLessThanOrEqual(100);
    expect(bee.position.z).toBeGreaterThanOrEqual(0);
    expect(bee.position.z).toBeLessThanOrEqual(100);

    // A flower becomes available near the exploring bee on the next step
    const newlyFound = makeFlower('f-new', {
      position: { x: bee.position.x + 2, z: bee.position.z },
    });
    world.flowers.set(newlyFound.id, newlyFound);

    updateBeeBehaviorAndMovement(bee, ctx, specColorSimilarity);
    expect(bee.state).toBe('travelling_to_flower');
    expect(bee.targetFlowerId).toBe('f-new');
    expect(bee.exploreTarget).toBeNull();
  });

  it('ECO-10 & ECO-11: computes attraction scores and normalized probabilities matching TEST_PLAN.md §8.1', () => {
    const bee = makeBee('bee-1', 'hive-1', {
      genome: makeBeeGenome({
        preferredColor: { r: 255, g: 255, b: 255 },
        colorSelectivity: 0,
      }),
    });
    const flowerA = makeFlower('f-A', {
      genome: makeFlowerGenome({
        color: { r: 255, g: 255, b: 255 },
        petalSize: 5,
        corollaDepth: 5,
        corollaWidth: 6,
        nectarProduction: 2,
      }),
    });
    const flowerB = makeFlower('f-B', {
      genome: makeFlowerGenome({
        color: { r: 0, g: 0, b: 0 },
        petalSize: 5,
        corollaDepth: 5,
        corollaWidth: 6,
        nectarProduction: 2,
      }),
    });

    const mockSimilarity = (color: { r: number; g: number; b: number }) =>
      color.r === 255 ? 1.0 : 0.5;

    expect(calculateFlowerAttractionScore(bee, flowerA, mockSimilarity)).toBeCloseTo(
      0.8,
      10,
    );
    expect(calculateFlowerAttractionScore(bee, flowerB, mockSimilarity)).toBeCloseTo(
      0.5,
      10,
    );

    const probs = calculateFlowerSelectionProbabilities(
      bee,
      [flowerA, flowerB],
      mockSimilarity,
    );
    expect(probs[0]?.attractionScore).toBeCloseTo(0.8, 10);
    expect(probs[1]?.attractionScore).toBeCloseTo(0.5, 10);
    expect(probs[0]?.probability).toBeCloseTo(0.8 / 1.3, 6);
    expect(probs[1]?.probability).toBeCloseTo(0.5 / 1.3, 6);
    expect((probs[0]?.probability ?? 0) + (probs[1]?.probability ?? 0)).toBeCloseTo(
      1,
      10,
    );
  });

  it('ECO-12: weighted selection picks the expected candidate under controlled randomness', () => {
    const bee = makeBee('bee-1');
    const flowerA = makeFlower('f-A', {
      genome: makeFlowerGenome({
        color: { r: 255, g: 255, b: 255 },
        petalSize: 5,
        corollaDepth: 5,
        corollaWidth: 6,
        nectarProduction: 2,
      }),
    });
    const flowerB = makeFlower('f-B', {
      genome: makeFlowerGenome({
        color: { r: 0, g: 0, b: 0 },
        petalSize: 5,
        corollaDepth: 5,
        corollaWidth: 6,
        nectarProduction: 2,
      }),
    });
    const mockSimilarity = (color: { r: number; g: number; b: number }) =>
      color.r === 255 ? 1.0 : 0.5;

    // P(A) = 0.8 / 1.3 ≈ 0.615385 -> draw 0.6 selects A, draw 0.62 selects B
    const pickA = selectTargetFlower(
      bee,
      [flowerA, flowerB],
      mockSimilarity,
      createControlledRng({ nextValues: [0.6] }),
    );
    const pickB = selectTargetFlower(
      bee,
      [flowerA, flowerB],
      mockSimilarity,
      createControlledRng({ nextValues: [0.62] }),
    );

    expect(pickA?.id).toBe('f-A');
    expect(pickB?.id).toBe('f-B');
  });

  it('ECO-13: single eligible flower is selected directly without competition', () => {
    const bee = makeBee('bee-1');
    const onlyFlower = makeFlower('f-only');
    const rng = createControlledRng();

    const selected = selectTargetFlower(
      bee,
      [onlyFlower],
      specColorSimilarity,
      rng,
    );
    expect(selected?.id).toBe('f-only');
    expect(rng.weightedPickCalls).toHaveLength(0);
  });
});

describe('Bee behaviour FSM and state transitions (ECO-14 through ECO-23)', () => {
  it('ECO-14 through ECO-18: travels to flower, enters handling, resolves visit once after 1s, and resumes searching below threshold', () => {
    const hive = makeHive('hive-1', { position: { x: 10, z: 10 } });
    const flower = makeFlower('f-1', {
      position: { x: 50.3, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
        reproductiveInvestment: 0.5,
      }),
    });
    // flightSpeed = 5 with 3.0x multiplier -> 300/120 = 2.5 u/s -> 0.125 u/step -> 3 steps to cover 0.3u
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
    });
    const world = makeWorldState({ hives: [hive], flowers: [flower], bees: [bee] });
    const rng = createControlledRng({ defaultBool: true });
    const { ctx } = makeMockStepContext({ world, rng });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // Step 1: selects flower and travels towards it (ECO-14)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.state).toBe('travelling_to_flower');
    expect(bee.targetFlowerId).toBe('f-1');
    expect(distance2D(bee.position, flower.position)).toBeLessThan(0.3);

    // Step 2: still travelling
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.state).toBe('travelling_to_flower');

    // Step 3: arrives and enters handling_flower (ECO-15)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.position).toEqual(flower.position);
    expect(bee.state).toBe('handling_flower');
    expect(bee.handlingRemaining).toBeCloseTo(1.0, 10);
    expect(bee.carriedNectar).toBe(0);

    // 19 handling steps (0.95s): visit must NOT have resolved yet (ECO-16)
    for (let i = 0; i < 19; i += 1) {
      delegate.updateBeesAndInteractions(ctx);
      expect(bee.state).toBe('handling_flower');
      expect(bee.carriedNectar).toBe(0);
    }

    // 20th handling step (1.00s): visit resolves ONCE and resumes searching (ECO-16, ECO-17, ECO-18)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.carriedNectar).toBe(2);
    expect(flower.remainingNectarVisits).toBe(3);
    expect(bee.lastVisitedFlowerId).toBe('f-1');
    expect(bee.targetFlowerId).toBeNull();
    expect(bee.handlingRemaining).toBe(0);
    expect(bee.state).toBe('searching');

    // Next step: cannot re-extract from the same flower (ECO-17, ECO-06)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.carriedNectar).toBe(2);
    expect(flower.remainingNectarVisits).toBe(3);
  });

  it('ECO-19, ECO-20, ECO-21, ECO-22, ECO-23: returns directly to hive on >= 5 nectar, retains excess, never diverts, deposits all, resumes searching', () => {
    const hive = makeHive('hive-1', { position: { x: 50, z: 50 } });
    const visitedFlower = makeFlower('f-1', {
      position: { x: 50.3, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3, // 4 + 3 = 7 nectar (exceeds threshold of 5)
      }),
    });
    const temptingFlower = makeFlower('f-tempt', {
      position: { x: 50.15, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
      }),
    });
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50.3, z: 50 },
      state: 'handling_flower',
      targetFlowerId: visitedFlower.id,
      handlingRemaining: 0.05,
      carriedNectar: 4,
      dailyNectarCollected: 4,
      lifetimeNectarCollected: 4,
    });

    const world = makeWorldState({
      hives: [hive],
      flowers: [visitedFlower, temptingFlower],
      bees: [bee],
    });
    const rng = createControlledRng({ defaultBool: true });
    const { ctx } = makeMockStepContext({ world, rng });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // Resolve visit -> 4 + 3 = 7 nectar -> switches to returning_to_hive (ECO-19, ECO-20)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.carriedNectar).toBe(7);
    expect(bee.state).toBe('returning_to_hive');

    // Step 1 of return: flies right past temptingFlower without diverting (ECO-21)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.state).toBe('returning_to_hive');
    expect(bee.targetFlowerId).toBeNull();
    expect(bee.carriedNectar).toBe(7);

    // Step 2 of return: still returning, no diversion
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.state).toBe('returning_to_hive');

    // Step 3 of return: arrives at hive -> deposits all 7 nectar, attempts 1 reproduction (5 cost, 2 left), resumes searching (ECO-22, ECO-23)
    delegate.updateBeesAndInteractions(ctx);
    expect(bee.position).toEqual(hive.position);
    expect(bee.carriedNectar).toBe(0);
    expect(hive.totalDepositedNectar).toBe(7);
    expect(bee.depositedNectarCredit).toBe(2);
    expect(bee.state).toBe('searching');
  });

  it('recovers cleanly to searching if target flower dies during travelling_to_flower or handling_flower', () => {
    const beeTravelling = makeBee('bee-travel', 'hive-1', {
      state: 'travelling_to_flower',
      targetFlowerId: 'dead-flower-1',
    });
    const beeHandling = makeBee('bee-handle', 'hive-1', {
      state: 'handling_flower',
      targetFlowerId: 'dead-flower-2',
      handlingRemaining: 0.5,
    });
    const world = makeWorldState({
      flowers: [],
      bees: [beeTravelling, beeHandling],
    });
    const { ctx } = makeMockStepContext({ world, rng: createControlledRng() });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(ctx);

    expect(beeTravelling.state).toBe('searching');
    expect(beeTravelling.targetFlowerId).toBeNull();
    expect(beeTravelling.handlingRemaining).toBe(0);

    expect(beeHandling.state).toBe('searching');
    expect(beeHandling.targetFlowerId).toBeNull();
    expect(beeHandling.handlingRemaining).toBe(0);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);
    expect(world.dailyEvents.failedNectarExtractions).toBe(0);
  });

  it('handles zero-duration flower handling configuration without hanging', () => {
    const config = createSimulationConfig({
      behavior: { flowerHandlingDuration: 0 },
    });
    const flower = makeFlower('f-1', { position: { x: 50, z: 50 } });
    const bee = makeBee('bee-1', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'searching',
    });
    const world = makeWorldState({ config, flowers: [flower], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(ctx);
    expect(bee.carriedNectar).toBe(flower.genome.nectarProduction);
    expect(bee.lastVisitedFlowerId).toBe('f-1');
    expect(bee.state).toBe('searching');
  });
});
