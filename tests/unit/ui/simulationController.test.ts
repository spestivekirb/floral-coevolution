import { describe, expect, it, vi } from 'vitest';
import {
  SimulationController,
  type SimulationRendererAdapter,
} from '../../../src/app/simulationController.ts';
import type { CameraMode } from '../../../src/rendering/index.ts';
import type { SimulationSpeed } from '../../../src/shared/types.ts';
import { createSimulationEngine } from '../../../src/simulation/core/index.ts';

function createMockRenderer(): SimulationRendererAdapter & {
  syncCalls: number;
  renderCalls: number;
  renderDeltas: Array<number | undefined>;
  resetCalls: number;
  disposeCalls: number;
  cameraMode: CameraMode;
  cameraModeHistory: CameraMode[];
  selectedHistory: Array<unknown>;
} {
  return {
    syncCalls: 0,
    renderCalls: 0,
    renderDeltas: [],
    resetCalls: 0,
    disposeCalls: 0,
    cameraMode: 'free',
    cameraModeHistory: [],
    selectedHistory: [],
    sync() {
      this.syncCalls += 1;
    },
    setSelectedEntity(selection) {
      this.selectedHistory.push(selection);
    },
    getCameraMode() {
      return this.cameraMode;
    },
    setCameraMode(mode) {
      this.cameraMode = mode;
      this.cameraModeHistory.push(mode);
    },
    render(deltaSeconds?: number) {
      this.renderCalls += 1;
      this.renderDeltas.push(deltaSeconds);
    },
    reset() {
      this.resetCalls += 1;
      if (this.cameraMode === 'follow') {
        this.cameraMode = 'free';
      }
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

  it('coordinates camera mode bidirectionally with renderer and passes render dt while paused (V2-CAM-05)', () => {
    const renderer = createMockRenderer();
    const listener = vi.fn();
    const controller = new SimulationController({
      initialSeed: 606,
      initialRunning: false,
      initialSpeed: 1,
    });
    controller.attachRenderer(renderer);
    controller.subscribe(listener);

    expect(controller.getUiState().cameraMode).toBe('free');
    const stepBefore = controller.engine.getSnapshot().clock.stepCount;

    // UI -> Renderer
    controller.setCameraMode('overhead');
    expect(renderer.cameraMode).toBe('overhead');
    expect(controller.getUiState().cameraMode).toBe('overhead');
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(stepBefore);
    expect(listener).toHaveBeenCalledTimes(1);

    // Renderer shortcut -> UI
    renderer.cameraMode = 'follow';
    controller.handleCameraModeChange('follow');
    expect(controller.getUiState().cameraMode).toBe('follow');
    expect(listener).toHaveBeenCalledTimes(2);

    // Render dt continues to be passed while paused
    controller.tickFrame(1000);
    controller.tickFrame(1050);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(stepBefore);
    expect(renderer.renderDeltas.at(-1)).toBeCloseTo(0.05, 6);

    // Restart syncs renderer camera mode (follow exits to free on reset)
    controller.restartSameSeed();
    expect(controller.getUiState().cameraMode).toBe('free');

    controller.dispose();
  });

  it('applies validated independent population caps while running or paused without killing or restarting, and preserves them on restart (V2 §20.4)', () => {
    const renderer = createMockRenderer();
    const listener = vi.fn();
    const controller = new SimulationController({
      initialSeed: 707,
      initialRunning: false,
      initialSpeed: 1,
      generateRandomSeed: () => 808,
    });
    controller.attachRenderer(renderer);
    controller.subscribe(listener);

    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 2000,
      maxBees: 2000,
    });
    expect(controller.getUiState().snapshot.flowers.size).toBe(60);
    expect(controller.getUiState().snapshot.bees.size).toBe(45);

    // Advance a few steps while running
    controller.play();
    controller.tickFrame(0);
    controller.tickFrame(50);
    const stepsAfterRun = controller.engine.getSnapshot().clock.stepCount;
    expect(stepsAfterRun).toBe(1);

    // Lower flower cap below live population while running: no kills, no restart, bees unchanged
    expect(controller.setPopulationCaps({ maxFlowers: 10 })).toBe(true);
    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 10,
      maxBees: 2000,
    });
    expect(controller.getUiState().snapshot.config.population.maxFlowers).toBe(10);
    expect(controller.getUiState().snapshot.flowers.size).toBe(60);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(stepsAfterRun);

    // Pause and lower bee cap below live population: works while paused, no kills, no restart
    controller.pause();
    const notificationsBeforeInvalid = listener.mock.calls.length;
    expect(controller.setPopulationCaps({ maxBees: 7 })).toBe(true);
    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 10,
      maxBees: 7,
    });
    expect(controller.getUiState().snapshot.bees.size).toBe(45);
    expect(controller.engine.getSnapshot().clock.stepCount).toBe(stepsAfterRun);
    expect(listener.mock.calls.length).toBe(notificationsBeforeInvalid + 1);

    // Invalid cap values rejected without mutating active caps
    const invalidInputs = [
      { maxFlowers: 0 },
      { maxFlowers: -5 },
      { maxFlowers: 2001 },
      { maxFlowers: 12.5 },
      { maxFlowers: Number.NaN },
      { maxBees: 0 },
      { maxBees: 2001 },
      { maxBees: Number.POSITIVE_INFINITY },
    ];
    const notificationsAfterValid = listener.mock.calls.length;
    for (const invalid of invalidInputs) {
      expect(controller.setPopulationCaps(invalid)).toBe(false);
    }
    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 10,
      maxBees: 7,
    });
    expect(listener.mock.calls.length).toBe(notificationsAfterValid);

    // Restart preserves active cap values and caps initial populations
    controller.restartSameSeed();
    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 10,
      maxBees: 7,
    });
    expect(controller.getUiState().snapshot.flowers.size).toBe(10);
    expect(controller.getUiState().snapshot.bees.size).toBe(7);

    controller.restartNewSeed();
    expect(controller.getUiState().populationCaps).toEqual({
      maxFlowers: 10,
      maxBees: 7,
    });
    expect(controller.getUiState().snapshot.flowers.size).toBe(10);
    expect(controller.getUiState().snapshot.bees.size).toBe(7);

    controller.dispose();
  });

  it('chooses a concrete random seed on launch when no explicit seed or engine is provided, while preserving explicit seed 0 and injected engines (UI-29, UI-30, UI-31)', () => {
    const generatedSeeds = [748291, 912345];
    let idx = 0;
    const generateRandomSeed = vi.fn(() => {
      const next = generatedSeeds[idx] ?? 999999;
      idx += 1;
      return next;
    });

    // Normal browser launch (no initialSeed, no engine) calls generateRandomSeed once
    const controller = new SimulationController({
      initialRunning: false,
      generateRandomSeed,
    });
    expect(generateRandomSeed).toHaveBeenCalledTimes(1);
    expect(controller.getUiState().snapshot.seed).toBe(748291);
    const firstLaunchFlowers = Array.from(
      controller.getUiState().snapshot.flowers.values(),
    ).map((f) => ({ id: f.id, x: f.position.x, z: f.position.z, color: f.genome.color }));

    // Blank-input random restart calls generateRandomSeed again with previous seed
    controller.restartNewSeed();
    expect(generateRandomSeed).toHaveBeenCalledTimes(2);
    expect(generateRandomSeed).toHaveBeenLastCalledWith(748291);
    expect(controller.getUiState().snapshot.seed).toBe(912345);

    // Re-entering the previously displayed random seed reproduces the exact initial world
    controller.restartWithSeed(748291);
    expect(controller.getUiState().snapshot.seed).toBe(748291);
    const reproducedFlowers = Array.from(
      controller.getUiState().snapshot.flowers.values(),
    ).map((f) => ({ id: f.id, x: f.position.x, z: f.position.z, color: f.genome.color }));
    expect(reproducedFlowers).toEqual(firstLaunchFlowers);

    // Explicit seed 0 is preserved on launch and on restart without calling generateRandomSeed
    const unusedGenerator = vi.fn(() => 555555);
    const zeroController = new SimulationController({
      initialSeed: 0,
      initialRunning: false,
      generateRandomSeed: unusedGenerator,
    });
    expect(unusedGenerator).not.toHaveBeenCalled();
    expect(zeroController.getUiState().snapshot.seed).toBe(0);
    const zeroFlowers = Array.from(
      zeroController.getUiState().snapshot.flowers.values(),
    ).map((f) => ({ id: f.id, x: f.position.x, z: f.position.z }));

    controller.restartWithSeed(0);
    expect(controller.getUiState().snapshot.seed).toBe(0);
    expect(
      Array.from(controller.getUiState().snapshot.flowers.values()).map((f) => ({
        id: f.id,
        x: f.position.x,
        z: f.position.z,
      })),
    ).toEqual(zeroFlowers);

    // Injected engine is preserved without calling generateRandomSeed
    const injectedEngine = createSimulationEngine(undefined, { seed: 'injected-seed' });
    const injectedController = new SimulationController({
      engine: injectedEngine,
      initialRunning: false,
      generateRandomSeed: unusedGenerator,
    });
    expect(unusedGenerator).not.toHaveBeenCalled();
    expect(injectedController.getUiState().snapshot.seed).toBe('injected-seed');

    controller.dispose();
    zeroController.dispose();
    injectedController.dispose();
  });
});
