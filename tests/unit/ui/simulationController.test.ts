import { describe, expect, it, vi } from 'vitest';
import {
  SimulationController,
  type SimulationRendererAdapter,
} from '../../../src/app/simulationController.ts';
import type { SimulationSpeed } from '../../../src/shared/types.ts';
import { createSimulationEngine } from '../../../src/simulation/core/index.ts';

function createMockRenderer(): SimulationRendererAdapter & {
  syncCalls: number;
  renderCalls: number;
  resetCalls: number;
  disposeCalls: number;
  selectedHistory: Array<unknown>;
} {
  return {
    syncCalls: 0,
    renderCalls: 0,
    resetCalls: 0,
    disposeCalls: 0,
    selectedHistory: [],
    sync() {
      this.syncCalls += 1;
    },
    setSelectedEntity(selection) {
      this.selectedHistory.push(selection);
    },
    render() {
      this.renderCalls += 1;
    },
    reset() {
      this.resetCalls += 1;
    },
    dispose() {
      this.disposeCalls += 1;
    },
  };
}

describe('Default production engine wiring', () => {
  it('wires production genetics, ecology, and analytics by default in createSimulationEngine()', () => {
    const engine = createSimulationEngine(undefined, { seed: 42 });
    const initial = engine.getSnapshot();
    expect(initial.flowers.size).toBe(60);
    expect(initial.bees.size).toBe(45);
    expect(initial.hives.size).toBe(3);
    expect(engine.getStatisticsHistory()).toHaveLength(1);
    expect(engine.getStatisticsHistory()[0]?.day).toBe(0);

    // Advance one full simulated day (2400 steps) and confirm real ecology + Day 1 snapshot
    engine.stepMany(2400);
    const history = engine.getStatisticsHistory();
    expect(history).toHaveLength(2);
    expect(history[1]?.day).toBe(1);
    expect(history[1]?.events.totalNectarCollected).toBeGreaterThan(0);
  });

  it('advances nextEntityNumericId past custom numeric IDs added in setupWorld (VAL-OBS-01)', () => {
    const engine = createSimulationEngine(
      {
        setupWorld(world, helpers) {
          const hive = helpers.createHive({
            id: 'hive-10',
            position: { x: 50, z: 50 },
            founderGenome: {
              preferredColor: { r: 255, g: 0, b: 0 },
              colorSelectivity: 0.5,
              proboscisLength: 5,
              bodyWidth: 5,
              flightSpeed: 5,
              detectionRadius: 5,
            },
          });
          helpers.addHive(hive);
          expect(world.nextEntityNumericId).toBe(11);
          expect(helpers.nextId('bee')).toBe('bee-11');
        },
      },
      { seed: 7 },
    );

    expect(engine.getHiveById('hive-10')).not.toBeNull();
  });
});

