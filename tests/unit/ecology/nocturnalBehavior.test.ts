import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../../src/shared/config.ts';
import {
  computeSimulationClock,
  distance2D,
  getWorldFlightSpeed,
} from '../../../src/shared/math.ts';
import {
  canCompleteCurrentHandlingBeforeDarkness,
  canCompleteVisitBeforeDarkness,
  estimateReturnTime,
  hasMetDailyCollectionRestTarget,
  hasMetDailySurvivalQuota,
  shouldBeginPredictiveNightReturn,
  updateBeeBehaviorAndMovement,
} from '../../../src/simulation/behavior/index.ts';
import {
  attemptFlowerReproduction,
  createEcologyStepDelegate,
  processDailyBoundary,
  processExpiredLifespans,
  processSunrise,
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
  specColorSimilarity,
} from './testHelpers.ts';

describe('Predictive hive return (§5, §6, §15)', () => {
  it('matches the §15 numerical example (v=2.5 u/s, d=30u, darkness=90s -> latest departure <= 78s, arrives by darkness without exceeding flight speed)', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // flightSpeed = 5 with default multiplier 3.0 -> v = 2.5 u/s, returnTime = 30 / 2.5 = 12.0s
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 }, // d = 30 from hive
      state: 'searching',
      dailyNectarCollected: 3, // quota satisfied
      carriedNectar: 3,
      genome: makeBeeGenome({
        proboscisLength: 5,
        bodyWidth: 5,
        flightSpeed: 5,
        detectionRadius: 5,
      }),
    });

    expect(getWorldFlightSpeed(bee.genome.flightSpeed)).toBeCloseTo(2.5, 10);
    expect(
      estimateReturnTime(bee.position, hive.position, bee.genome.flightSpeed),
    ).toBeCloseTo(12.0, 10);
    expect(hasMetDailySurvivalQuota(bee)).toBe(true);

    // At t = 77.90s (step 1558): timeUntilDarkness = 12.10s > 12.0 + 0.05 -> not yet required
    const clockBefore = computeSimulationClock(1558);
    expect(shouldBeginPredictiveNightReturn(bee, hive, clockBefore)).toBe(false);

    // At t = 77.95s (step 1559): timeUntilDarkness = 12.05s <= 12.0 + 0.05 -> departs!
    const clockTrigger = computeSimulationClock(1559);
    expect(clockTrigger.timeOfDay).toBeCloseTo(77.95, 10);
    expect(shouldBeginPredictiveNightReturn(bee, hive, clockTrigger)).toBe(true);

    // At t = 78.00s (step 1560): definitely departs (<= 78s)
    const clock78 = computeSimulationClock(1560);
    expect(shouldBeginPredictiveNightReturn(bee, hive, clock78)).toBe(true);

    // Simulate step-by-step from step 1559 (t = 77.95s) through darkness onset (step 1800, t = 90.0s)
    const world = makeWorldState({
      hives: [hive],
      flowers: [makeFlower('f-distract', { position: { x: 40, z: 50 } })],
      bees: [bee],
      stepCount: 1559,
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());
    const maxStepDist = getWorldFlightSpeed(5, world.config) * world.config.time.fixedTimestep;

    let arrivalTime: number | null = null;
    for (let step = 1559; step <= 1800; step += 1) {
      world.clock = computeSimulationClock(step, world.config);
      const prevPos = { ...bee.position };
      delegate.updateBeesAndInteractions(harness.ctx);
      const movedDist = distance2D(prevPos, bee.position);

      // Never exceeds genetic flight speed or teleports
      expect(movedDist).toBeLessThanOrEqual(maxStepDist + 1e-9);

      if (bee.state === 'resting_in_hive' && arrivalTime === null) {
        arrivalTime = world.clock.timeOfDay;
      }
    }

    expect(arrivalTime).not.toBeNull();
    expect(arrivalTime as number).toBeLessThanOrEqual(90.0);
    expect(bee.position).toEqual(hive.position);
    expect(bee.state).toBe('resting_in_hive');
    expect(bee.carriedNectar).toBe(0);
    expect(hive.totalDepositedNectar).toBe(3);
  });

  it('rejects candidate flowers that cannot be completed before darkness and selects timely flowers instead', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // Bee at x=50 (d=30 from hive, v=2.5 -> 12s direct return). At t=73s, timeUntilDarkness = 17s.
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 3,
      genome: makeBeeGenome({
        proboscisLength: 5,
        bodyWidth: 5,
        flightSpeed: 5,
        detectionRadius: 5, // ~16.1u detection radius
      }),
    });
    // Near flower toward hive at x=45: 5/2.5 (2s) + 1s handling + 25/2.5 (10s) + 0.05 = 13.05s <= 17s (TIMELY)
    const timelyFlower = makeFlower('f-timely', { position: { x: 45, z: 50 } });
    // Far flower away from hive at x=60: 10/2.5 (4s) + 1s handling + 40/2.5 (16s) + 0.05 = 21.05s > 17s (TOO FAR)
    const lateFlower = makeFlower('f-late', { position: { x: 60, z: 50 } });

    const clock = computeSimulationClock(1460); // t = 73.0s
    expect(canCompleteVisitBeforeDarkness(bee, timelyFlower, hive, clock)).toBe(true);
    expect(canCompleteVisitBeforeDarkness(bee, lateFlower, hive, clock)).toBe(false);

    // When both are eligible, bee must only consider the timely flower
    const worldBoth = makeWorldState({
      hives: [hive],
      flowers: [lateFlower, timelyFlower],
      bees: [bee],
      stepCount: 1460,
    });
    const hBoth = makeMockStepContext({
      world: worldBoth,
      rng: createControlledRng({ nextValues: [0.0] }),
    });
    updateBeeBehaviorAndMovement(bee, hBoth.ctx, specColorSimilarity);
    expect(bee.state).toBe('travelling_to_flower');
    expect(bee.targetFlowerId).toBe('f-timely');

    // When ONLY the late flower is in range, bee immediately switches to returning_to_hive_for_night
    const bee2 = makeBee('bee-2', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 3,
    });
    const worldLateOnly = makeWorldState({
      hives: [hive],
      flowers: [lateFlower],
      bees: [bee2],
      stepCount: 1460,
    });
    const hLate = makeMockStepContext({
      world: worldLateOnly,
      rng: createControlledRng(),
    });
    updateBeeBehaviorAndMovement(bee2, hLate.ctx, specColorSimilarity);
    expect(bee2.state).toBe('returning_to_hive_for_night');
    expect(bee2.targetFlowerId).toBeNull();
  });

  it('slower bees begin predictive night return earlier than faster bees at the same distance', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // Distance = 27u.
    // Slow bee (flightSpeed=1 -> v=0.9 u/s): returnTime = 30.0s -> departs by t <= 60s
    // Fast bee (flightSpeed=10 -> v=4.5 u/s): returnTime = 6.0s -> departs by t <= 84s
    const slowBee = makeBee('bee-slow', hive.id, {
      position: { x: 47, z: 50 },
      dailyNectarCollected: 3,
      genome: makeBeeGenome({
        proboscisLength: 7,
        bodyWidth: 6,
        flightSpeed: 1,
        detectionRadius: 6,
      }),
    });
    const fastBee = makeBee('bee-fast', hive.id, {
      position: { x: 47, z: 50 },
      dailyNectarCollected: 3,
      genome: makeBeeGenome({
        proboscisLength: 4,
        bodyWidth: 3,
        flightSpeed: 10,
        detectionRadius: 3,
      }),
    });

    const clock70 = computeSimulationClock(1400); // t = 70s, 20s until darkness
    expect(shouldBeginPredictiveNightReturn(slowBee, hive, clock70)).toBe(true);
    expect(shouldBeginPredictiveNightReturn(fastBee, hive, clock70)).toBe(false);

    const clock84 = computeSimulationClock(1680); // t = 84s, 6s until darkness
    expect(shouldBeginPredictiveNightReturn(fastBee, hive, clock84)).toBe(true);
  });

  it('below-quota bees do NOT trigger predictive night return and continue foraging toward survival', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // At t = 85s (5s until darkness), returnTime = 12s, but dailyNectarCollected = 2 < 3
    const hungryBee = makeBee('bee-hungry', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 2,
    });
    const flower = makeFlower('f-far', { position: { x: 55, z: 50 } });
    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [hungryBee],
      stepCount: 1700, // t = 85.0s
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng(),
    });

    expect(shouldBeginPredictiveNightReturn(hungryBee, hive, world.clock)).toBe(
      false,
    );
    updateBeeBehaviorAndMovement(hungryBee, harness.ctx, specColorSimilarity);
    expect(hungryBee.state).toBe('travelling_to_flower');
    expect(hungryBee.targetFlowerId).toBe('f-far');
  });

  it('stops quota-satisfied exploration, travelling, or unfinished handling when timely return can no longer be met', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // At t = 77.5s (step 1550, timeUntilDarkness = 12.5s), d=30 -> returnTime = 12.0s.
    // Handling duration = 1.0s, so 12.0 + 1.0 + 0.05 = 13.05 > 12.5 -> exploring cannot complete a flower visit in time!
    const exploringBee = makeBee('bee-explore', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 3,
    });
    const travellingBee = makeBee('bee-travel', hive.id, {
      position: { x: 50, z: 50 },
      state: 'travelling_to_flower',
      targetFlowerId: 'f-target',
      dailyNectarCollected: 3,
    });
    const handlingBee = makeBee('bee-handle', hive.id, {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: 'f-target',
      handlingRemaining: 0.7, // after 0.05 -> 0.65 + 12.0 + 0.05 = 12.70 > 12.5
      dailyNectarCollected: 3,
    });
    const targetFlower = makeFlower('f-target', { position: { x: 52, z: 50 } });
    const world = makeWorldState({
      hives: [hive],
      flowers: [targetFlower],
      bees: [exploringBee, travellingBee, handlingBee],
      stepCount: 1550, // t = 77.5s
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng(),
    });

    expect(
      canCompleteCurrentHandlingBeforeDarkness(
        handlingBee,
        targetFlower,
        hive,
        world.clock,
      ),
    ).toBe(false);

    // Exploring bee with no flowers in range transitions to night return instead of exploring further
    const worldExplore = makeWorldState({
      hives: [hive],
      flowers: [],
      bees: [exploringBee],
      stepCount: 1550,
    });
    const hExplore = makeMockStepContext({
      world: worldExplore,
      rng: createControlledRng(),
    });
    updateBeeBehaviorAndMovement(exploringBee, hExplore.ctx, specColorSimilarity);
    expect(exploringBee.state).toBe('returning_to_hive_for_night');

    // Travelling and unfinished-handling quota-satisfied bees abort and return for night
    updateBeeBehaviorAndMovement(travellingBee, harness.ctx, specColorSimilarity);
    expect(travellingBee.state).toBe('returning_to_hive_for_night');
    expect(travellingBee.targetFlowerId).toBeNull();

    updateBeeBehaviorAndMovement(handlingBee, harness.ctx, specColorSimilarity);
    expect(handlingBee.state).toBe('returning_to_hive_for_night');
    expect(handlingBee.targetFlowerId).toBeNull();
    expect(handlingBee.handlingRemaining).toBe(0);
  });

  it('disables predictive night return when nightDuration is 0', () => {
    const config = createSimulationConfig({
      time: {
        dayDuration: 120,
        dawnDuration: 10,
        daylightDuration: 100,
        sunsetDuration: 10,
        nightDuration: 0,
      },
    });
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 },
      dailyNectarCollected: 5,
    });
    const flower = makeFlower('f-1', { position: { x: 55, z: 50 } });
    const clock = computeSimulationClock(2380, config); // t = 119s

    expect(shouldBeginPredictiveNightReturn(bee, hive, clock, config)).toBe(false);
    expect(canCompleteVisitBeforeDarkness(bee, flower, hive, clock, config)).toBe(true);
  });
});

