import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../../src/shared/config.ts';
import { distance2D, getFlowerRadius } from '../../../src/shared/math.ts';
import type { FlowerGenome, Vec2 } from '../../../src/shared/types.ts';
import {
  attemptFlowerReproduction,
  attemptNectarExtraction,
  attemptPollenPickup,
  calculateDepthCompatibility,
  calculateFlowerReproductionProbability,
  calculateNectarExtractionProbability,
  calculatePollenPickupProbability,
  calculateWidthCompatibility,
  createEcologyStepDelegate,
  processDailyBoundary,
  resolveFlowerVisit,
  resolveHiveDeposit,
} from '../../../src/simulation/ecology/index.ts';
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
} from './testHelpers.ts';

describe('Physical compatibility and nectar extraction (ECO-24 through ECO-32)', () => {
  it('matches all 6 independent numerical nectar extraction cases in TEST_PLAN.md §8.3', () => {
    const cases: Array<[number, number, number, number, number]> = [
      [5, 5, 5, 5, 1.0],
      [10, 5, 5, 5, 1.0],
      [5, 5, 10, 5, 0.5],
      [6, 4, 8, 7, 0.5],
      [5, 1, 5, 10, 0.0],
      [1, 5, 10, 5, 0.1],
    ];

    for (const [proboscis, bodyWidth, corollaDepth, corollaWidth, expected] of cases) {
      const actual = calculateNectarExtractionProbability(
        { proboscisLength: proboscis, bodyWidth },
        { corollaDepth, corollaWidth },
      );
      expect(actual).toBeCloseTo(expected, 10);
    }

    expect(calculateDepthCompatibility(6, 8)).toBeCloseTo(0.75, 10);
    expect(calculateWidthCompatibility(4, 7)).toBeCloseTo(2 / 3, 10);
  });

  it('ECO-24, ECO-27, ECO-31: successful extraction awards full nectar, decrements visits, and updates all accounting counters', () => {
    const flower = makeFlower('f-1', {
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3,
      }),
      remainingNectarVisits: 4,
    });
    const bee = makeBee('bee-1', 'hive-1', {
      carriedNectar: 1,
      dailyNectarCollected: 1,
      lifetimeNectarCollected: 4,
    });
    const world = makeWorldState({ flowers: [flower], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });

    const result = attemptNectarExtraction(bee, flower, ctx);

    expect(result.succeeded).toBe(true);
    expect(result.nectarExtracted).toBe(3);
    expect(flower.remainingNectarVisits).toBe(3);
    expect(bee.carriedNectar).toBe(4);
    expect(bee.dailyNectarCollected).toBe(4);
    expect(bee.lifetimeNectarCollected).toBe(7);
    expect(world.dailyEvents.totalNectarCollected).toBe(3);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(1);
    expect(world.dailyEvents.failedNectarExtractions).toBe(0);
  });

  it('ECO-25 & ECO-26: failed extraction awards no nectar and preserves remainingNectarVisits', () => {
    const flower = makeFlower('f-1', {
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 8,
        corollaWidth: 4,
        nectarProduction: 1,
      }),
      remainingNectarVisits: 4,
    });
    const bee = makeBee('bee-1', 'hive-1', {
      genome: makeBeeGenome({
        proboscisLength: 4,
        bodyWidth: 6,
        flightSpeed: 5,
        detectionRadius: 5,
      }),
    });
    const world = makeWorldState({ flowers: [flower], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ boolValues: [false] }),
    });

    const result = attemptNectarExtraction(bee, flower, ctx);

    expect(result.succeeded).toBe(false);
    expect(result.depleted).toBe(false);
    expect(result.nectarExtracted).toBe(0);
    expect(flower.remainingNectarVisits).toBe(4);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.dailyNectarCollected).toBe(0);
    expect(bee.lifetimeNectarCollected).toBe(0);
    expect(world.dailyEvents.totalNectarCollected).toBe(0);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);
    expect(world.dailyEvents.failedNectarExtractions).toBe(1);
  });

  it('ECO-28, ECO-29, ECO-30: depletes after 4 successful visits, yields 0 afterwards, and replenishes at daily boundary', () => {
    const flower = makeFlower('f-1', {
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
      }),
      remainingNectarVisits: 4,
    });
    const bee = makeBee('bee-1', 'hive-1', {
      dailyNectarCollected: 0,
    });
    const world = makeWorldState({ flowers: [flower], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });

    for (let i = 0; i < 4; i += 1) {
      const r = attemptNectarExtraction(bee, flower, ctx);
      expect(r.succeeded).toBe(true);
    }
    expect(flower.remainingNectarVisits).toBe(0);
    expect(bee.carriedNectar).toBe(8);

    // 5th visit on depleted flower (ECO-29)
    const fifth = attemptNectarExtraction(bee, flower, ctx);
    expect(fifth.succeeded).toBe(false);
    expect(fifth.depleted).toBe(true);
    expect(fifth.nectarExtracted).toBe(0);
    expect(flower.remainingNectarVisits).toBe(0);
    expect(bee.carriedNectar).toBe(8);
    expect(world.dailyEvents.failedNectarExtractions).toBe(1);

    // Daily boundary replenishes visits back to 4 (ECO-30)
    processDailyBoundary(ctx, () => {});
    expect(flower.remainingNectarVisits).toBe(4);
  });

  it('ECO-32: simultaneous visitors finishing on the same step cannot exceed remaining daily nectar visits', () => {
    const flower = makeFlower('f-1', {
      position: { x: 50, z: 50 },
      remainingNectarVisits: 1,
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
      }),
    });
    const bee1 = makeBee('bee-1', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: 'f-1',
      handlingRemaining: 0.05,
    });
    const bee2 = makeBee('bee-2', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: 'f-1',
      handlingRemaining: 0.05,
    });
    const bee3 = makeBee('bee-3', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: 'f-1',
      handlingRemaining: 0.05,
    });

    const world = makeWorldState({
      flowers: [flower],
      bees: [bee1, bee2, bee3],
    });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(ctx);

    expect(flower.remainingNectarVisits).toBe(0);
    expect(bee1.carriedNectar).toBe(2);
    expect(bee2.carriedNectar).toBe(0);
    expect(bee3.carriedNectar).toBe(0);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(1);
    expect(world.dailyEvents.failedNectarExtractions).toBe(2);
  });
});

