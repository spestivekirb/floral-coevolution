/**
 * Independent integration tests for INT-08 (Deterministic Execution),
 * INT-09 (Simulation Speed Independence), and INT-11 (Restart & Reproducibility)
 * (TEST_PLAN.md §11, DESIGN.md §2.4, §16, ARCHITECTURE.md §7.2–7.6).
 */
import { describe, expect, it } from 'vitest';
import {
  ContinuousInvariantMonitor,
  createRealEngine,
  findFirstCanonicalDifference,
  formatViolations,
  toCanonicalState,
} from '../fixtures/index.ts';

describe('INT-08 — Deterministic Execution', () => {
  it('produces bit-for-bit identical canonical biological state and statistics across twin seeded runs', () => {
    const engineA = createRealEngine({ seed: 'int-08-alpha' });
    const engineB = createRealEngine({ seed: 'int-08-alpha' });
    const engineDifferent = createRealEngine({ seed: 'int-08-beta' });

    // 3 full simulated days = 7,200 steps
    const steps = 2400 * 3;
    engineA.stepMany(steps);
    engineB.stepMany(steps);
    engineDifferent.stepMany(steps);

    const stateA = toCanonicalState(engineA.getSnapshot(), engineA.getStatisticsHistory());
    const stateB = toCanonicalState(engineB.getSnapshot(), engineB.getStatisticsHistory());
    const stateDiff = toCanonicalState(
      engineDifferent.getSnapshot(),
      engineDifferent.getStatisticsHistory(),
    );

    expect(findFirstCanonicalDifference(stateA, stateB)).toBeNull();
    expect(findFirstCanonicalDifference(stateA, stateDiff)).not.toBeNull();
    expect(engineA.getStatisticsHistory()).toHaveLength(4); // Day 0, 1, 2, 3
  });
});

describe('INT-09 — Simulation Speed Independence', () => {
  it('produces identical biological outcomes regardless of speed-batch stepping schedule for equal step counts', () => {
    const totalSteps = 2400 * 2; // 2 full days = 4,800 steps
    const seed = 'int-09-speed-independence';

    // Schedule 1: 1x single-step execution
    const run1x = createRealEngine({ seed });
    for (let i = 0; i < totalSteps; i += 1) {
      run1x.step();
    }

    // Schedule 2: 10x chunks (stepMany(10))
    const run10x = createRealEngine({ seed });
    for (let i = 0; i < totalSteps; i += 10) {
      run10x.stepMany(10);
    }

    // Schedule 3: 100x chunks (stepMany(100))
    const run100x = createRealEngine({ seed });
    for (let i = 0; i < totalSteps; i += 100) {
      run100x.stepMany(100);
    }

    // Schedule 4: mixed speed changes mid-run across all supported multipliers
    const runMixed = createRealEngine({ seed });
    const speedBatchPattern = [1, 2, 5, 10, 25, 50, 100];
    let executed = 0;
    let idx = 0;
    while (executed < totalSteps) {
      const batch = Math.min(speedBatchPattern[idx % speedBatchPattern.length]!, totalSteps - executed);
      runMixed.stepMany(batch);
      executed += batch;
      idx += 1;
    }

    const baseline = toCanonicalState(run1x.getSnapshot(), run1x.getStatisticsHistory());
    expect(
      findFirstCanonicalDifference(
        baseline,
        toCanonicalState(run10x.getSnapshot(), run10x.getStatisticsHistory()),
      ),
    ).toBeNull();
    expect(
      findFirstCanonicalDifference(
        baseline,
        toCanonicalState(run100x.getSnapshot(), run100x.getStatisticsHistory()),
      ),
    ).toBeNull();
    expect(
      findFirstCanonicalDifference(
        baseline,
        toCanonicalState(runMixed.getSnapshot(), runMixed.getStatisticsHistory()),
      ),
    ).toBeNull();
  });
});

describe('INT-11 — Restart and Reproducibility', () => {
  it('clears state and history, reproduces the original seed bit-for-bit without leakage, and supports restarting with a new seed', () => {
    const engine = createRealEngine({ seed: 'int-11-restart' });
    const monitor = new ContinuousInvariantMonitor();

    const day0Initial = toCanonicalState(engine.getSnapshot(), engine.getStatisticsHistory());
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);

    // Run 2 days and snapshot Run 1 Day 2
    engine.stepMany(2400 * 2);
    const day2Run1 = toCanonicalState(engine.getSnapshot(), engine.getStatisticsHistory());
    expect(engine.getStatisticsHistory()).toHaveLength(3);

    // Run 1 more day to further mutate world state & entity counters
    engine.stepMany(2400);
    expect(engine.getStatisticsHistory()).toHaveLength(4);

    // Restart with the SAME seed
    engine.reset();
    monitor.reset();

    const day0AfterReset = toCanonicalState(engine.getSnapshot(), engine.getStatisticsHistory());
    expect(engine.getStatisticsHistory()).toHaveLength(1);
    expect(engine.getSnapshot().clock.stepCount).toBe(0);
    expect(findFirstCanonicalDifference(day0Initial, day0AfterReset)).toBeNull();

    // Advance 2 days again -> must match Run 1 Day 2 bit-for-bit (zero leakage)
    engine.stepMany(2400 * 2);
    const day2Run2 = toCanonicalState(engine.getSnapshot(), engine.getStatisticsHistory());
    expect(findFirstCanonicalDifference(day2Run1, day2Run2)).toBeNull();
    expect(
      monitor.check(engine.getSnapshot(), engine.getStatisticsHistory()),
      formatViolations(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())),
    ).toEqual([]);

    // Restart with a NEW seed -> fresh distinct world & cleared history
    engine.reset({ seed: 'int-11-fresh-seed' });
    monitor.reset();
    expect(engine.getStatisticsHistory()).toHaveLength(1);
    expect(engine.getSnapshot().seed).toBe('int-11-fresh-seed');
    expect(engine.getSnapshot().flowers.size).toBe(60);
    expect(engine.getSnapshot().bees.size).toBe(45);
    expect(
      findFirstCanonicalDifference(
        day0Initial,
        toCanonicalState(engine.getSnapshot(), engine.getStatisticsHistory()),
      ),
    ).not.toBeNull();
    expect(monitor.check(engine.getSnapshot(), engine.getStatisticsHistory())).toEqual([]);
  });
});
