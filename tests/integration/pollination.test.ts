/**
 * Independent integration tests for INT-02 (Complete Flower Reproduction Cycle)
 * and INT-07 (Crowded Flower Reproduction) (TEST_PLAN.md §11, DESIGN.md §8).
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createConstantRng,
  createRealEngine,
  flowerGenomeViolations,
  formatViolations,
  makeBeeGenome,
  makeFlowerGenome,
} from '../fixtures/index.ts';

describe('INT-02 — Complete Flower Reproduction Cycle', () => {
  it('transfers pollen from donor to distinct receiver, creates budget-valid blended offspring in valid space, and updates statistics', () => {
    // Bee with bodyWidth=5 matching both flowers' corollaWidth=5 (widthCompat=1.0), selectivity=0
    const beeGenome = makeBeeGenome({
      preferredColor: { r: 128, g: 128, b: 128 },
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

    // Donor: pure red, pollenProduction=1 (RI=0), petalSize=4, depth=5, width=5, nectar=3 (4+5+5+6=20)
    const donorGenome = makeFlowerGenome({
      color: { r: 255, g: 0, b: 0 },
      petalSize: 4,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 3,
      reproductiveInvestment: 0,
    });

    // Receiver: pure blue, RI=1 (pollenProduction=0), petalSize=8, depth=5, width=5, nectar=1 (8+5+5+2=20)
    const receiverGenome = makeFlowerGenome({
      color: { r: 0, g: 0, b: 255 },
      petalSize: 8,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 1,
      reproductiveInvestment: 1,
    });

    let donorId = '';
    let receiverId = '';
    let beeId = '';

    const engine = createRealEngine({
      seed: 'int-02-pollination',
      // Constant RNG 0.35:
      // - nectar extraction P=1 -> succeeds
      // - pollen pickup on donor: pollenProduction(1) * widthCompat(1) = 1.0 -> succeeds
      // - pollination on receiver: geneticCompat(~0.3854) * RI(1) * widthCompat(1) = 0.3854 > 0.35 -> succeeds!
      // - physical mutation at 0.35 (in [0.2, 0.7) -> 1-pt), non-budgeted mutation at 0.35 >= 0.2 -> NO RGB mutation!
      // - crossover alpha = 0.35 blends donor (255,0,0) and receiver (0,0,255) -> RGB(89, 0, 166)!
      createRng: () => createConstantRng(0.35),
      setupWorld: (_world, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 10, z: 10 },
            founderGenome: beeGenome,
          }),
        );

        donorId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: donorId,
            genome: donorGenome,
            position: { x: 50, z: 50 },
          }),
        );

        receiverId = h.nextId('flower');
        const receiver = h.createFlower({
          id: receiverId,
          genome: receiverGenome,
          position: { x: 55, z: 50 },
        });
        // Also test ECO-45: depleted receiving flower MUST still be pollinated!
        receiver.remainingNectarVisits = 0;
        h.addFlower(receiver);

        beeId = h.nextId('bee');
        const bee = h.createBee({
          id: beeId,
          hiveId,
          genome: beeGenome,
          // Start bee already handling donor so donor is guaranteed to be visited first
          position: { x: 50, z: 50 },
        });
        bee.state = 'handling_flower';
        bee.targetFlowerId = donorId;
        bee.handlingRemaining = 0.05; // finishes on step 1
        h.addBee(bee);
      },
    });

    const monitor = new ContinuousInvariantMonitor();

    // Step 1: finishes donor visit -> picks up pollen from donor
    engine.step();
    const afterDonor = engine.getSnapshot();
    const beeAfterDonor = afterDonor.bees.get(beeId)!;
    expect(beeAfterDonor.pollenMemory).not.toBeNull();
    expect(beeAfterDonor.pollenMemory?.flowerId).toBe(donorId);
    expect(beeAfterDonor.pollenMemory?.hasPollen).toBe(true);
    expect(beeAfterDonor.lastVisitedFlowerId).toBe(donorId);
    expect(afterDonor.flowers.size).toBe(2);

    // Step until bee travels to receiver, handles it, and produces offspring
    let offspringStep = -1;
    for (let s = 2; s <= 400; s += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      const violations = monitor.check(snap, engine.getStatisticsHistory());
      expect(violations, formatViolations(violations)).toEqual([]);
      if (snap.flowers.size === 3) {
        offspringStep = s;
        break;
      }
    }

    expect(offspringStep).toBeGreaterThan(1);
    const snap = engine.getSnapshot();
    const receiver = snap.flowers.get(receiverId)!;
    expect(receiver.offspringCount).toBe(1);
    expect(snap.dailyEvents.successfulPollinations).toBe(1);
    expect(snap.dailyEvents.flowerBirths).toBe(1);

    // Locate the newly spawned offspring
    const offspring = Array.from(snap.flowers.values()).find(
      (f) => f.id !== donorId && f.id !== receiverId,
    );
    expect(offspring).toBeDefined();
    if (!offspring) return;

    // Verify independent budget & bounds compliance
    expect(flowerGenomeViolations(offspring.genome)).toEqual([]);

    // Verify BOTH parental genomes contributed (donor red + receiver blue -> purple blend)
    expect(offspring.genome.color.r).toBeGreaterThan(0);
    expect(offspring.genome.color.r).toBeLessThan(255);
    expect(offspring.genome.color.b).toBeGreaterThan(0);
    expect(offspring.genome.color.b).toBeLessThan(255);
    expect(offspring.genome.color.g).toBe(0);

    // Verify offspring spawned within maxSeedDispersalRadius (5 units) of RECEIVING flower
    const distFromReceiver = Math.hypot(
      offspring.position.x - receiver.position.x,
      offspring.position.z - receiver.position.z,
    );
    expect(distFromReceiver).toBeLessThanOrEqual(5 + 1e-6);

    // Confirm daily statistics capture the birth and pollination at day boundary
    const stepsToDayBoundary = 2400 - snap.clock.stepCount;
    engine.stepMany(stepsToDayBoundary);
    const day1Stats = engine.getStatisticsHistory()[1]!;
    expect(day1Stats.events.successfulPollinations).toBeGreaterThanOrEqual(1);
    expect(day1Stats.events.flowerBirths).toBeGreaterThanOrEqual(1);
  });
});

describe('INT-07 — Crowded Flower Reproduction', () => {
  it('cancels reproduction without queueing or invalid placement when surrounding space is densely occupied', () => {
    const beeGenome = makeBeeGenome({
      preferredColor: { r: 200, g: 200, b: 50 },
      colorSelectivity: 0,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

    // Large petalSize=10 flowers (radius = 2.0, diameter = 4.0)
    // Minimum spacing between two petalSize=10 flowers = 2.0 + 2.0 + 0.1 = 4.1 units.
    // Pack a tight ring of 6 petalSize=10 flowers at radius 4.2 around receiver (50, 50)
    // AND set maxSeedDispersalRadius=4.0 (valid positive config override) or pack 2 rings so NO valid spot fits!
    // Here we use default maxSeedDispersalRadius = 5.0 and pack 6 petalSize=10 blockers at r=4.15 around (50, 50),
    // plus a second ring at r=6.8 (blocks outer edge of radius-5 circle) and give both parents petalSize=10 so
    // offspring petalSize >= 9 (radius >= 1.8) cannot fit anywhere within 5.0 units!
    const largeFlowerGenome = makeFlowerGenome({
      color: { r: 200, g: 200, b: 50 },
      petalSize: 10,
      corollaDepth: 3,
      corollaWidth: 5,
      nectarProduction: 1,
      reproductiveInvestment: 1,
    });

    let receiverId = '';
    let beeId = '';

    const engine = createRealEngine({
      seed: 'int-07-crowded',
      // 0.05 -> pollination roll succeeds, physical mutation 0-pt (0.05 < 0.2) keeps offspring petalSize=10!
      createRng: () => createConstantRng(0.05),
      setupWorld: (_world, h) => {
        const hiveId = h.nextId('hive');
        h.addHive(
          h.createHive({
            id: hiveId,
            position: { x: 10, z: 10 },
            founderGenome: beeGenome,
          }),
        );

        receiverId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: receiverId,
            genome: largeFlowerGenome,
            position: { x: 50, z: 50 },
          }),
        );

        // 6 huge petalSize=10 flowers ringing (50, 50) at distance 4.2 (valid non-overlapping: 4.2 > 4.1)
        // Each covers an exclusion disc of radius 4.1 around its centre, completely sealing the annulus [4.1, 5.0]!
        for (let i = 0; i < 6; i += 1) {
          const angle = (i * Math.PI * 2) / 6;
          h.addFlower(
            h.createFlower({
              id: h.nextId('flower'),
              genome: largeFlowerGenome,
              position: {
                x: 50 + Math.cos(angle) * 4.2,
                z: 50 + Math.sin(angle) * 4.2,
              },
            }),
          );
        }

        beeId = h.nextId('bee');
        const bee = h.createBee({
          id: beeId,
          hiveId,
          genome: beeGenome,
          position: { x: 50, z: 50 },
        });
        // Give bee pollen from a distinct donor flower ID
        bee.pollenMemory = {
          flowerId: 'external-donor-flower',
          flowerGenome: largeFlowerGenome,
          hasPollen: true,
        };
        bee.state = 'handling_flower';
        bee.targetFlowerId = receiverId;
        bee.handlingRemaining = 0.05;
        h.addBee(bee);
      },
    });

    const monitor = new ContinuousInvariantMonitor();
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
    expect(engine.getSnapshot().flowers.size).toBe(7);

    // Step 1: handling finishes -> pollination probability succeeds -> placement impossible -> cancelled!
    const t0 = performance.now();
    engine.step();
    const elapsedMs = performance.now() - t0;

    const snapAfter = engine.getSnapshot();
    expect(elapsedMs).toBeLessThan(200);
    expect(snapAfter.flowers.size).toBe(7);
    expect(snapAfter.dailyEvents.flowerReproductionSpaceFailures).toBe(1);
    expect(snapAfter.dailyEvents.flowerBirths).toBe(0);
    expect(snapAfter.dailyEvents.successfulPollinations).toBe(0);
    expect(snapAfter.flowers.get(receiverId)!.offspringCount).toBe(0);
    expect(monitor.check(snapAfter, engine.getStatisticsHistory())).toEqual([]);

    // Run 50 more steps to prove blocked reproduction is NEVER queued or deferred
    // (bee has RI=1 flowers -> pollenProduction=0 so no new pollen pickups occur)
    engine.stepMany(50);
    const snapLater = engine.getSnapshot();
    expect(snapLater.flowers.size).toBe(7);
    expect(snapLater.dailyEvents.flowerBirths).toBe(0);
    expect(monitor.check(snapLater, engine.getStatisticsHistory())).toEqual([]);
  });
});