describe('Pollen pickup and memory (ECO-33 through ECO-40)', () => {
  it('matches the independent pollen pickup example in TEST_PLAN.md §8.4', () => {
    const prob = calculatePollenPickupProbability(
      { bodyWidth: 4 },
      { corollaWidth: 7, reproductiveInvestment: 0.4 }, // pollenProduction = 0.6
    );
    expect(prob).toBeCloseTo(0.4, 10);
  });

  it('ECO-39 & ECO-40: zero pollen allocation yields 0 probability; perfect width yields pollenProduction', () => {
    const zeroPollenProb = calculatePollenPickupProbability(
      { bodyWidth: 5 },
      { corollaWidth: 5, reproductiveInvestment: 1.0 },
    );
    expect(zeroPollenProb).toBe(0);

    const perfectWidthProb = calculatePollenPickupProbability(
      { bodyWidth: 5 },
      { corollaWidth: 5, reproductiveInvestment: 0.35 },
    );
    expect(perfectWidthProb).toBeCloseTo(0.65, 10);

    const flower = makeFlower('f-zero', {
      genome: makeFlowerGenome({ reproductiveInvestment: 1.0 }),
    });
    const bee = makeBee('bee-1');
    const world = makeWorldState({ flowers: [flower], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    expect(attemptPollenPickup(bee, flower, ctx).succeeded).toBe(false);
  });

  it('ECO-33, ECO-34, ECO-35: records successful/failed pickup and replaces existing pollen memory after reproduction', () => {
    const donorGenome = makeFlowerGenome({
      color: { r: 255, g: 0, b: 0 },
      reproductiveInvestment: 0.2,
    });
    const receiver = makeFlower('f-2', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({
        color: { r: 255, g: 0, b: 0 },
        reproductiveInvestment: 0.5,
      }),
    });
    const bee = makeBee('bee-1', 'hive-1', {
      pollenMemory: {
        flowerId: 'f-1',
        flowerGenome: donorGenome,
        hasPollen: true,
      },
    });
    const world = makeWorldState({ flowers: [receiver], bees: [bee] });
    // Visit step rolls:
    // 1. nectar (prob 1.0 -> auto true without consuming boolQueue)
    // 2. reproduction (prob 0.8 * 0.5 * 1.0 = 0.4 -> boolQueue[0] = true)
    // 3. pollen pickup (prob 0.5 * 1.0 = 0.5 -> boolQueue[1] = false)
    const rng = createControlledRng({ boolValues: [true, false] });
    const { ctx } = makeMockStepContext({ world, rng });
    const genetics = makeMockGenetics();

    const visit = resolveFlowerVisit(bee, receiver, ctx, genetics);

    // Reproduction succeeded using OLD pollen memory before replacement (ECO-35)
    expect(visit.reproduction.succeeded).toBe(true);
    // Pollen memory is now replaced by f-2 with hasPollen: false (ECO-34, ECO-35)
    expect(bee.pollenMemory).toEqual({
      flowerId: 'f-2',
      flowerGenome: receiver.genome,
      hasPollen: false,
    });

    // Visiting a 3rd flower with successful pickup records hasPollen: true (ECO-33)
    const f3 = makeFlower('f-3', {
      position: { x: 60, z: 60 },
      genome: makeFlowerGenome({
        color: { r: 10, g: 20, b: 30 },
        reproductiveInvestment: 0.4,
      }),
    });
    world.flowers.set(f3.id, f3);
    const rng2 = createControlledRng({ boolValues: [true] });
    const { ctx: ctx2 } = makeMockStepContext({ world, rng: rng2 });
    const visit2 = resolveFlowerVisit(bee, f3, ctx2, genetics);

    expect(visit2.reproduction.attempted).toBe(false); // previous had hasPollen: false
    expect(visit2.pollenPickup.succeeded).toBe(true);
    expect(bee.pollenMemory).toEqual({
      flowerId: 'f-3',
      flowerGenome: f3.genome,
      hasPollen: true,
    });
  });

  it('ECO-36, ECO-37, ECO-38: retains pollen across hive return and donor death, clears at new day', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 20 } });
    const donor = makeFlower('f-donor', {
      position: { x: 40, z: 40 },
      genome: makeFlowerGenome({ color: { r: 100, g: 150, b: 200 } }),
    });
    const receiver = makeFlower('f-receiver', {
      position: { x: 60, z: 60 },
      genome: makeFlowerGenome({
        color: { r: 100, g: 150, b: 200 },
        reproductiveInvestment: 0.5,
      }),
    });
    const bee = makeBee('bee-1', hive.id, {
      carriedNectar: 5,
      dailyNectarCollected: 5,
      pollenMemory: {
        flowerId: donor.id,
        flowerGenome: donor.genome,
        hasPollen: true,
      },
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [donor, receiver],
      bees: [bee],
    });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    // Deposit at hive -> pollenMemory persists (ECO-36)
    resolveHiveDeposit(bee, hive, ctx, genetics);
    expect(bee.pollenMemory?.flowerId).toBe('f-donor');
    expect(bee.pollenMemory?.hasPollen).toBe(true);

    // Donor flower dies -> stored genome still allows valid pollination of receiver (ECO-38)
    ctx.removeFlowerNow(donor.id);
    expect(world.flowers.has(donor.id)).toBe(false);

    const repro = attemptFlowerReproduction(bee, receiver, ctx, genetics);
    expect(repro.succeeded).toBe(true);

    // New day clears pollenMemory (ECO-37)
    processDailyBoundary(ctx, () => {});
    expect(bee.pollenMemory).toBeNull();
  });
});