describe('Nighttime foraging, post-midnight cutoff, and pollination restriction (§7, §8, §11)', () => {
  it('forces quota-satisfied bees to return at darkness while allowing below-quota bees to forage before midnight', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const flower = makeFlower('f-1', { position: { x: 55, z: 50 } });
    const satisfiedBee = makeBee('bee-sat', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 3,
    });
    const hungryBee = makeBee('bee-hungry', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      dailyNectarCollected: 1,
    });

    // t = 95.0s (step 1900): darkness BEFORE midnight (isDark=true, isPostMidnightNight=false)
    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [satisfiedBee, hungryBee],
      stepCount: 1900,
    });
    expect(world.clock.isDark).toBe(true);
    expect(world.clock.isPostMidnightNight).toBe(false);

    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());
    delegate.updateBeesAndInteractions(harness.ctx);

    expect(satisfiedBee.state).toBe('returning_to_hive_for_night');
    expect(satisfiedBee.position.x).toBeLessThan(50);

    expect(hungryBee.state).toBe('travelling_to_flower');
    expect(hungryBee.targetFlowerId).toBe('f-1');
  });

  it('transitions a nighttime-foraging bee immediately to returning_to_hive_for_night upon reaching 3 or >3 daily nectar even with <5 carried', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const flower2 = makeFlower('f-2', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
      }),
    });
    const flower3 = makeFlower('f-3', {
      position: { x: 60, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3,
      }),
    });

    // Bee A: 1 daily + 2 extracted = 3 daily (exact quota), 3 carried (< 5)
    const beeExact = makeBee('bee-exact', hive.id, {
      position: { x: 50, z: 50 },
      dailyNectarCollected: 1,
      carriedNectar: 1,
    });
    // Bee B: 1 daily + 3 extracted = 4 daily (> 3), 4 carried (< 5)
    const beeOver = makeBee('bee-over', hive.id, {
      position: { x: 60, z: 50 },
      dailyNectarCollected: 1,
      carriedNectar: 1,
    });

    const world = makeWorldState({
      hives: [hive],
      flowers: [flower2, flower3],
      bees: [beeExact, beeOver],
      stepCount: 1900, // t = 95s (pre-midnight darkness)
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    const resExact = resolveFlowerVisit(beeExact, flower2, harness.ctx, genetics);
    expect(beeExact.dailyNectarCollected).toBe(3);
    expect(beeExact.carriedNectar).toBe(3);
    expect(beeExact.state).toBe('returning_to_hive_for_night');
    expect(resExact.returnedToHive).toBe(true);

    const resOver = resolveFlowerVisit(beeOver, flower3, harness.ctx, genetics);
    expect(beeOver.dailyNectarCollected).toBe(4);
    expect(beeOver.carriedNectar).toBe(4);
    expect(beeOver.state).toBe('returning_to_hive_for_night');
    expect(resOver.returnedToHive).toBe(true);
  });

  it('prohibits ALL foraging after midnight including exempt newborns and below-quota bees', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const flower = makeFlower('f-1', { position: { x: 50.1, z: 50 } });

    const exemptNewborn = makeBee('bee-newborn', hive.id, {
      position: { x: 50, z: 50 },
      state: 'searching',
      exemptFromDailySurvival: true,
      dailyNectarCollected: 0,
    });
    const handlingBee = makeBee('bee-handling', hive.id, {
      position: { x: 50.1, z: 50 },
      state: 'handling_flower',
      targetFlowerId: flower.id,
      handlingRemaining: 0.05,
      dailyNectarCollected: 0,
    });
    const daytimeReturner = makeBee('bee-return', hive.id, {
      position: { x: 40, z: 50 },
      state: 'returning_to_hive',
      carriedNectar: 5,
    });
    const restingBee = makeBee('bee-rest', hive.id, {
      position: { x: 20, z: 50 },
      state: 'resting_in_hive',
    });

    // t = 106.0s (step 2120): post-midnight darkness
    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [exemptNewborn, handlingBee, daytimeReturner, restingBee],
      stepCount: 2120,
    });
    expect(world.clock.isDark).toBe(true);
    expect(world.clock.isPostMidnightNight).toBe(true);

    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());
    delegate.updateBeesAndInteractions(harness.ctx);

    expect(exemptNewborn.state).toBe('returning_to_hive_for_night');
    expect(exemptNewborn.targetFlowerId).toBeNull();
    expect(exemptNewborn.position.x).toBeLessThan(50);

    expect(handlingBee.state).toBe('returning_to_hive_for_night');
    expect(handlingBee.targetFlowerId).toBeNull();
    expect(handlingBee.handlingRemaining).toBe(0);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);

    expect(daytimeReturner.state).toBe('returning_to_hive_for_night');
    expect(restingBee.state).toBe('resting_in_hive');
    expect(restingBee.position).toEqual(hive.position);
  });

  it('prohibits pollination throughout darkness (even for a visit started in sunset and resolved in darkness) without consuming RNG or updating pollination stats, while keeping nectar & pollen pickup active', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const donorGenome = makeFlowerGenome({ color: { r: 200, g: 100, b: 50 } });
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({
        color: { r: 200, g: 100, b: 50 },
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
        reproductiveInvestment: 0.5,
      }),
    });
    // Below-quota bee starts handling at t = 89.5s (sunset, step 1790) with 1.0s handling -> finishes at t = 90.5s (night, step 1810)
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 },
      state: 'handling_flower',
      targetFlowerId: receiver.id,
      handlingRemaining: 1.0,
      dailyNectarCollected: 1,
      carriedNectar: 1,
      pollenMemory: {
        flowerId: 'f-donor',
        flowerGenome: donorGenome,
        hasPollen: true,
      },
    });

    const world = makeWorldState({
      hives: [hive],
      flowers: [receiver],
      bees: [bee],
      stepCount: 1790, // t = 89.5s (sunset)
    });
    const rng = createControlledRng({ defaultBool: true });
    let compatibilityCalls = 0;
    let offspringGenomeCalls = 0;
    const genetics = makeMockGenetics({
      calculateFlowerGeneticCompatibility: (a, b, c) => {
        compatibilityCalls += 1;
        return makeMockGenetics().calculateFlowerGeneticCompatibility(a, b, c);
      },
      createFlowerOffspringGenome: (a, b, r, c) => {
        offspringGenomeCalls += 1;
        return makeMockGenetics().createFlowerOffspringGenome(a, b, r, c);
      },
    });
    const harness = makeMockStepContext({ world, rng });
    const delegate = createEcologyStepDelegate(genetics);

    // Advance 20 steps: 1791..1810 (t = 89.55s -> 90.50s)
    for (let step = 1791; step <= 1810; step += 1) {
      world.clock = computeSimulationClock(step, world.config);
      delegate.updateBeesAndInteractions(harness.ctx);
    }

    expect(world.clock.isDark).toBe(true);
    // Nectar extraction succeeded (1 + 2 = 3 -> triggers returning_to_hive_for_night)
    expect(bee.dailyNectarCollected).toBe(3);
    expect(bee.carriedNectar).toBe(3);
    expect(world.dailyEvents.successfulNectarExtractions).toBe(1);
    expect(bee.state).toBe('returning_to_hive_for_night');

    // Pollination was strictly prohibited without touching compatibility, genome creation, or failure counters
    expect(compatibilityCalls).toBe(0);
    expect(offspringGenomeCalls).toBe(0);
    expect(harness.pendingFlowerBirths).toHaveLength(0);
    expect(receiver.offspringCount).toBe(0);
    expect(world.dailyEvents.successfulPollinations).toBe(0);
    expect(world.dailyEvents.flowerReproductionSpaceFailures).toBe(0);

    // Pollen pickup & memory replacement still happened
    expect(bee.pollenMemory?.flowerId).toBe('f-recv');
    expect(bee.pollenMemory?.hasPollen).toBe(true);

    // Direct attemptFlowerReproduction during darkness consumes ZERO RNG calls
    const rngDirect = createControlledRng({ defaultBool: true });
    const hDirect = makeMockStepContext({ world, rng: rngDirect });
    bee.pollenMemory = {
      flowerId: 'f-donor',
      flowerGenome: donorGenome,
      hasPollen: true,
    };
    const directResult = attemptFlowerReproduction(
      bee,
      receiver,
      hDirect.ctx,
      genetics,
    );
    expect(directResult).toEqual({
      attempted: false,
      succeeded: false,
      spaceFailed: false,
      probability: 0,
      reason: 'darkness',
    });
    expect(rngDirect.boolCalls).toHaveLength(0);
  });
});

