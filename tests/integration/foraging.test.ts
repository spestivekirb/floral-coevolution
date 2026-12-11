/**
 * Independent integration tests for INT-01: Complete Foraging Cycle
 * (TEST_PLAN.md §11, DESIGN.md §6–§7).
 *
 * Uses the real production engine, genetics, behaviour FSM, ecology, and
 * analytics subsystems with zero mocked biological logic.
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createRealEngine,
  createScriptedRng,
  formatViolations,
  makeBeeGenome,
  makeFlowerGenome,
} from '../fixtures/index.ts';

describe('INT-01 — Complete Foraging Cycle', () => {
  it('detects, travels, handles, extracts nectar, reaches threshold, returns without diverting, deposits, updates credit, and resumes foraging', () => {
    const red = { r: 240, g: 30, b: 30 };

    // Bee genome: 5+5+5+5 = 20; detectionRadius=5 -> 16.11 units, speed=5 -> 0.8333 u/s
    const beeGenome = makeBeeGenome({
      preferredColor: red,
      colorSelectivity: 0.5,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    });

        // Flower genome: 6 + 5 + 5 + 2*2 = 20 -> nectarProduction=2, depthCompat=1, widthCompat=1 -> P(extract)=1.0
    // With 2 carry-over nectar (dailyNectarCollected=0), two visits yield 2+2=4 daily (<5 rest target)
    // and 2+2+2=6 carried (>=5 return threshold), testing ordinary daytime deposit-and-resume under V2 §6.9!
    const flowerGenome = makeFlowerGenome({
      color: red,
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.5,
    });

    let hiveId = '';
    let beeId = '';
    let flowerAId = '';
    let flowerBId = '';
    let distractorId = '';

    const engine = createRealEngine({
      seed: 'int-01-foraging',
      // Deterministic RNG: pick index 0 when multiple eligible flowers exist, fail 50% bee reproduction so we can observe exact credit=1 & no extra bee noise
      createRng: () =>
        createScriptedRng({
          seed: 'int-01-foraging',
          nextValues: [0.01, 0.99], // weightedPick chooses flowerA first; later rolls mostly fail
          boolValues: [false, false, false, false, false],
          onExhausted: 'fallback',
        }),
      setupWorld: (_world, h) => {
        hiveId = h.nextId('hive');
        const hive = h.createHive({
          id: hiveId,
          position: { x: 20, z: 50 },
          founderGenome: beeGenome,
        });
        h.addHive(hive);

        // Flower A near bee start (distance 2.0 from bee at x=30)
        flowerAId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: flowerAId,
            genome: flowerGenome,
            position: { x: 32, z: 50 },
          }),
        );

        // Flower B near flower A (distance 3.0 from flower A)
        flowerBId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: flowerBId,
            genome: flowerGenome,
            position: { x: 35, z: 50 },
          }),
        );

        // Distractor flower directly between Flower B and Hive (at x=27, z=50)
        // Must NOT be visited while returning_to_hive!
        distractorId = h.nextId('flower');
        h.addFlower(
          h.createFlower({
            id: distractorId,
            genome: flowerGenome,
            position: { x: 27, z: 50 },
          }),
        );

        beeId = h.nextId('bee');
        const bee = h.createBee({
          id: beeId,
          hiveId,
          genome: beeGenome,
          position: { x: 30, z: 50 },
        });
        // Carry-over nectar from a prior biological day so carried hits 6 (>=5) while daily is 4 (<5 rest target)
        bee.carriedNectar = 2;
        bee.dailyNectarCollected = 0;
        bee.lifetimeNectarCollected = 2;
        h.addBee(bee);
      },
    });

    const monitor = new ContinuousInvariantMonitor();
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);

    const observedStates: string[] = [];
    let firstExtractionStep = -1;
    let enteredReturningStep = -1;
    let depositedStep = -1;
    let resumedForagingAfterDeposit = false;
    let maxCarriedBeforeDeposit = 0;

    // Step up to 800 steps (40 simulated seconds — plenty for full 2-flower + hive return cycle)
    for (let s = 1; s <= 800; s += 1) {
      engine.step();
      const snap = engine.getSnapshot();
      const bee = snap.bees.get(beeId);
      expect(bee).toBeDefined();
      if (!bee) break;

      if (observedStates[observedStates.length - 1] !== bee.state) {
        observedStates.push(bee.state);
      }
      if (bee.carriedNectar > maxCarriedBeforeDeposit) {
        maxCarriedBeforeDeposit = bee.carriedNectar;
      }

      if (firstExtractionStep === -1 && bee.carriedNectar === 4) {
        firstExtractionStep = s;
        // After first extraction (carried 4 < 5, daily 2 < 5), bee must continue foraging (searching), not return to hive.
        expect(bee.state).toBe('searching');
        expect(bee.dailyNectarCollected).toBe(2);
        expect(bee.lifetimeNectarCollected).toBe(4);
      }

      if (enteredReturningStep === -1 && bee.state === 'returning_to_hive') {
        enteredReturningStep = s;
        // Carried nectar must have reached/exceeded threshold 5 (2 carry-over + 2 + 2 = 6 retained!) while daily=4 < 5
        expect(bee.carriedNectar).toBe(6);
        expect(bee.dailyNectarCollected).toBe(4);
      }

      // While returning to hive, bee must NEVER divert to distractor or any flower
      if (enteredReturningStep !== -1 && depositedStep === -1) {
        if (bee.state === 'returning_to_hive') {
          expect(bee.targetFlowerId).toBeNull();
        }
        const hive = snap.hives.get(hiveId)!;
        if (hive.totalDepositedNectar > 0) {
          depositedStep = s;
          expect(hive.totalDepositedNectar).toBe(6);
          expect(bee.carriedNectar).toBe(0);
          // 6 deposited -> 1 reproduction attempt consumes 5 credit -> 1 credit remaining
          expect(bee.depositedNectarCredit).toBe(1);
          expect(bee.state).toBe('searching');
        }
      } else if (depositedStep !== -1 && s > depositedStep) {
        if (bee.state === 'travelling_to_flower' || bee.state === 'handling_flower') {
          resumedForagingAfterDeposit = true;
          break;
        }
      }

      if (s % 25 === 0) {
        const violations = monitor.check(snap, engine.getStatisticsHistory());
        expect(violations, formatViolations(violations)).toEqual([]);
      }
    }

    expect(firstExtractionStep).toBeGreaterThan(0);
    expect(enteredReturningStep).toBeGreaterThan(firstExtractionStep);
    expect(depositedStep).toBeGreaterThan(enteredReturningStep);
    expect(maxCarriedBeforeDeposit).toBe(6);
    expect(resumedForagingAfterDeposit).toBe(true);

    // Verify full expected behavioural progression occurred
    expect(observedStates).toContain('travelling_to_flower');
    expect(observedStates).toContain('handling_flower');
    expect(observedStates).toContain('searching');
    expect(observedStates).toContain('returning_to_hive');

    // Distractor flower positioned along the return corridor was never touched during return
    const snapEnd = engine.getSnapshot();
    const distractor = snapEnd.flowers.get(distractorId)!;
    // Before deposit it had 4 visits; even after resuming foraging it cannot exceed 4
    expect(distractor.remainingNectarVisits).toBeLessThanOrEqual(4);
    expect(snapEnd.dailyEvents.successfulNectarExtractions).toBeGreaterThanOrEqual(2);
    expect(snapEnd.dailyEvents.totalNectarCollected).toBeGreaterThanOrEqual(4);

    const finalViolations = monitor.check(snapEnd, engine.getStatisticsHistory());
    expect(finalViolations, formatViolations(finalViolations)).toEqual([]);
  });
});