describe('Pollination, flower reproduction, and visit order (ECO-41 through ECO-53)', () => {
  it('matches the independent flower reproduction example in TEST_PLAN.md §8.5', () => {
    const donor = makeFlowerGenome();
    const receiver = makeFlowerGenome({
      corollaWidth: 5,
      petalSize: 6,
      corollaDepth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.5,
    });
    // Using a width compatibility of 0.75: |bodyWidth - corollaWidth| / 9 = 0.25 -> diff = 2.25
    // (formula-level test using isolated trait value per TEST_PLAN.md §8.3)
    const prob = calculateFlowerReproductionProbability(
      donor,
      receiver,
      { bodyWidth: 7.25 },
      () => 0.8,
    );
    expect(prob).toBeCloseTo(0.3, 10);
  });

  it('ECO-41, ECO-42, ECO-43: blocks missing pollen & self-pollination, allows distinct identical flowers', () => {
    const genome = makeFlowerGenome({ reproductiveInvestment: 0.6 });
    const f1 = makeFlower('f-1', { position: { x: 50, z: 50 }, genome });
    const f2 = makeFlower('f-2', { position: { x: 60, z: 60 }, genome });
    const bee = makeBee('bee-1');
    const world = makeWorldState({ flowers: [f1, f2], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    // ECO-41: null memory or hasPollen: false
    expect(attemptFlowerReproduction(bee, f1, ctx, genetics).reason).toBe('no_pollen');
    bee.pollenMemory = { flowerId: 'f-1', flowerGenome: genome, hasPollen: false };
    expect(attemptFlowerReproduction(bee, f2, ctx, genetics).reason).toBe('no_pollen');

    // ECO-42: same flower ID -> self-pollination prohibited
    bee.pollenMemory = { flowerId: 'f-1', flowerGenome: genome, hasPollen: true };
    expect(attemptFlowerReproduction(bee, f1, ctx, genetics).reason).toBe(
      'self_pollination',
    );

    // ECO-43: distinct genetically identical flower -> allowed
    const result = attemptFlowerReproduction(bee, f2, ctx, genetics);
    expect(result.succeeded).toBe(true);
    expect(f2.offspringCount).toBe(1);
  });

  it('ECO-44, ECO-45, ECO-46: pollination works on failed nectar & depleted flowers, blocked at reproductiveInvestment=0', () => {
    const donorGenome = makeFlowerGenome();
    const depletedReceiver = makeFlower('f-dep', {
      position: { x: 50, z: 50 },
      remainingNectarVisits: 0,
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 8,
        corollaWidth: 4,
        nectarProduction: 1,
        reproductiveInvestment: 0.8,
      }),
    });
    const bee = makeBee('bee-1', 'hive-1', {
      genome: makeBeeGenome({
        proboscisLength: 4,
        bodyWidth: 4,
        flightSpeed: 6,
        detectionRadius: 6,
      }),
      pollenMemory: {
        flowerId: 'f-donor',
        flowerGenome: donorGenome,
        hasPollen: true,
      },
    });
    const world = makeWorldState({ flowers: [depletedReceiver], bees: [bee] });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    // ECO-45: depleted receiving flower still pollinates
    const depletedVisit = resolveFlowerVisit(bee, depletedReceiver, ctx, genetics);
    expect(depletedVisit.nectar.succeeded).toBe(false);
    expect(depletedVisit.reproduction.succeeded).toBe(true);

    // ECO-44: non-depleted flower with failed nectar roll still pollinates
    const nonDepleted = makeFlower('f-nd', {
      position: { x: 70, z: 70 },
      remainingNectarVisits: 4,
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 8,
        corollaWidth: 4,
        nectarProduction: 1,
        reproductiveInvestment: 0.8,
      }),
    });
    world.flowers.set(nonDepleted.id, nonDepleted);
    bee.pollenMemory = {
      flowerId: 'f-donor',
      flowerGenome: donorGenome,
      hasPollen: true,
    };
    const { ctx: ctx2 } = makeMockStepContext({
      world,
      // 1st bool: nectar fails; 2nd bool: reproduction succeeds; 3rd bool: pollen pickup succeeds
      rng: createControlledRng({ boolValues: [false, true, true] }),
    });
    const failedNectarVisit = resolveFlowerVisit(bee, nonDepleted, ctx2, genetics);
    expect(failedNectarVisit.nectar.succeeded).toBe(false);
    expect(failedNectarVisit.reproduction.succeeded).toBe(true);

    // ECO-46: reproductiveInvestment = 0 cannot produce offspring
    const zeroInvest = makeFlower('f-zero-inv', {
      position: { x: 30, z: 70 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0 }),
    });
    world.flowers.set(zeroInvest.id, zeroInvest);
    bee.pollenMemory = {
      flowerId: 'f-donor',
      flowerGenome: donorGenome,
      hasPollen: true,
    };
    const { ctx: ctx3 } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const zeroResult = attemptFlowerReproduction(bee, zeroInvest, ctx3, genetics);
    expect(zeroResult.succeeded).toBe(false);
    expect(zeroResult.probability).toBe(0);
  });

  it('ECO-47, ECO-48, ECO-49, ECO-52: generates offspring genome before placement, places within dispersal radius, updates counters', () => {
    const callOrder: string[] = [];
    const donorGenome = makeFlowerGenome({ color: { r: 20, g: 40, b: 60 } });
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0.7 }),
    });
    const offspringGenome: FlowerGenome = makeFlowerGenome({
      petalSize: 8,
      corollaDepth: 4,
      corollaWidth: 4,
      nectarProduction: 2,
      reproductiveInvestment: 0.6,
    });
    const bee = makeBee('bee-1', 'hive-1', {
      pollenMemory: {
        flowerId: 'f-donor',
        flowerGenome: donorGenome,
        hasPollen: true,
      },
    });
    const world = makeWorldState({ flowers: [receiver], bees: [bee] });
    let capturedPetalSize: number | undefined;
    const { ctx, pendingFlowerBirths } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
      findFlowerOffspringPosition: (parentPos, petalSize): Vec2 => {
        callOrder.push('findPosition');
        capturedPetalSize = petalSize;
        return { x: parentPos.x + 3.5, z: parentPos.z };
      },
    });
    const genetics = makeMockGenetics({
      createFlowerOffspringGenome: () => {
        callOrder.push('createGenome');
        return offspringGenome;
      },
    });

    const result = attemptFlowerReproduction(bee, receiver, ctx, genetics);

    expect(result.succeeded).toBe(true);
    expect(callOrder).toEqual(['createGenome', 'findPosition']);
    expect(capturedPetalSize).toBe(8);
    expect(result.offspringPosition).toBeDefined();
    expect(
      distance2D(receiver.position, result.offspringPosition as Vec2),
    ).toBeLessThanOrEqual(world.config.placement.maxSeedDispersalRadius);
    expect(pendingFlowerBirths).toHaveLength(1);
    expect(receiver.offspringCount).toBe(1);
    expect(world.dailyEvents.successfulPollinations).toBe(1);
    expect(world.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
  });

  it('ECO-50 & ECO-51: cancels birth without queueing when no space is available', () => {
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0.7 }),
    });
    const bee = makeBee('bee-1', 'hive-1', {
      pollenMemory: {
        flowerId: 'f-donor',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });
    const world = makeWorldState({ flowers: [receiver], bees: [bee] });
    const { ctx, pendingFlowerBirths, applyPendingBirths } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
      allowSpace: false,
    });
    const genetics = makeMockGenetics();

    const result = attemptFlowerReproduction(bee, receiver, ctx, genetics);

    expect(result.succeeded).toBe(false);
    expect(result.spaceFailed).toBe(true);
    expect(result.reason).toBe('no_space');
    expect(pendingFlowerBirths).toHaveLength(0);
    expect(receiver.offspringCount).toBe(0);
    expect(world.dailyEvents.successfulPollinations).toBe(0);
    expect(world.dailyEvents.flowerReproductionSpaceFailures).toBe(1);

    // Applying pending births later spawns nothing
    applyPendingBirths();
    expect(world.flowers.size).toBe(1);
  });

  it('ECO-53: multiple simultaneous flower births respect non-overlapping placement constraints', () => {
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0.8 }),
    });
    const bee1 = makeBee('bee-1', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: receiver.id,
      handlingRemaining: 0.05,
      pollenMemory: {
        flowerId: 'f-donor-1',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });
    const bee2 = makeBee('bee-2', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: receiver.id,
      handlingRemaining: 0.05,
      pollenMemory: {
        flowerId: 'f-donor-2',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });

    const world = makeWorldState({ flowers: [receiver], bees: [bee1, bee2] });
    const { ctx, pendingFlowerBirths, applyPendingBirths } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(ctx);
    expect(pendingFlowerBirths).toHaveLength(2);

    const [birth1, birth2] = pendingFlowerBirths;
    const minDist =
      getFlowerRadius(birth1!.genome.petalSize) +
      getFlowerRadius(birth2!.genome.petalSize) +
      world.config.placement.flowerSpacingMargin;
    expect(distance2D(birth1!.position, birth2!.position)).toBeGreaterThanOrEqual(
      minDist - 1e-9,
    );

    applyPendingBirths();
    expect(world.flowers.size).toBe(3);
  });

  it('enforces the exact 5-step flower visit resolution order (DESIGN.md §8.5)', () => {
    const trace: string[] = [];
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 1,
        corollaDepth: 8, // depth compat = 4/8 = 0.50
        corollaWidth: 5,
        nectarProduction: 3, // 1 + 8 + 5 + 2*3 = 20
        reproductiveInvestment: 0.5, // pollen = 0.5, repro prob < 1
      }),
    });
    const bee = makeBee('bee-1', 'hive-1', {
      carriedNectar: 2, // 2 + 3 = 5 -> triggers returning_to_hive in step 5
      genome: makeBeeGenome({
        proboscisLength: 4,
        bodyWidth: 5,
        flightSpeed: 5,
        detectionRadius: 6,
      }),
      pollenMemory: {
        flowerId: 'f-donor',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });
    const world = makeWorldState({ flowers: [receiver], bees: [bee] });
    const baseRng = createControlledRng({ boolValues: [true, true, true] });
    const tracingRng = {
      ...baseRng,
      nextBool(probability?: number): boolean {
        trace.push(`roll:${(probability ?? 0.5).toFixed(2)}`);
        return baseRng.nextBool(probability);
      },
    };
    const { ctx } = makeMockStepContext({ world, rng: tracingRng });
    const genetics = makeMockGenetics({
      calculateFlowerGeneticCompatibility: () => {
        // Step 2 must happen AFTER step 1 (nectar already extracted) and BEFORE step 4 (old memory intact)
        expect(bee.carriedNectar).toBe(5);
        expect(bee.pollenMemory?.flowerId).toBe('f-donor');
        trace.push('reproduction-compat');
        return 0.8;
      },
      createFlowerOffspringGenome: (_a, b) => {
        trace.push('offspring-genome');
        return { ...b, color: { ...b.color } };
      },
    });

    const result = resolveFlowerVisit(bee, receiver, ctx, genetics);

    // Roll 1: nectar (0.50), then step 2 compat + roll (0.40) + offspring genome, then step 3 pollen pickup roll (0.50)
    expect(trace).toEqual([
      'roll:0.50',
      'reproduction-compat',
      'roll:0.40',
      'offspring-genome',
      'roll:0.50',
    ]);
    // Step 4: memory replaced, lastVisitedFlowerId updated, and visitedFlowerIdsToday recorded
    expect(result.duplicateSkipped).toBe(false);
    expect(bee.pollenMemory?.flowerId).toBe('f-recv');
    expect(bee.pollenMemory?.hasPollen).toBe(true);
    expect(bee.lastVisitedFlowerId).toBe('f-recv');
    expect(bee.visitedFlowerIdsToday.has('f-recv')).toBe(true);
    // Step 5: return threshold evaluated -> returning_to_hive
    expect(result.returnedToHive).toBe(true);
    expect(bee.state).toBe('returning_to_hive');
  });

  it('handles global flower cap rejections distinctly without incrementing flowerReproductionSpaceFailures', () => {
    const config = createSimulationConfig({
      population: { maxFlowers: 2 },
    });
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0.8 }),
    });
    const bee1 = makeBee('bee-1', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: receiver.id,
      handlingRemaining: 0.05,
      pollenMemory: {
        flowerId: 'f-donor-1',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });
    const bee2 = makeBee('bee-2', 'hive-1', {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: receiver.id,
      handlingRemaining: 0.05,
      pollenMemory: {
        flowerId: 'f-donor-2',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });

    const world = makeWorldState({
      config,
      flowers: [receiver], // 1 living flower; maxFlowers = 2 -> room for exactly 1 pending birth
      bees: [bee1, bee2],
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(harness.ctx);

    // First birth queued (reserving global slot 2/2); second rejected by cap without space failure!
    expect(harness.pendingFlowerBirths).toHaveLength(1);
    expect(receiver.offspringCount).toBe(1);
    expect(world.dailyEvents.successfulPollinations).toBe(1);
    expect(world.dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Direct check when at cap even with allowSpace: false -> still 'population_cap', NOT 'no_space'
    const cappedBee = makeBee('bee-3', 'hive-1', {
      pollenMemory: {
        flowerId: 'f-donor-3',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
    });
    const cappedWorld = makeWorldState({
      config: createSimulationConfig({ population: { maxFlowers: 1 } }),
      flowers: [receiver],
      bees: [cappedBee],
    });
    let findSpaceCalled = false;
    const cappedHarness = makeMockStepContext({
      world: cappedWorld,
      rng: createControlledRng({ defaultBool: true }),
      allowSpace: false,
      findFlowerOffspringPosition: () => {
        findSpaceCalled = true;
        return null;
      },
    });
    const capResult = attemptFlowerReproduction(
      cappedBee,
      receiver,
      cappedHarness.ctx,
      makeMockGenetics(),
    );
    expect(capResult.attempted).toBe(true);
    expect(capResult.succeeded).toBe(false);
    expect(capResult.spaceFailed).toBe(false);
    expect(capResult.reason).toBe('population_cap');
    expect(findSpaceCalled).toBe(false);
    expect(cappedWorld.dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Defensive check: if queueFlowerBirth itself returns 'population_cap', space failure stays 0
    const defensiveWorld = makeWorldState({
      flowers: [receiver],
      bees: [cappedBee],
    });
    const defensiveHarness = makeMockStepContext({
      world: defensiveWorld,
      rng: createControlledRng({ defaultBool: true }),
      canAdmitFlowerBirth: () => true,
      queueFlowerBirth: () => 'population_cap',
    });
    const defensiveResult = attemptFlowerReproduction(
      cappedBee,
      receiver,
      defensiveHarness.ctx,
      makeMockGenetics(),
    );
    expect(defensiveResult.succeeded).toBe(false);
    expect(defensiveResult.spaceFailed).toBe(false);
    expect(defensiveResult.reason).toBe('population_cap');
    expect(defensiveWorld.dailyEvents.flowerReproductionSpaceFailures).toBe(0);
  });
});
