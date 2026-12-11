import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../../src/shared/config.ts';
import type { BeeGenome } from '../../../src/shared/types.ts';
import {
  createEcologyStepDelegate,
  processDailyBoundary,
  processExpiredLifespans,
  resolveHiveDeposit,
} from '../../../src/simulation/ecology/index.ts';
import {
  createControlledRng,
  makeBee,
  makeBeeGenome,
  makeFlower,
  makeHive,
  makeMockGenetics,
  makeMockStepContext,
  makeWorldState,
} from './testHelpers.ts';

describe('Bee reproduction (ECO-54 through ECO-69)', () => {
  it('ECO-54, ECO-55, ECO-56, ECO-57: handles 0, 1, and multiple reproduction attempts and retains remainder credit', () => {
    const hive = makeHive('hive-1');
    const genetics = makeMockGenetics();

    // ECO-54: deposit 4 (< 5) with 0 credit -> 0 attempts, 4 credit retained
    const beeBelow = makeBee('bee-4', hive.id, { carriedNectar: 4 });
    const worldBelow = makeWorldState({ hives: [hive], bees: [beeBelow] });
    const hBelow = makeMockStepContext({
      world: worldBelow,
      rng: createControlledRng({ defaultBool: true }),
    });
    const resBelow = resolveHiveDeposit(beeBelow, hive, hBelow.ctx, genetics);
    expect(resBelow.reproductionAttempts).toBe(0);
    expect(resBelow.birthsQueued).toBe(0);
    expect(beeBelow.depositedNectarCredit).toBe(4);
    expect(beeBelow.carriedNectar).toBe(0);

    // ECO-55: deposit 5 with 0 credit -> 1 attempt, 0 remaining credit
    const hive5 = makeHive('hive-5');
    const bee5 = makeBee('bee-5', hive5.id, { carriedNectar: 5 });
    const h5 = makeMockStepContext({
      world: makeWorldState({ hives: [hive5], bees: [bee5] }),
      rng: createControlledRng({ defaultBool: true }),
    });
    const res5 = resolveHiveDeposit(bee5, hive5, h5.ctx, genetics);
    expect(res5.reproductionAttempts).toBe(1);
    expect(res5.birthsQueued).toBe(1);
    expect(bee5.depositedNectarCredit).toBe(0);

    // ECO-56: deposit 7 with 0 credit -> 1 attempt, 2 remaining credit
    const hive7 = makeHive('hive-7');
    const bee7 = makeBee('bee-7', hive7.id, { carriedNectar: 7 });
    const h7 = makeMockStepContext({
      world: makeWorldState({ hives: [hive7], bees: [bee7] }),
      rng: createControlledRng({ defaultBool: true }),
    });
    const res7 = resolveHiveDeposit(bee7, hive7, h7.ctx, genetics);
    expect(res7.reproductionAttempts).toBe(1);
    expect(res7.birthsQueued).toBe(1);
    expect(bee7.depositedNectarCredit).toBe(2);

    // ECO-57: deposit 12 with 0 credit -> 2 attempts, 2 remaining credit
    const hive12 = makeHive('hive-12');
    const bee12 = makeBee('bee-12', hive12.id, { carriedNectar: 12 });
    const h12 = makeMockStepContext({
      world: makeWorldState({ hives: [hive12], bees: [bee12] }),
      rng: createControlledRng({ defaultBool: true }),
    });
    const res12 = resolveHiveDeposit(bee12, hive12, h12.ctx, genetics);
    expect(res12.reproductionAttempts).toBe(2);
    expect(res12.birthsQueued).toBe(2);
    expect(bee12.depositedNectarCredit).toBe(2);
    expect(bee12.offspringCount).toBe(2);
  });

  it('ECO-58 & ECO-59: failed probability consumes credit without limit-failure count; existing credit combines with next deposit', () => {
    const hive = makeHive('hive-1');
    const bee = makeBee('bee-1', hive.id, {
      carriedNectar: 7,
      depositedNectarCredit: 0,
    });
    const world = makeWorldState({ hives: [hive], bees: [bee] });
    const rng = createControlledRng({ boolValues: [false, true] });
    const harness = makeMockStepContext({ world, rng });
    const genetics = makeMockGenetics();

    // First deposit: 7 -> 1 failed attempt (consumes 5), 2 credit retained (ECO-58)
    const first = resolveHiveDeposit(bee, hive, harness.ctx, genetics);
    expect(first.reproductionAttempts).toBe(1);
    expect(first.birthsQueued).toBe(0);
    expect(bee.depositedNectarCredit).toBe(2);
    expect(world.dailyEvents.beeReproductionLimitFailures).toBe(0);

    // Second deposit: 3 + 2 existing credit = 5 -> 1 successful attempt (ECO-59)
    bee.carriedNectar = 3;
    const second = resolveHiveDeposit(bee, hive, harness.ctx, genetics);
    expect(second.reproductionAttempts).toBe(1);
    expect(second.birthsQueued).toBe(1);
    expect(bee.depositedNectarCredit).toBe(0);
  });

  it('ECO-60, ECO-61, ECO-62: offspring inherits depositing parent genome (not founder), joins parent hive, starts at 0 age/nectar/credit', () => {
    const founderGenome = makeBeeGenome({
      preferredColor: { r: 10, g: 10, b: 10 },
      proboscisLength: 2,
      bodyWidth: 2,
      flightSpeed: 8,
      detectionRadius: 8,
    });
    const workerGenome = makeBeeGenome({
      preferredColor: { r: 240, g: 120, b: 30 },
      proboscisLength: 8,
      bodyWidth: 4,
      flightSpeed: 4,
      detectionRadius: 4,
    });
    const hive = makeHive('hive-2', {
      position: { x: 75, z: 25 },
      founderGenome,
    });
    const parent = makeBee('bee-parent', hive.id, {
      genome: workerGenome,
      carriedNectar: 5,
    });
    const world = makeWorldState({ hives: [hive], bees: [parent] });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    let receivedParentGenome: BeeGenome | undefined;
    const genetics = makeMockGenetics({
      createBeeOffspringGenome: (g) => {
        receivedParentGenome = g;
        return { ...g, preferredColor: { ...g.preferredColor } };
      },
    });

    resolveHiveDeposit(parent, hive, harness.ctx, genetics);
    expect(receivedParentGenome).toEqual(workerGenome);
    expect(harness.pendingBeeBirths).toHaveLength(1);
    expect(harness.pendingBeeBirths[0]?.hiveId).toBe('hive-2');

    harness.applyPendingBirths();
    const offspring = Array.from(world.bees.values()).find(
      (b) => b.id !== parent.id,
    );
    expect(offspring).toBeDefined();
    expect(offspring?.hiveId).toBe('hive-2');
    expect(offspring?.age).toBe(0);
    expect(offspring?.carriedNectar).toBe(0);
    expect(offspring?.depositedNectarCredit).toBe(0);
    expect(offspring?.exemptFromDailySurvival).toBe(true);
  });

  it('ECO-63, ECO-64, ECO-65, ECO-66, ECO-67: enforces per-hive living & daily birth limits without queueing, resets daily counter, excludes initial workers', () => {
    const hive = makeHive('hive-1', { dailyBirths: 0 });
    // 50 living bees at hive limit (ECO-63)
    const bees = Array.from({ length: 50 }, (_, i) =>
      makeBee(`bee-${i}`, hive.id, {
        dailyNectarCollected: 5,
        carriedNectar: i === 0 ? 5 : 0,
      }),
    );
    const world = makeWorldState({ hives: [hive], bees });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    const blockedByPop = resolveHiveDeposit(bees[0]!, hive, harness.ctx, genetics);
    expect(blockedByPop.birthsQueued).toBe(0);
    expect(blockedByPop.limitFailures).toBe(1);
    expect(world.dailyEvents.beeReproductionLimitFailures).toBe(1);
    expect(harness.pendingBeeBirths).toHaveLength(0);

    // Daily birth limit reached (ECO-64): 15 initial bees don't count toward dailyBirths (ECO-67),
    // but once dailyBirths === 20 additional births are blocked without queueing (ECO-65)
    const hive2 = makeHive('hive-2', { dailyBirths: 20 });
    const initialBees = Array.from({ length: 15 }, (_, i) =>
      makeBee(`b2-${i}`, hive2.id, {
        dailyNectarCollected: 5,
        carriedNectar: i === 0 ? 5 : 0,
      }),
    );
    const world2 = makeWorldState({ hives: [hive2], bees: initialBees });
    const harness2 = makeMockStepContext({
      world: world2,
      rng: createControlledRng({ defaultBool: true }),
    });
    const blockedByDaily = resolveHiveDeposit(
      initialBees[0]!,
      hive2,
      harness2.ctx,
      genetics,
    );
    expect(blockedByDaily.birthsQueued).toBe(0);
    expect(blockedByDaily.limitFailures).toBe(1);
    expect(world2.dailyEvents.beeReproductionLimitFailures).toBe(1);
    expect(harness2.pendingBeeBirths).toHaveLength(0);

    // New day resets hive.dailyBirths to 0 (ECO-66) and does NOT spawn previously blocked offspring (ECO-65)
    processDailyBoundary(harness2.ctx, () => {});
    expect(hive2.dailyBirths).toBe(0);
    expect(world2.bees.size).toBe(15);

    // Now reproduction is permitted again on the new day
    initialBees[0]!.carriedNectar = 5;
    const nextDay = resolveHiveDeposit(
      initialBees[0]!,
      hive2,
      harness2.ctx,
      genetics,
    );
    expect(nextDay.birthsQueued).toBe(1);
  });

  it('ECO-68: bees maintain independent personal reproduction credit', () => {
    const hive = makeHive('hive-1');
    const beeA = makeBee('bee-A', hive.id, { carriedNectar: 3 });
    const beeB = makeBee('bee-B', hive.id, { carriedNectar: 3 });
    const world = makeWorldState({ hives: [hive], bees: [beeA, beeB] });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    const resA = resolveHiveDeposit(beeA, hive, harness.ctx, genetics);
    const resB = resolveHiveDeposit(beeB, hive, harness.ctx, genetics);

    expect(resA.reproductionAttempts).toBe(0);
    expect(resB.reproductionAttempts).toBe(0);
    expect(beeA.depositedNectarCredit).toBe(3);
    expect(beeB.depositedNectarCredit).toBe(3);
    expect(hive.totalDepositedNectar).toBe(6);
    expect(harness.pendingBeeBirths).toHaveLength(0);
  });

  it('ECO-69: simultaneous deposits in the same step never exceed hive living or daily limits', () => {
    const hive = makeHive('hive-1', {
      position: { x: 20, z: 20 },
      dailyBirths: 19, // only 1 daily birth remaining
    });
    const bee1 = makeBee('bee-1', hive.id, {
      position: { x: 20, z: 20 },
      state: 'depositing',
      carriedNectar: 5,
    });
    const bee2 = makeBee('bee-2', hive.id, {
      position: { x: 20, z: 20 },
      state: 'depositing',
      carriedNectar: 5,
    });
    const world = makeWorldState({ hives: [hive], bees: [bee1, bee2] });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(harness.ctx);

    expect(harness.pendingBeeBirths).toHaveLength(1);
    expect(world.dailyEvents.beeReproductionLimitFailures).toBe(1);

    harness.applyPendingBirths();
    expect(hive.dailyBirths).toBe(20);
    expect(world.dailyEvents.beeBirths).toBe(1);

    // Also test living population limit of 50 with 49 living bees and 2 simultaneous depositing bees
    const hivePop = makeHive('hive-pop', {
      position: { x: 20, z: 20 },
      dailyBirths: 0,
    });
    const bees49 = Array.from({ length: 49 }, (_, i) =>
      makeBee(`bp-${i}`, hivePop.id, {
        position: { x: 20, z: 20 },
        state: i < 2 ? 'depositing' : 'searching',
        carriedNectar: i < 2 ? 5 : 0,
      }),
    );
    const worldPop = makeWorldState({ hives: [hivePop], bees: bees49 });
    const harnessPop = makeMockStepContext({
      world: worldPop,
      rng: createControlledRng({ defaultBool: true }),
    });
    delegate.updateBeesAndInteractions(harnessPop.ctx);

    expect(harnessPop.pendingBeeBirths).toHaveLength(1);
    expect(worldPop.dailyEvents.beeReproductionLimitFailures).toBe(1);
    harnessPop.applyPendingBirths();
    expect(worldPop.bees.size).toBe(50);
  });

  it('enforces global maxBees across hives with pending births while consuming credit and recording limit failures', () => {
    const config = createSimulationConfig({
      population: { maxBees: 3 },
    });
    const hive1 = makeHive('hive-1', { position: { x: 20, z: 20 } });
    const hive2 = makeHive('hive-2', { position: { x: 80, z: 80 } });
    // 2 living bees (1 per hive) with maxBees = 3 -> room for 1 birth globally across BOTH hives
    const bee1 = makeBee('bee-1', hive1.id, {
      position: { x: 20, z: 20 },
      state: 'depositing',
      carriedNectar: 5,
    });
    const bee2 = makeBee('bee-2', hive2.id, {
      position: { x: 80, z: 80 },
      state: 'depositing',
      carriedNectar: 5,
    });

    const world = makeWorldState({
      config,
      hives: [hive1, hive2],
      bees: [bee1, bee2],
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    delegate.updateBeesAndInteractions(harness.ctx);

    // bee1 queues the single global slot; bee2 consumes its 5 credit and records a limit failure
    expect(harness.pendingBeeBirths).toHaveLength(1);
    expect(harness.pendingBeeBirths[0]?.hiveId).toBe(hive1.id);
    expect(bee1.depositedNectarCredit).toBe(0);
    expect(bee2.depositedNectarCredit).toBe(0);
    expect(bee1.offspringCount).toBe(1);
    expect(bee2.offspringCount).toBe(0);
    expect(world.dailyEvents.beeReproductionLimitFailures).toBe(1);

    harness.applyPendingBirths();
    expect(world.bees.size).toBe(3);
  });
});

describe('Lifespans, survival, and daily lifecycle (ECO-70 through ECO-82, §8.8)', () => {
  it('ECO-70, ECO-71, ECO-72, ECO-73, ECO-81: enforces exact 3-day flower and 5-day bee lifespans from actual birth time', () => {
    const youngFlower = makeFlower('f-young', { birthTime: 0, age: 359.95 });
    const expiredFlower = makeFlower('f-old', { birthTime: 0, age: 360.0 });
    const newbornFlower = makeFlower('f-born-mid', { birthTime: 180, age: 359.95 });
    const youngBee = makeBee('b-young', 'hive-1', { birthTime: 0, age: 599.95 });
    const expiredBee = makeBee('b-old', 'hive-1', {
      birthTime: 0,
      age: 600.0,
      carriedNectar: 4,
      depositedNectarCredit: 3,
    });

    const world = makeWorldState({
      flowers: [youngFlower, expiredFlower, newbornFlower],
      bees: [youngBee, expiredBee],
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng(),
    });

    processExpiredLifespans(harness.ctx);

    expect(world.flowers.has('f-young')).toBe(true);
    expect(world.flowers.has('f-old')).toBe(false);
    expect(world.flowers.has('f-born-mid')).toBe(true);
    expect(world.bees.has('b-young')).toBe(true);
    expect(world.bees.has('b-old')).toBe(false);
    expect(harness.removedBees).toEqual([{ id: 'b-old', reason: 'lifespan' }]);
    expect(world.dailyEvents.flowerDeaths).toBe(1);
    expect(world.dailyEvents.beeDeaths).toBe(1);
    expect(world.dailyEvents.beeStarvationDeaths).toBe(0);

    // Newborn flower expires once its own age reaches 360s (ECO-81)
    newbornFlower.age = 360.0 - 1e-12; // floating-point safety epsilon check
    processExpiredLifespans(harness.ctx);
    expect(world.flowers.has('f-born-mid')).toBe(false);
  });

  it('ECO-74, ECO-75, ECO-76, ECO-77, ECO-78, ECO-79, ECO-80: daily survival, undeposited nectar, newborn exemption, credit loss, hive extinction', () => {
    const hive1 = makeHive('hive-1');
    const hive2 = makeHive('hive-2');

    const starvingBee = makeBee('b-starve', hive1.id, {
      dailyNectarCollected: 2,
      carriedNectar: 2,
      depositedNectarCredit: 4,
      exemptFromDailySurvival: false,
    });
    const survivingExactBee = makeBee('b-exact', hive1.id, {
      dailyNectarCollected: 3, // exact threshold (ECO-75)
      carriedNectar: 3, // undeposited still counts (ECO-76)
      depositedNectarCredit: 2,
      exemptFromDailySurvival: false,
    });
    const newbornBee = makeBee('b-newborn', hive1.id, {
      dailyNectarCollected: 0,
      exemptFromDailySurvival: true, // partial birth day exempt (ECO-77)
    });
    const lastBeeInHive2 = makeBee('b-extinct', hive2.id, {
      dailyNectarCollected: 1,
      exemptFromDailySurvival: false,
    });

    const world = makeWorldState({
      hives: [hive1, hive2],
      bees: [starvingBee, survivingExactBee, newbornBee, lastBeeInHive2],
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng(),
    });

    processDailyBoundary(harness.ctx, () => {});

    // ECO-74 & ECO-79: starving bee died and lost carried nectar / credit (hive totalDepositedNectar untouched)
    expect(world.bees.has('b-starve')).toBe(false);
    expect(hive1.totalDepositedNectar).toBe(0);

    // ECO-75 & ECO-76: exact 3 undeposited nectar survived, carried nectar & credit retained
    expect(world.bees.has('b-exact')).toBe(true);
    expect(survivingExactBee.carriedNectar).toBe(3);
    expect(survivingExactBee.depositedNectarCredit).toBe(2);
    expect(survivingExactBee.dailyNectarCollected).toBe(0);

    // ECO-77: newborn survived partial birth day and exemption is now cleared
    expect(world.bees.has('b-newborn')).toBe(true);
    expect(newbornBee.exemptFromDailySurvival).toBe(false);

    // ECO-80: hive-2 is extinct, persists in world.hives, spawns no replacement bees
    expect(world.hives.has('hive-2')).toBe(true);
    expect(harness.ctx.getLivingHivePopulation('hive-2')).toBe(0);
    expect(harness.pendingBeeBirths).toHaveLength(0);

    // ECO-78: on the newborn's first complete day, collecting only 2 nectar causes starvation
    newbornBee.dailyNectarCollected = 2;
    survivingExactBee.dailyNectarCollected = 3;
    processDailyBoundary(harness.ctx, () => {});
    expect(world.bees.has('b-newborn')).toBe(false);
    expect(world.bees.has('b-exact')).toBe(true);
  });

  it('ECO-82 & §8.8: captures daily snapshot after starvation deaths and before counter resets, and prevents dead organisms from acting', () => {
    const hive = makeHive('hive-1', {
      position: { x: 20, z: 20 },
      dailyBirths: 4,
      dailyDeaths: 1,
      totalDepositedNectar: 25,
    });
    const flower = makeFlower('f-1', {
      position: { x: 50, z: 50 },
      remainingNectarVisits: 0,
      age: 100,
    });
    const expiringBee = makeBee('b-expiring', hive.id, {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: flower.id,
      handlingRemaining: 0.05,
      age: 600, // expires at stage 2
      dailyNectarCollected: 0, // must die of lifespan, NOT starvation
    });
    const starvingBee = makeBee('b-starving', hive.id, {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: flower.id,
      handlingRemaining: 0.05,
      age: 120,
      dailyNectarCollected: 1, // dies of starvation at stage 3
    });
    const survivingBee = makeBee('b-surviving', hive.id, {
      position: { x: 50, z: 50 },
      age: 120,
      dailyNectarCollected: 4,
      carriedNectar: 3,
      depositedNectarCredit: 2,
      pollenMemory: {
        flowerId: flower.id,
        flowerGenome: flower.genome,
        hasPollen: true,
      },
    });

    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [expiringBee, starvingBee, survivingBee],
    });
    world.dailyEvents.totalNectarCollected = 15;
    world.dailyEvents.successfulNectarExtractions = 7;
    world.dailyEvents.beeBirths = 4;

    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    let snapshotObservation: {
      livingBees: number;
      beeDeaths: number;
      beeStarvationDeaths: number;
      totalNectarCollected: number;
      hiveDailyBirths: number;
      hiveDailyDeaths: number;
      flowerRemainingVisits: number;
      survivorDailyNectar: number;
    } | null = null;

    // Stage 2: lifespan expiration runs BEFORE daily boundary
    delegate.processExpiredLifespans(harness.ctx);
    expect(world.bees.has('b-expiring')).toBe(false);
    expect(world.dailyEvents.beeDeaths).toBe(1);
    expect(world.dailyEvents.beeStarvationDeaths).toBe(0);

    // Stage 3: daily boundary evaluates remaining bees, removes starving, captures snapshot, then resets
    delegate.processDailyBoundary(harness.ctx, () => {
      snapshotObservation = {
        livingBees: world.bees.size,
        beeDeaths: world.dailyEvents.beeDeaths,
        beeStarvationDeaths: world.dailyEvents.beeStarvationDeaths,
        totalNectarCollected: world.dailyEvents.totalNectarCollected,
        hiveDailyBirths: hive.dailyBirths,
        hiveDailyDeaths: hive.dailyDeaths,
        flowerRemainingVisits: flower.remainingNectarVisits,
        survivorDailyNectar: survivingBee.dailyNectarCollected,
      };
    });

    // Snapshot saw post-death populations and pre-reset counters
    expect(snapshotObservation).toEqual({
      livingBees: 1,
      beeDeaths: 2, // 1 lifespan + 1 starvation
      beeStarvationDeaths: 1,
      totalNectarCollected: 15,
      hiveDailyBirths: 4,
      hiveDailyDeaths: 3, // 1 prior + 1 lifespan + 1 starvation
      flowerRemainingVisits: 0,
      survivorDailyNectar: 4,
    });

    // Post-boundary resets verified
    expect(world.dailyEvents.beeDeaths).toBe(0);
    expect(world.dailyEvents.beeStarvationDeaths).toBe(0);
    expect(world.dailyEvents.totalNectarCollected).toBe(0);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);
    expect(world.dailyEvents.beeBirths).toBe(0);
    expect(hive.dailyBirths).toBe(0);
    expect(hive.dailyDeaths).toBe(0);
    expect(hive.totalDepositedNectar).toBe(25); // retained
    expect(flower.remainingNectarVisits).toBe(4); // replenished
    expect(survivingBee.dailyNectarCollected).toBe(0);
    expect(survivingBee.pollenMemory).toBeNull();
    expect(survivingBee.carriedNectar).toBe(3); // retained
    expect(survivingBee.depositedNectarCredit).toBe(2); // retained

    // Stage 4-6: dead bees cannot resolve their pending visits (ECO-82)
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(flower.remainingNectarVisits).toBe(4);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);
  });
});