describe('Nighttime deposition, resting, midnight processing, and sunrise wake (§9, §10, §11, §12)', () => {
  it('deposits all carried nectar (<5 and >=5) on night return, runs reproduction, and enters resting_in_hive until sunrise', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    // Bee arrives from returning_to_hive_for_night carrying 3 nectar + 2 existing credit = 5 total
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 20.1, z: 50 },
      state: 'returning_to_hive_for_night',
      carriedNectar: 3,
      dailyNectarCollected: 3,
      depositedNectarCredit: 2,
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [makeFlower('f-near', { position: { x: 20.5, z: 50 } })],
      bees: [bee],
      stepCount: 1850, // t = 92.5s (darkness)
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // Step 1: arrives at hive -> deposits 3 (<5), combines with 2 credit -> 1 reproduction attempt, enters resting_in_hive
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.position).toEqual(hive.position);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.depositedNectarCredit).toBe(0);
    expect(hive.totalDepositedNectar).toBe(3);
    expect(harness.pendingBeeBirths).toHaveLength(1);
    expect(bee.state).toBe('resting_in_hive');

    // Subsequent dark steps: resting bee remains completely inactive at hive despite nearby flower
    for (let step = 1851; step <= 1860; step += 1) {
      world.clock = computeSimulationClock(step, world.config);
      delegate.updateBeesAndInteractions(harness.ctx);
      expect(bee.state).toBe('resting_in_hive');
      expect(bee.position).toEqual(hive.position);
      expect(bee.targetFlowerId).toBeNull();
    }
    expect(world.dailyEvents.successfulNectarExtractions).toBe(0);
  });

  it('ECO-95, ECO-96, ECO-97: any arrival & deposit during darkness rests until sunrise (including below-quota ordinary deposits), while pre-darkness ordinary deposits resume searching and night-returns rest', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const genetics = makeMockGenetics();

    // 1. Before darkness (step 1799, t=89.95s, sunset, isDark=false):
    //    ordinary deposit resumes searching; predictive night return rests (ECO-95)
    const beeDayOrdinary = makeBee('bee-day-ord', hive.id, {
      carriedNectar: 5,
      dailyNectarCollected: 1,
    });
    const beePreDarkNightReturn = makeBee('bee-predark-night', hive.id, {
      carriedNectar: 3,
      dailyNectarCollected: 3,
    });
    const worldBeforeDark = makeWorldState({
      hives: [hive],
      bees: [beeDayOrdinary, beePreDarkNightReturn],
      stepCount: 1799,
    });
    expect(worldBeforeDark.clock.phase).toBe('sunset');
    expect(worldBeforeDark.clock.isDark).toBe(false);
    const hBeforeDark = makeMockStepContext({
      world: worldBeforeDark,
      rng: createControlledRng({ defaultBool: false }),
    });
    resolveHiveDeposit(beeDayOrdinary, hive, hBeforeDark.ctx, genetics, false);
    expect(beeDayOrdinary.state).toBe('searching');

    resolveHiveDeposit(
      beePreDarkNightReturn,
      hive,
      hBeforeDark.ctx,
      genetics,
      true,
    );
    expect(beePreDarkNightReturn.state).toBe('resting_in_hive');

    // 2. Exact darkness onset (step 1800, t=90.0s, isDark=true):
    //    ordinary deposit rests regardless of quota (ECO-97)
    const beeAtDarkOnset = makeBee('bee-onset', hive.id, {
      carriedNectar: 5,
      dailyNectarCollected: 1,
    });
    const worldOnset = makeWorldState({
      hives: [hive],
      bees: [beeAtDarkOnset],
      stepCount: 1800,
    });
    expect(worldOnset.clock.isDark).toBe(true);
    const hOnset = makeMockStepContext({
      world: worldOnset,
      rng: createControlledRng({ defaultBool: false }),
    });
    resolveHiveDeposit(beeAtDarkOnset, hive, hOnset.ctx, genetics, false);
    expect(beeAtDarkOnset.carriedNectar).toBe(0);
    expect(beeAtDarkOnset.state).toBe('resting_in_hive');

    // 3. Pre-midnight darkness (step 1900, t=95s, isDark=true, isPostMidnightNight=false):
    //    below-quota bee making ordinary deposit with carry-over nectar rests AND still faces midnight survival (ECO-96)
    const beeBelowQuota = makeBee('bee-1', hive.id, {
      position: { x: 20.1, z: 50 },
      state: 'returning_to_hive',
      carriedNectar: 5,
      dailyNectarCollected: 1,
      exemptFromDailySurvival: false,
    });
    const worldNight = makeWorldState({
      hives: [hive],
      bees: [beeBelowQuota],
      stepCount: 1900,
    });
    const hNight = makeMockStepContext({
      world: worldNight,
      rng: createControlledRng({ defaultBool: false }),
    });
    const delegate = createEcologyStepDelegate(genetics);
    delegate.updateBeesAndInteractions(hNight.ctx);
    expect(beeBelowQuota.carriedNectar).toBe(0);
    expect(beeBelowQuota.state).toBe('resting_in_hive');

    // Midnight survival still starves the resting below-quota bee!
    worldNight.clock = computeSimulationClock(2100, worldNight.config);
    processDailyBoundary(hNight.ctx, () => {});
    expect(worldNight.bees.has('bee-1')).toBe(false);
    expect(hNight.removedBees).toEqual([{ id: 'bee-1', reason: 'starvation' }]);
  });

  it('dawn and sunset retain daylight pollination rules and predictive return remains tied to darkness (90s), not sunset (75s)', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const receiver = makeFlower('f-recv', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({ reproductiveInvestment: 0.6 }),
    });
    const genetics = makeMockGenetics();

    // Dawn (step 100 = 5s) and Sunset (step 1500 = 75s): pollination allowed (ECO-106)
    for (const [step, expectedPhase] of [
      [100, 'dawn'],
      [1500, 'sunset'],
    ] as const) {
      const bee = makeBee(`bee-${expectedPhase}`, hive.id, {
        position: { x: 50, z: 50 },
        dailyNectarCollected: 3,
        pollenMemory: {
          flowerId: 'f-donor',
          flowerGenome: makeFlowerGenome(),
          hasPollen: true,
        },
      });
      const world = makeWorldState({
        hives: [hive],
        flowers: [receiver],
        bees: [bee],
        stepCount: step,
      });
      expect(world.clock.phase).toBe(expectedPhase);
      expect(world.clock.isDark).toBe(false);

      const h = makeMockStepContext({
        world,
        rng: createControlledRng({ defaultBool: true }),
      });
      const repro = attemptFlowerReproduction(bee, receiver, h.ctx, genetics);
      expect(repro.succeeded).toBe(true);
    }

    // Predictive return at t=75s (sunset start, 15s until darkness): d=30u, v=2.5 -> 12s return < 15s -> does NOT depart early!
    const beeAtSunset = makeBee('bee-sunset', hive.id, {
      position: { x: 50, z: 50 },
      dailyNectarCollected: 3,
    });
    const sunsetClock = computeSimulationClock(1500);
    expect(sunsetClock.phase).toBe('sunset');
    expect(shouldBeginPredictiveNightReturn(beeAtSunset, hive, sunsetClock)).toBe(
      false,
    );
  });

  it('midnight boundary evaluates survival, captures pre-reset snapshot, resets counters, replenishes flowers, and enforces post-midnight return for ALL surviving bees outside hive', () => {
    const hive = makeHive('hive-1', {
      position: { x: 20, z: 50 },
      dailyBirths: 5,
      dailyDeaths: 0,
      totalDepositedNectar: 30,
    });
    const flower = makeFlower('f-1', {
      position: { x: 50, z: 50 },
      remainingNectarVisits: 0,
    });

    const restingSurvivor = makeBee('bee-rest', hive.id, {
      position: { x: 20, z: 50 },
      state: 'resting_in_hive',
      dailyNectarCollected: 4,
      carriedNectar: 0,
      depositedNectarCredit: 2,
      pollenMemory: {
        flowerId: 'f-1',
        flowerGenome: flower.genome,
        hasPollen: true,
      },
      lastVisitedFlowerId: 'f-1',
      visitedFlowerIdsToday: new Set(['f-1', 'f-other']),
    });
    const returningSurvivor = makeBee('bee-ret', hive.id, {
      position: { x: 40, z: 50 },
      state: 'returning_to_hive_for_night',
      dailyNectarCollected: 3,
      carriedNectar: 3,
      depositedNectarCredit: 1,
    });
    const exemptForagingNewborn = makeBee('bee-newborn', hive.id, {
      position: { x: 50, z: 50 },
      state: 'travelling_to_flower',
      targetFlowerId: flower.id,
      dailyNectarCollected: 0,
      exemptFromDailySurvival: true,
    });
    const starvingBee = makeBee('bee-starve', hive.id, {
      position: { x: 60, z: 50 },
      state: 'searching',
      dailyNectarCollected: 2,
      exemptFromDailySurvival: false,
    });

    // Step 2100 = exact midnight (t = 105s, isDark=true, isPostMidnightNight=true)
    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [
        restingSurvivor,
        returningSurvivor,
        exemptForagingNewborn,
        starvingBee,
      ],
      stepCount: 2100,
    });
    expect(world.clock.isPostMidnightNight).toBe(true);
    world.dailyEvents.totalNectarCollected = 12;

    const harness = makeMockStepContext({
      world,
      rng: createControlledRng(),
    });

    let snapshotSeen: {
      livingBees: number;
      starvationDeaths: number;
      totalNectar: number;
      hiveDailyBirths: number;
      flowerRemainingVisits: number;
    } | null = null;

    processDailyBoundary(harness.ctx, () => {
      snapshotSeen = {
        livingBees: world.bees.size,
        starvationDeaths: world.dailyEvents.beeStarvationDeaths,
        totalNectar: world.dailyEvents.totalNectarCollected,
        hiveDailyBirths: hive.dailyBirths,
        flowerRemainingVisits: flower.remainingNectarVisits,
      };
    });

    // Snapshot captured after starvation death and BEFORE resets
    expect(snapshotSeen).toEqual({
      livingBees: 3,
      starvationDeaths: 1,
      totalNectar: 12,
      hiveDailyBirths: 5,
      flowerRemainingVisits: 0,
    });

    // Starving bee removed; others survived
    expect(world.bees.has('bee-starve')).toBe(false);
    expect(world.bees.size).toBe(3);

    // Resting survivor stayed resting, counters reset, visit history cleared, credit preserved
    expect(restingSurvivor.state).toBe('resting_in_hive');
    expect(restingSurvivor.dailyNectarCollected).toBe(0);
    expect(restingSurvivor.pollenMemory).toBeNull();
    expect(restingSurvivor.lastVisitedFlowerId).toBeNull();
    expect(restingSurvivor.visitedFlowerIdsToday.size).toBe(0);
    expect(restingSurvivor.depositedNectarCredit).toBe(2);

    // Returning survivor stays returning_to_hive_for_night despite dailyNectarCollected resetting to 0
    expect(returningSurvivor.state).toBe('returning_to_hive_for_night');
    expect(returningSurvivor.dailyNectarCollected).toBe(0);
    expect(returningSurvivor.carriedNectar).toBe(3);
    expect(returningSurvivor.depositedNectarCredit).toBe(1);

    // Exempt newborn cleared exemption AND was forced into returning_to_hive_for_night
    expect(exemptForagingNewborn.exemptFromDailySurvival).toBe(false);
    expect(exemptForagingNewborn.state).toBe('returning_to_hive_for_night');
    expect(exemptForagingNewborn.targetFlowerId).toBeNull();

    // Flowers replenished at midnight, hive & world daily counters reset
    expect(flower.remainingNectarVisits).toBe(4);
    expect(hive.dailyBirths).toBe(0);
    expect(hive.dailyDeaths).toBe(0);
    expect(hive.totalDepositedNectar).toBe(30);
    expect(world.dailyEvents.totalNectarCollected).toBe(0);
    expect(world.dailyEvents.beeStarvationDeaths).toBe(0);
  });

  it('processSunrise wakes resting bees to searching, converts late night-returners to returning_to_hive, and resets NO biological counters', () => {
    const hive = makeHive('hive-1', {
      position: { x: 20, z: 50 },
      dailyBirths: 2,
      dailyDeaths: 1,
      totalDepositedNectar: 40,
    });
    const flower = makeFlower('f-1', {
      position: { x: 50, z: 50 },
      remainingNectarVisits: 2,
    });
    const restingBee = makeBee('bee-rest', hive.id, {
      position: { x: 20, z: 50 },
      state: 'resting_in_hive',
      dailyNectarCollected: 1,
      pollenMemory: {
        flowerId: 'f-1',
        flowerGenome: flower.genome,
        hasPollen: true,
      },
      visitedFlowerIdsToday: new Set(['f-1']),
    });
    const lateReturner = makeBee('bee-late', hive.id, {
      position: { x: 20.1, z: 50 },
      state: 'returning_to_hive_for_night',
      carriedNectar: 3,
      dailyNectarCollected: 0,
    });

    // Step 2400 = sunrise (day=2, timeOfDay=0, isDark=false)
    const world = makeWorldState({
      hives: [hive],
      flowers: [flower],
      bees: [restingBee, lateReturner],
      stepCount: 2400,
    });
    world.dailyEvents.totalNectarCollected = 6;
    world.dailyEvents.beeBirths = 2;

    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: false }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    processSunrise(harness.ctx);

    // State transitions
    expect(restingBee.state).toBe('searching');
    expect(lateReturner.state).toBe('returning_to_hive');

    // NO biological counters or daily visit history were reset at sunrise
    expect(restingBee.dailyNectarCollected).toBe(1);
    expect(restingBee.pollenMemory).not.toBeNull();
    expect(restingBee.visitedFlowerIdsToday.has('f-1')).toBe(true);
    expect(flower.remainingNectarVisits).toBe(2);
    expect(hive.dailyBirths).toBe(2);
    expect(hive.dailyDeaths).toBe(1);
    expect(world.dailyEvents.totalNectarCollected).toBe(6);
    expect(world.dailyEvents.beeBirths).toBe(2);

    // Next step: late returner completes arrival, deposits nectar, and transitions to 'searching' (does NOT go back to sleep in daylight!)
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(lateReturner.position).toEqual(hive.position);
    expect(lateReturner.carriedNectar).toBe(0);
    expect(lateReturner.depositedNectarCredit).toBe(3);
    expect(lateReturner.state).toBe('searching');
  });
});