describe('SimulationController (UI-01..UI-10, UI-20)', () => {
  it('executes exact fixed-timestep steps proportional to speed without altering fixedTimestep (UI-04, UI-05)', () => {
    let clockMs = 0;
    const controller = new SimulationController({
      initialSeed: 101,
      initialRunning: true,
      initialSpeed: 1,
      maxStepBudgetMs: 1000,
      now: () => clockMs,
    });

    const fixedTimestep = controller.engine.getConfig().time.fixedTimestep;
    expect(fixedTimestep).toBe(0.05);

    // First frame establishes baseline timestamp (0 steps)
    expect(controller.tickFrame(1000)).toBe(0);

    // 50ms at 1x = 0.05s = 1 step
    expect(controller.tickFrame(1050)).toBe(1);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(1);

    // Test every supported speed multiplier
    const speeds: readonly SimulationSpeed[] = [1, 2, 5, 10, 25, 50, 100];
    let ts = 1050;
    for (const speed of speeds) {
      controller.setSpeed(speed);
      const beforeSteps = controller.engine.getSnapshot().clock.stepCount;
      ts += 50; // 0.05s real time -> exactly `speed` fixed steps
      const executed = controller.tickFrame(ts);
      expect(executed).toBe(speed);
      expect(controller.engine.getSnapshot().clock.stepCount).toBe(
        beforeSteps + speed,
      );
      expect(controller.engine.getConfig().time.fixedTimestep).toBe(0.05);
    }

    controller.dispose();
  });

  it('pauses biological progression while continuing to render camera frames, and resumes cleanly (UI-01..UI-03)', () => {
    const renderer = createMockRenderer();
    const controller = new SimulationController({
      initialSeed: 202,
      initialRunning: true,
      initialSpeed: 2,
      maxStepBudgetMs: 1000,
    });
    controller.attachRenderer(renderer);

    controller.tickFrame(0);
    controller.tickFrame(50); // 0.05s * 2x = 2 steps
    const pausedStep = controller.engine.getSnapshot().clock.stepCount;
    expect(pausedStep).toBe(2);

    controller.pause();
    expect(controller.getUiState().isRunning).toBe(false);

    const rendersBefore = renderer.renderCalls;
    expect(controller.tickFrame(100)).toBe(0);
    expect(controller.tickFrame(150)).toBe(0);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(pausedStep);
    expect(renderer.renderCalls).toBe(rendersBefore + 2);

    controller.play();
    expect(controller.getUiState().isRunning).toBe(true);
    // First frame after resume re-anchors timestamp
    expect(controller.tickFrame(200)).toBe(0);
    expect(controller.tickFrame(250)).toBe(2);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(pausedStep + 2);

    controller.dispose();
  });

  it('restarts cleanly with same seed or new seed, clearing stale selection and resetting renderer (UI-06..UI-08, UI-20)', () => {
    const renderer = createMockRenderer();
    const controller = new SimulationController({
      initialSeed: 303,
      initialRunning: true,
      initialSpeed: 10,
      maxStepBudgetMs: 1000,
      generateRandomSeed: () => 999,
    });
    controller.attachRenderer(renderer);

    const initialFlowerIds = Array.from(
      controller.engine.getSnapshot().flowers.keys(),
    );
    const firstFlowerId = initialFlowerIds[0] ?? 'flower-1';

    controller.selectEntity({ kind: 'flower', id: firstFlowerId });
    expect(controller.getUiState().selectedEntity).toEqual({
      kind: 'flower',
      id: firstFlowerId,
    });

    controller.tickFrame(0);
    controller.tickFrame(100);
    expect(controller.engine.getSnapshot().clock.stepCount).toBeGreaterThan(0);

    // Restart with same seed
    controller.restartSameSeed();
    expect(controller.getUiState().selectedEntity).toBeNull();
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(0);
    expect(controller.engine.getSnapshot().seed).toBe(303);
    expect(Array.from(controller.engine.getSnapshot().flowers.keys())).toEqual(
      initialFlowerIds,
    );
    expect(renderer.resetCalls).toBe(1);

    // Restart with new random seed
    controller.selectEntity({ kind: 'flower', id: firstFlowerId });
    controller.restartNewSeed();
    expect(controller.getUiState().selectedEntity).toBeNull();
    expect(controller.engine.getSnapshot().seed).toBe(999);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(0);
    expect(renderer.resetCalls).toBe(2);

    controller.dispose();
  });

  it('prevents duplicate animation loops on repeated startLoop calls and cancels cleanly on dispose (UI-10)', () => {
    let nextHandle = 1;
    const activeHandles = new Set<number>();
    const requestFrame = vi.fn(() => {
      const handle = nextHandle;
      nextHandle += 1;
      activeHandles.add(handle);
      return handle;
    });
    const cancelFrame = vi.fn((handle: number) => {
      activeHandles.delete(handle);
    });

    const controller = new SimulationController({
      initialSeed: 404,
      requestFrame,
      cancelFrame,
    });

    controller.startLoop();
    controller.startLoop();
    controller.startLoop();

    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(activeHandles.size).toBe(1);
    expect(controller.isLoopActive()).toBe(true);

    controller.dispose();
    expect(cancelFrame).toHaveBeenCalledTimes(1);
    expect(activeHandles.size).toBe(0);
    expect(controller.isLoopActive()).toBe(false);
  });

  it('throttles periodic UI notifications while emitting immediate updates on user commands', () => {
    const listener = vi.fn();
    const controller = new SimulationController({
      initialSeed: 505,
      initialRunning: true,
      initialSpeed: 1,
      uiRefreshIntervalMs: 125,
      maxStepBudgetMs: 1000,
    });
    controller.subscribe(listener);

    controller.tickFrame(0);
    controller.tickFrame(50); // notifies (first update after -Infinity)
    expect(listener).toHaveBeenCalledTimes(1);

    // Within 125ms throttle window -> should not notify
    controller.tickFrame(100);
    expect(listener).toHaveBeenCalledTimes(1);

    // Past 125ms throttle window (175 - 50 >= 125) -> notifies
    controller.tickFrame(175);
    expect(listener).toHaveBeenCalledTimes(2);

    // User command notifies immediately
    controller.setSpeed(5);
    expect(listener).toHaveBeenCalledTimes(3);

    controller.dispose();
  });
});