describe('Daily collection completion and return to rest (DESIGN §6.9, §7.4, TEST_PLAN §20.5)', () => {
  it('collecting 3 or 4 nectar in daytime does not finish the day; reaching 5 or >5 immediately triggers return to rest', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const makeRichFlower = (id: string, x: number, nectarProduction: number) =>
      makeFlower(id, {
        position: { x, z: 50 },
        genome: makeFlowerGenome({
          petalSize: 10 - 2 * nectarProduction,
          corollaDepth: 5,
          corollaWidth: 5,
          nectarProduction,
        }),
      });

    const f1 = makeRichFlower('f-1', 50, 3);
    const f2 = makeRichFlower('f-2', 52, 1);
    const f3 = makeRichFlower('f-3', 54, 1);
    const f4 = makeRichFlower('f-4', 56, 3);

    // Mid-daylight (step 600 = 30s, 60s until darkness — far from predictive deadline)
    const beeExact = makeBee('bee-exact', hive.id, {
      position: { x: 50, z: 50 },
      dailyNectarCollected: 0,
      carriedNectar: 0,
    });
    const beeExceed = makeBee('bee-exceed', hive.id, {
      position: { x: 56, z: 50 },
      dailyNectarCollected: 3,
      carriedNectar: 3,
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [f1, f2, f3, f4],
      bees: [beeExact, beeExceed],
      stepCount: 600,
    });
    expect(world.clock.phase).toBe('daylight');
    expect(world.clock.isDark).toBe(false);

    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    // 3 nectar collected in daytime -> still searching (does NOT finish the day)
    const r1 = resolveFlowerVisit(beeExact, f1, ctx, genetics);
    expect(beeExact.dailyNectarCollected).toBe(3);
    expect(hasMetDailySurvivalQuota(beeExact, world.config)).toBe(true);
    expect(hasMetDailyCollectionRestTarget(beeExact, world.config)).toBe(false);
    expect(beeExact.state).toBe('searching');
    expect(r1.returnedToHive).toBe(false);

    // 4 nectar collected in daytime -> still searching (does NOT finish the day)
    const r2 = resolveFlowerVisit(beeExact, f2, ctx, genetics);
    expect(beeExact.dailyNectarCollected).toBe(4);
    expect(hasMetDailyCollectionRestTarget(beeExact, world.config)).toBe(false);
    expect(beeExact.state).toBe('searching');
    expect(r2.returnedToHive).toBe(false);

    // 5th nectar collected in daytime -> day complete, immediately enters returning_to_hive_for_night!
    beeExact.targetFlowerId = f3.id;
    beeExact.exploreTarget = { x: 80, z: 80 };
    beeExact.handlingRemaining = 0.05;
    const r3 = resolveFlowerVisit(beeExact, f3, ctx, genetics);
    expect(beeExact.dailyNectarCollected).toBe(5);
    expect(hasMetDailyCollectionRestTarget(beeExact, world.config)).toBe(true);
    expect(beeExact.state).toBe('returning_to_hive_for_night');
    expect(beeExact.targetFlowerId).toBeNull();
    expect(beeExact.exploreTarget).toBeNull();
    expect(beeExact.handlingRemaining).toBe(0);
    expect(r3.returnedToHive).toBe(true);

    // Exceeding 5 (3 + 3 = 6) -> immediately enters returning_to_hive_for_night
    const rExceed = resolveFlowerVisit(beeExceed, f4, ctx, genetics);
    expect(beeExceed.dailyNectarCollected).toBe(6);
    expect(beeExceed.carriedNectar).toBe(6);
    expect(beeExceed.state).toBe('returning_to_hive_for_night');
    expect(rExceed.returnedToHive).toBe(true);
  });

  it('keeps carried, daily, and credited nectar separate across carry-over deposits and <5 carried day-completion returns', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const f2a = makeFlower('f-2a', {
      position: { x: 20.1, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 6,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 2,
      }),
    });
    const f3 = makeFlower('f-3', {
      position: { x: 20.1, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3,
      }),
    });

    // Bee starts Day 2 with 4 carried nectar from Day 1, 0 collected today, 1 existing credit.
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 20.1, z: 50 },
      state: 'handling_flower',
      targetFlowerId: f2a.id,
      handlingRemaining: 0.05,
      carriedNectar: 4,
      dailyNectarCollected: 0,
      depositedNectarCredit: 1,
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [f2a, f3],
      bees: [bee],
      stepCount: 600, // Daylight
    });
    // Reproduction rolls: attempt 1 succeeds (true), attempt 2 fails (false)
    const rng = createControlledRng({ defaultBool: true });
    const harness = makeMockStepContext({ world, rng });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // 1. Collects 2 today -> carried = 6 (>=5), daily = 2 (<5): ordinary returning_to_hive!
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.carriedNectar).toBe(6);
    expect(bee.dailyNectarCollected).toBe(2);
    expect(bee.state).toBe('returning_to_hive');

    // Arrives at hive in daylight -> deposits 6 (+1 credit = 7 -> 1 attempt costing 5, 2 credit left) -> resumes 'searching'
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.depositedNectarCredit).toBe(2);
    expect(hive.totalDepositedNectar).toBe(6);
    expect(harness.pendingBeeBirths).toHaveLength(1);
    expect(bee.state).toBe('searching');

    // 2. Collects 3 more today -> carried = 3 (<5!), daily = 5 (>=5!): triggers returning_to_hive_for_night!
    bee.position = { x: 20.1, z: 50 };
    bee.state = 'handling_flower';
    bee.targetFlowerId = f3.id;
    bee.handlingRemaining = 0.05;
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.carriedNectar).toBe(3);
    expect(bee.dailyNectarCollected).toBe(5);
    expect(bee.state).toBe('returning_to_hive_for_night');

    // Arrives at hive in daylight -> deposits full partial load 3 (+2 credit = 5 -> 1 attempt costing 5, 0 credit left) -> rests!
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.depositedNectarCredit).toBe(0);
    expect(hive.totalDepositedNectar).toBe(9);
    expect(harness.pendingBeeBirths).toHaveLength(2);
    expect(bee.state).toBe('resting_in_hive');
  });

  it('respects custom beeDailyCollectionRestTarget independently of carry threshold, survival quota, and reproduction cost', () => {
    const configHighTarget = createSimulationConfig({
      nectar: {
        beeReturnToHiveThreshold: 5,
        beeDailyCollectionRestTarget: 8,
      },
      lifespan: { beeMinDailyNectar: 3 },
      reproduction: { beeReproductionCost: 5 },
    });
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const f3a = makeFlower('f-3a', {
      position: { x: 50, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3,
      }),
    });
    const f3b = makeFlower('f-3b', {
      position: { x: 52, z: 50 },
      genome: makeFlowerGenome({
        petalSize: 4,
        corollaDepth: 5,
        corollaWidth: 5,
        nectarProduction: 3,
      }),
    });
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 50, z: 50 },
      dailyNectarCollected: 2,
      carriedNectar: 3,
    });
    const world = makeWorldState({
      config: configHighTarget,
      hives: [hive],
      flowers: [f3a, f3b],
      bees: [bee],
      stepCount: 600,
    });
    const { ctx } = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const genetics = makeMockGenetics();

    // 2 + 3 = 5 daily (< 8 target), 3 + 3 = 6 carried (>= 5 carry threshold) -> ordinary returning_to_hive
    resolveFlowerVisit(bee, f3a, ctx, genetics);
    expect(bee.dailyNectarCollected).toBe(5);
    expect(bee.carriedNectar).toBe(6);
    expect(bee.state).toBe('returning_to_hive');

    // After deposit, 5 + 3 = 8 daily (>= 8 target), 3 carried (< 5 carry threshold) -> returning_to_hive_for_night
    bee.carriedNectar = 0;
    resolveFlowerVisit(bee, f3b, ctx, genetics);
    expect(bee.dailyNectarCollected).toBe(8);
    expect(bee.carriedNectar).toBe(3);
    expect(bee.state).toBe('returning_to_hive_for_night');
  });

  it('day-complete bee arriving in daylight stays resting through midnight (with survival, reset, and aging intact) and wakes at sunrise', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const nearbyFlower = makeFlower('f-near', { position: { x: 21, z: 50 } });
    const bee = makeBee('bee-1', hive.id, {
      position: { x: 20.1, z: 50 },
      state: 'returning_to_hive_for_night',
      carriedNectar: 2,
      dailyNectarCollected: 5,
      visitedFlowerIdsToday: new Set(['f-prev']),
      pollenMemory: {
        flowerId: 'f-prev',
        flowerGenome: makeFlowerGenome(),
        hasPollen: true,
      },
      age: 30,
    });
    const oldRestingBee = makeBee('bee-old', hive.id, {
      position: { x: 20, z: 50 },
      state: 'resting_in_hive',
      dailyNectarCollected: 5,
      age: 600, // max lifespan reached while resting
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [nearbyFlower],
      bees: [bee, oldRestingBee],
      stepCount: 600, // Daylight (t = 30s)
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: true }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // Lifespan still expires while resting
    processExpiredLifespans(harness.ctx);
    expect(world.bees.has('bee-old')).toBe(false);
    expect(world.bees.has('bee-1')).toBe(true);

    // Day-complete bee arrives in daylight, deposits partial load (2), enters resting_in_hive
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.position).toEqual(hive.position);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.depositedNectarCredit).toBe(2);
    expect(bee.state).toBe('resting_in_hive');

    // Remains inactive through daylight, sunset, and pre-midnight darkness
    for (const step of [601, 1500, 1800, 2099]) {
      world.clock = computeSimulationClock(step, world.config);
      delegate.updateBeesAndInteractions(harness.ctx);
      expect(bee.state).toBe('resting_in_hive');
      expect(bee.position).toEqual(hive.position);
    }

    // Midnight (step 2100): survives (>= 3), counters & visit history reset, STAYS resting_in_hive
    world.clock = computeSimulationClock(2100, world.config);
    processDailyBoundary(harness.ctx, () => {});
    expect(world.bees.has('bee-1')).toBe(true);
    expect(bee.dailyNectarCollected).toBe(0);
    expect(bee.pollenMemory).toBeNull();
    expect(bee.visitedFlowerIdsToday.size).toBe(0);
    expect(bee.state).toBe('resting_in_hive');

    // Post-midnight darkness (step 2200): stays resting
    world.clock = computeSimulationClock(2200, world.config);
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.state).toBe('resting_in_hive');

    // Sunrise (step 2400): wakes to searching and can forage again
    world.clock = computeSimulationClock(2400, world.config);
    processSunrise(harness.ctx);
    expect(bee.state).toBe('searching');
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.state).toBe('travelling_to_flower');
    expect(bee.targetFlowerId).toBe(nearbyFlower.id);
  });

  it('day-complete bee still returning across midnight and arriving at/after sunrise deposits before foraging without losing the new day', () => {
    const hive = makeHive('hive-1', { position: { x: 20, z: 50 } });
    const nearbyFlower = makeFlower('f-near', { position: { x: 21, z: 50 } });
    const bee = makeBee('bee-late-complete', hive.id, {
      position: { x: 20.2, z: 50 }, // 2 steps away at 0.125 u/step
      state: 'returning_to_hive_for_night',
      carriedNectar: 3,
      dailyNectarCollected: 5,
    });
    const world = makeWorldState({
      hives: [hive],
      flowers: [nearbyFlower],
      bees: [bee],
      stepCount: 2100, // Exact midnight
    });
    const harness = makeMockStepContext({
      world,
      rng: createControlledRng({ defaultBool: false }),
    });
    const delegate = createEcologyStepDelegate(makeMockGenetics());

    // Midnight resets dailyNectarCollected to 0, but return-to-rest intent survives
    processDailyBoundary(harness.ctx, () => {});
    expect(bee.dailyNectarCollected).toBe(0);
    expect(bee.carriedNectar).toBe(3);
    expect(bee.state).toBe('returning_to_hive_for_night');

    // Sunrise (step 2400): releases previous day's rest intent -> returning_to_hive
    world.clock = computeSimulationClock(2400, world.config);
    processSunrise(harness.ctx);
    expect(bee.state).toBe('returning_to_hive');

    // Step 1 after sunrise: still returning (does NOT divert to nearbyFlower before depositing!)
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.state).toBe('returning_to_hive');
    expect(bee.targetFlowerId).toBeNull();
    expect(bee.carriedNectar).toBe(3);

    // Step 2 after sunrise: arrives, deposits full 3 carried load, and resumes 'searching' (NOT resting!)
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.position).toEqual(hive.position);
    expect(bee.carriedNectar).toBe(0);
    expect(bee.depositedNectarCredit).toBe(3);
    expect(bee.state).toBe('searching');

    // Step 3 after sunrise: forages normally on the new day
    delegate.updateBeesAndInteractions(harness.ctx);
    expect(bee.state).toBe('travelling_to_flower');
    expect(bee.targetFlowerId).toBe(nearbyFlower.id);
  });
});
