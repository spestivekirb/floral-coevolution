import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { computeSimulationClock } from '../../../src/shared/math.ts';
import type {
  BeeBehaviorState,
  EntityId,
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
  SimulationSnapshot,
} from '../../../src/shared/types.ts';
import {
  CameraController,
  getBeeYawFromHeading,
  pickEntityFromIntersections,
  SceneSynchronizer,
  shouldIgnoreCameraShortcutTarget,
  type CameraMode,
} from '../../../src/rendering/index.ts';

function createMockEventTarget() {
  const listeners = new Map<string, Set<EventListener>>();
  const target: EventTarget & {
    listenerCount(type: string): number;
    emit(type: string, event?: Record<string, unknown>): void;
  } = {
    addEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject | null) => {
      if (typeof cb !== 'function') return;
      const set = listeners.get(type) ?? new Set();
      set.add(cb);
      listeners.set(type, set);
    }),
    removeEventListener: vi.fn((type: string, cb: EventListenerOrEventListenerObject | null) => {
      if (typeof cb !== 'function') return;
      listeners.get(type)?.delete(cb);
    }),
    dispatchEvent: vi.fn(() => true),
    listenerCount(type: string) {
      return listeners.get(type)?.size ?? 0;
    },
    emit(type: string, event: Record<string, unknown> = {}) {
      for (const cb of listeners.get(type) ?? []) {
        cb(event as unknown as Event);
      }
    },
  };
  return target;
}

function createMockDomElement() {
  const evt = createMockEventTarget();
  const rootEvt = createMockEventTarget();
  const docEvt = createMockEventTarget();
  return {
    element: {
      addEventListener: evt.addEventListener,
      removeEventListener: evt.removeEventListener,
      dispatchEvent: evt.dispatchEvent,
      style: { touchAction: '' },
      clientWidth: 800,
      clientHeight: 600,
      getRootNode: () => rootEvt,
      setPointerCapture: vi.fn(),
      releasePointerCapture: vi.fn(),
      ownerDocument: docEvt,
    } as unknown as HTMLElement,
    evt,
    rootEvt,
    docEvt,
  };
}

function makeBee(
  id: string,
  x: number,
  z: number,
  heading = 0,
  state: BeeBehaviorState = 'searching',
  hiveId: EntityId = 'hive-1',
): ReadonlyBee {
  return {
    id,
    hiveId,
    genome: {
      preferredColor: { r: 200, g: 120, b: 60 },
      colorSelectivity: 0.3,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    birthTime: 0,
    exemptFromDailySurvival: false,
    age: 0,
    position: { x, z },
    heading,
    state,
    targetFlowerId: null,
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 0,
    dailyNectarCollected: 0,
    lifetimeNectarCollected: 0,
    depositedNectarCredit: 0,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    visitedFlowerIdsToday: [],
    offspringCount: 0,
  };
}

function makeFlower(id: string, x: number, z: number, petalSize = 5): ReadonlyFlower {
  return {
    id,
    genome: {
      color: { r: 220, g: 80, b: 140 },
      petalSize,
      corollaDepth: 5,
      corollaWidth: 6,
      nectarProduction: 2,
      reproductiveInvestment: 0.5,
    },
    birthTime: 0,
    position: { x, z },
    age: 0,
    remainingNectarVisits: 4,
    offspringCount: 0,
  };
}

function makeHive(id: string, x: number, z: number): ReadonlyHive {
  return {
    id,
    position: { x, z },
    radius: DEFAULT_SIMULATION_CONFIG.environment.hiveRadius,
    founderGenome: {
      preferredColor: { r: 100, g: 120, b: 140 },
      colorSelectivity: 0.3,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    dailyBirths: 0,
    dailyDeaths: 0,
    totalDepositedNectar: 0,
  };
}

function makeSnapshot(options: {
  hives?: readonly ReadonlyHive[];
  flowers?: readonly ReadonlyFlower[];
  bees?: readonly ReadonlyBee[];
}): SimulationSnapshot {
  const hives = new Map<EntityId, ReadonlyHive>();
  for (const h of options.hives ?? []) hives.set(h.id, h);
  const flowers = new Map<EntityId, ReadonlyFlower>();
  for (const f of options.flowers ?? []) flowers.set(f.id, f);
  const bees = new Map<EntityId, ReadonlyBee>();
  for (const b of options.bees ?? []) bees.set(b.id, b);

  return {
    seed: 'cam-seed',
    config: DEFAULT_SIMULATION_CONFIG,
    clock: computeSimulationClock(300, DEFAULT_SIMULATION_CONFIG),
    hives,
    flowers,
    bees,
    dailyEvents: {
      flowerBirths: 0,
      flowerDeaths: 0,
      beeBirths: 0,
      beeDeaths: 0,
      beeStarvationDeaths: 0,
      totalNectarCollected: 0,
      successfulNectarExtractions: 0,
      failedNectarExtractions: 0,
      successfulPollinations: 0,
      flowerReproductionSpaceFailures: 0,
      beeReproductionLimitFailures: 0,
    },
  };
}

describe('CameraController V2 (V2-CAM-01 to V2-CAM-06)', () => {
  it('V2-CAM-01: moves along ground with WASD, orbits with Q/E, zooms with Z/C using render time (including while paused)', () => {
    const keyboard = createMockEventTarget();
    const visibility = createMockEventTarget();
    const { element: domElement } = createMockDomElement();
    const controller = new CameraController(
      domElement,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: visibility,
      },
    );

    expect(controller.getCameraMode()).toBe('free');
    expect(controller.controls.enableRotate).toBe(true);
    expect(controller.controls.enablePan).toBe(true);
    expect(controller.controls.enableZoom).toBe(true);

    // W moves forward along ground (camera faces -Z initially, so Z decreases, Y unchanged)
    const startPos = controller.camera.position.clone();
    const startTarget = controller.controls.target.clone();
    keyboard.emit('keydown', { code: 'KeyW', key: 'w' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyW', key: 'w' });

    expect(controller.camera.position.z).toBeLessThan(startPos.z);
    expect(controller.camera.position.y).toBeCloseTo(startPos.y, 6);
    expect(controller.controls.target.z).toBeLessThan(startTarget.z);
    expect(controller.controls.target.y).toBeCloseTo(startTarget.y, 6);

    // D moves right (+X)
    const beforeRightX = controller.camera.position.x;
    keyboard.emit('keydown', { code: 'KeyD', key: 'd' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyD', key: 'd' });
    expect(controller.camera.position.x).toBeGreaterThan(beforeRightX);

    // Q orbits left around current focus (distance preserved, angle changes)
    const focus = controller.controls.target.clone();
    const beforeOrbitDist = controller.camera.position.distanceTo(focus);
    const beforeOrbitX = controller.camera.position.x;
    keyboard.emit('keydown', { code: 'KeyQ', key: 'q' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyQ', key: 'q' });
    expect(controller.camera.position.distanceTo(focus)).toBeCloseTo(beforeOrbitDist, 4);
    expect(controller.camera.position.x).not.toBeCloseTo(beforeOrbitX, 3);

    // Z zooms in, C zooms out
    const beforeZoomDist = controller.camera.position.distanceTo(controller.controls.target);
    keyboard.emit('keydown', { code: 'KeyZ', key: 'z' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyZ', key: 'z' });
    const afterZoomInDist = controller.camera.position.distanceTo(controller.controls.target);
    expect(afterZoomInDist).toBeLessThan(beforeZoomDist);

    keyboard.emit('keydown', { code: 'KeyC', key: 'c' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyC', key: 'c' });
    const afterZoomOutDist = controller.camera.position.distanceTo(controller.controls.target);
    expect(afterZoomOutDist).toBeGreaterThan(afterZoomInDist);

    controller.dispose();
  });

  it('V2-CAM-02: uses selected bee, flower, or hive as active pivot for Q/E rotation and Z/C zoom', () => {
    const keyboard = createMockEventTarget();
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    syncer.sync(
      makeSnapshot({
        hives: [makeHive('hive-1', 20, 20)],
        flowers: [makeFlower('flower-1', 75, 30, 5)],
        bees: [makeBee('bee-1', 60, 70, 0)],
      }),
    );

    const controller = new CameraController(
      createMockDomElement().element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: null,
        getTargetInfo: (sel) => syncer.getCameraTargetInfo(sel),
      },
    );

    // Select hive-1 at (20, y, 20) — far from initial camera target (50, 1.5, 50)
    const hivePivot = syncer.getCameraTargetInfo({ kind: 'hive', id: 'hive-1' })!.position;
    controller.setSelectedEntity({ kind: 'hive', id: 'hive-1' });

    const distBeforeOrbit = controller.camera.position.distanceTo(hivePivot);
    const posBeforeOrbit = controller.camera.position.clone();
    keyboard.emit('keydown', { code: 'KeyE', key: 'e' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyE', key: 'e' });

    // Orbiting around hivePivot keeps exact distance to hivePivot while moving camera
    expect(controller.camera.position.distanceTo(hivePivot)).toBeCloseTo(distBeforeOrbit, 4);
    expect(controller.camera.position.distanceTo(posBeforeOrbit)).toBeGreaterThan(0.5);

    // Zooming in with Z moves directly toward hivePivot
    const distBeforeZoom = controller.camera.position.distanceTo(hivePivot);
    keyboard.emit('keydown', { code: 'KeyZ', key: 'z' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyZ', key: 'z' });
    expect(controller.camera.position.distanceTo(hivePivot)).toBeLessThan(distBeforeZoom);

    controller.dispose();
    syncer.dispose();
  });

  it('V2-CAM-03 & V2-CAM-04: follow mode tracks bee behind heading, allows orbit/zoom, anchors at hive while resting, tracks flower from viewing side, and exits safely', () => {
    const keyboard = createMockEventTarget();
    const modeChanges: CameraMode[] = [];
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const hive = makeHive('hive-1', 20, 20);
    const flower = makeFlower('flower-1', 60, 60, 5);
    const heading = Math.PI / 4; // moving in (+cos, +sin)
    const bee = makeBee('bee-1', 40, 40, heading, 'searching', 'hive-1');

    syncer.sync(makeSnapshot({ hives: [hive], flowers: [flower], bees: [bee] }));

    const controller = new CameraController(
      createMockDomElement().element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: null,
        onCameraModeChange: (mode) => modeChanges.push(mode),
        getTargetInfo: (sel) => syncer.getCameraTargetInfo(sel),
      },
    );

    // Pressing F with hive selected does NOT enter follow
    controller.setSelectedEntity({ kind: 'hive', id: 'hive-1' });
    keyboard.emit('keydown', { code: 'KeyF', key: 'f' });
    expect(controller.getCameraMode()).toBe('free');

    // Select bee-1 and press F -> starts close behind rendered heading
    controller.setSelectedEntity({ kind: 'bee', id: 'bee-1' });
    keyboard.emit('keydown', { code: 'KeyF', key: 'f' });
    expect(controller.getCameraMode()).toBe('follow');
    expect(modeChanges).toEqual(['follow']);

    const beePos = syncer.getCameraTargetInfo({ kind: 'bee', id: 'bee-1' })!.position;
    const yaw = getBeeYawFromHeading(heading);
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const camToBee = beePos.clone().sub(controller.camera.position);
    camToBee.y = 0;
    camToBee.normalize();
    // Camera is behind bee looking along its forward heading
    expect(camToBee.dot(forward)).toBeGreaterThan(0.95);
    expect(controller.controls.target.distanceTo(beePos)).toBeLessThan(1e-4);

    // Independent orbit (Q) and zoom (Z) work while following
    const beforeFollowOrbit = controller.camera.position.clone().sub(beePos);
    keyboard.emit('keydown', { code: 'KeyQ', key: 'q' });
    controller.update(0.1);
    keyboard.emit('keyup', { code: 'KeyQ', key: 'q' });
    const afterFollowOrbit = controller.camera.position.clone().sub(beePos);
    expect(afterFollowOrbit.angleTo(beforeFollowOrbit)).toBeGreaterThan(0.05);

    // Bee moves -> camera moves with bee while preserving user's adjusted offset
    const userOffset = controller.camera.position.clone().sub(controller.controls.target);
    syncer.sync(
      makeSnapshot({
        hives: [hive],
        flowers: [flower],
        bees: [makeBee('bee-1', 48, 45, heading, 'searching', 'hive-1')],
      }),
    );
    controller.syncTarget();
    controller.update(0.016);
    const movedBeePos = syncer.getCameraTargetInfo({ kind: 'bee', id: 'bee-1' })!.position;
    expect(controller.controls.target.distanceTo(movedBeePos)).toBeLessThan(1e-4);
    expect(
      controller.camera.position.clone().sub(movedBeePos).distanceTo(userOffset),
    ).toBeLessThan(1e-3);

    // Bee enters resting_in_hive -> anchors at hive without revealing hidden bee
    syncer.sync(
      makeSnapshot({
        hives: [hive],
        flowers: [flower],
        bees: [makeBee('bee-1', 20, 20, 0, 'resting_in_hive', 'hive-1')],
      }),
    );
    controller.syncTarget();
    controller.update(0.016);
    const hivePos = syncer.getCameraTargetInfo({ kind: 'hive', id: 'hive-1' })!.position;
    expect(controller.getCameraMode()).toBe('follow');
    expect(syncer.getEntityObject({ kind: 'bee', id: 'bee-1' })!.visible).toBe(false);
    expect(controller.controls.target.distanceTo(hivePos)).toBeLessThan(1e-4);

    // Bee departs hive at sunrise -> resumes tracking bee
    syncer.sync(
      makeSnapshot({
        hives: [hive],
        flowers: [flower],
        bees: [makeBee('bee-1', 25, 24, 0.3, 'searching', 'hive-1')],
      }),
    );
    controller.syncTarget();
    controller.update(0.016);
    const resumedBeePos = syncer.getCameraTargetInfo({ kind: 'bee', id: 'bee-1' })!.position;
    expect(controller.controls.target.distanceTo(resumedBeePos)).toBeLessThan(1e-4);

    // Bee dies -> follow exits safely back to prior free mode
    syncer.sync(makeSnapshot({ hives: [hive], flowers: [flower], bees: [] }));
    controller.syncTarget();
    expect(controller.getCameraMode()).toBe('free');

    // Follow a flower from current viewing side
    controller.camera.position.set(80, 15, 60); // +X side of flower at (60, y, 60)
    controller.controls.target.set(60, 1, 60);
    controller.setSelectedEntity({ kind: 'flower', id: 'flower-1' });
    keyboard.emit('keydown', { code: 'KeyF', key: 'f' });
    expect(controller.getCameraMode()).toBe('follow');
    const flowerPos = syncer.getCameraTargetInfo({ kind: 'flower', id: 'flower-1' })!.position;
    expect(controller.controls.target.distanceTo(flowerPos)).toBeLessThan(1e-4);
    expect(controller.camera.position.x).toBeGreaterThan(flowerPos.x); // stayed on +X viewing side

    // Selecting ineligible hive exits follow safely
    controller.setSelectedEntity({ kind: 'hive', id: 'hive-1' });
    expect(controller.getCameraMode()).toBe('free');

    controller.dispose();
    syncer.dispose();
  });

  it('V2-CAM-05: overhead mode frames field top-down, restores free pose on exit, coordinates O/F/side-panel, and preserves raycasting', () => {
    const keyboard = createMockEventTarget();
    const modeChanges: CameraMode[] = [];
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    syncer.sync(
      makeSnapshot({
        hives: [makeHive('hive-1', 50, 50)],
        flowers: [makeFlower('flower-1', 35, 35, 6)],
      }),
    );

    const controller = new CameraController(
      createMockDomElement().element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: null,
        onCameraModeChange: (mode) => modeChanges.push(mode),
        getTargetInfo: (sel) => syncer.getCameraTargetInfo(sel),
      },
    );

    // Customize free pose
    controller.camera.position.set(18, 24, 82);
    controller.controls.target.set(42, 2, 48);
    controller.controls.update();
    const savedPos = controller.camera.position.clone();
    const savedTarget = controller.controls.target.clone();

    // Press O -> overhead mode
    keyboard.emit('keydown', { code: 'KeyO', key: 'o' });
    expect(controller.getCameraMode()).toBe('overhead');
    expect(controller.controls.enableRotate).toBe(false);
    expect(controller.controls.enablePan).toBe(false);
    expect(controller.controls.enableZoom).toBe(false);
    expect(controller.camera.position.x).toBeCloseTo(50, 2);
    expect(controller.camera.position.y).toBeGreaterThan(100);

    // Raycasting from overhead camera selects entity directly below centre
    controller.camera.updateMatrixWorld(true);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), controller.camera);
    const pickables = syncer.getPickableObjects() as THREE.Object3D[];
    for (const obj of pickables) obj.updateMatrixWorld(true);
    const hits = raycaster.intersectObjects(pickables, true);
    expect(pickEntityFromIntersections(hits)).toEqual({ kind: 'hive', id: 'hive-1' });

    // Viewport resize while in overhead updates framing height cleanly
    const heightLandscape = controller.camera.position.y;
    controller.resize(400, 800); // portrait aspect needs higher camera to fit fieldWidth
    expect(controller.camera.position.y).toBeGreaterThan(heightLandscape);

    // F enters follow from overhead, and pressing F again restores overhead!
    controller.setSelectedEntity({ kind: 'flower', id: 'flower-1' });
    keyboard.emit('keydown', { code: 'KeyF', key: 'f' });
    expect(controller.getCameraMode()).toBe('follow');
    keyboard.emit('keydown', { code: 'KeyF', key: 'f' });
    expect(controller.getCameraMode()).toBe('overhead');

    // Side-panel setCameraMode('free') leaves overhead and restores saved free pose
    controller.setCameraMode('free');
    expect(controller.getCameraMode()).toBe('free');
    expect(controller.camera.position.distanceTo(savedPos)).toBeLessThan(1e-3);
    expect(controller.controls.target.distanceTo(savedTarget)).toBeLessThan(1e-3);

    // O enters overhead from follow, then O returns to free
    controller.setCameraMode('follow');
    expect(controller.getCameraMode()).toBe('follow');
    keyboard.emit('keydown', { code: 'KeyO', key: 'o' });
    expect(controller.getCameraMode()).toBe('overhead');
    keyboard.emit('keydown', { code: 'KeyO', key: 'o' });
    expect(controller.getCameraMode()).toBe('free');
    expect(modeChanges).toEqual([
      'overhead',
      'follow',
      'overhead',
      'free',
      'follow',
      'overhead',
      'free',
    ]);

    controller.dispose();
    syncer.dispose();
  });

  it('V2-CAM-06: ignores shortcuts in editable/interactive controls, ignores key-repeat toggles, clears held keys on blur/reset, and removes listeners on dispose', () => {
    expect(shouldIgnoreCameraShortcutTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreCameraShortcutTarget({ tagName: 'TEXTAREA' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreCameraShortcutTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreCameraShortcutTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(true);
    expect(shouldIgnoreCameraShortcutTarget({ isContentEditable: true } as unknown as EventTarget)).toBe(true);
    expect(
      shouldIgnoreCameraShortcutTarget({
        tagName: 'DIV',
        getAttribute: (name: string) => (name === 'role' ? 'slider' : null),
      } as unknown as EventTarget),
    ).toBe(true);
    expect(
      shouldIgnoreCameraShortcutTarget({
        tagName: 'CANVAS',
        getAttribute: () => null,
      } as unknown as EventTarget),
    ).toBe(false);

    const keyboard = createMockEventTarget();
    const visibility = createMockEventTarget();
    const controller = new CameraController(
      createMockDomElement().element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: visibility,
      },
    );

    // Input target suppresses O and W
    keyboard.emit('keydown', {
      code: 'KeyO',
      key: 'o',
      target: { tagName: 'INPUT' },
    });
    expect(controller.getCameraMode()).toBe('free');

    // Modifier key suppresses shortcuts
    keyboard.emit('keydown', { code: 'KeyO', key: 'o', metaKey: true });
    expect(controller.getCameraMode()).toBe('free');

    // Repeat event does not toggle overhead twice
    keyboard.emit('keydown', { code: 'KeyO', key: 'o', repeat: false });
    expect(controller.getCameraMode()).toBe('overhead');
    keyboard.emit('keydown', { code: 'KeyO', key: 'o', repeat: true });
    expect(controller.getCameraMode()).toBe('overhead');

    // Blur clears held keys
    controller.setCameraMode('free');
    keyboard.emit('keydown', { code: 'KeyW', key: 'w' });
    expect(controller.getHeldKeys().has('w')).toBe(true);
    keyboard.emit('blur');
    expect(controller.getHeldKeys().size).toBe(0);

    // Reset clears held keys
    keyboard.emit('keydown', { code: 'KeyA', key: 'a' });
    expect(controller.getHeldKeys().has('a')).toBe(true);
    controller.reset();
    expect(controller.getHeldKeys().size).toBe(0);

    // Dispose cleans up all keyboard & visibility listeners
    controller.dispose();
    expect(keyboard.listenerCount('keydown')).toBe(0);
    expect(keyboard.listenerCount('keyup')).toBe(0);
    expect(keyboard.listenerCount('blur')).toBe(0);
    expect(visibility.listenerCount('visibilitychange')).toBe(0);
  });

  it('DEF-V2-01 regression: entering overhead immediately after a damped mouse orbit drag produces an axis-aligned top-down pose with zero tilt', () => {
    const keyboard = createMockEventTarget();
    const { element, evt, docEvt } = createMockDomElement();
    const controller = new CameraController(
      element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: null,
      },
    );

    // Simulate a left-button mouse orbit drag in free mode while enableDamping=true
    evt.emit('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    docEvt.emit('pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 540,
      clientY: 260,
    });
    docEvt.emit('pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 540,
      clientY: 260,
    });
    // Single damped update leaves residual sphericalDelta momentum inside OrbitControls
    controller.update(0.016);

    // Immediately switch to overhead mode via O
    keyboard.emit('keydown', { code: 'KeyO', key: 'o' });
    expect(controller.getCameraMode()).toBe('overhead');

    // Render multiple frames in overhead mode and verify strictly axis-aligned top-down pose
    for (let i = 0; i < 5; i += 1) {
      controller.update(0.016);
    }

    expect(controller.camera.position.x).toBeCloseTo(50, 6);
    expect(controller.camera.position.z).toBeCloseTo(50.01, 6);
    expect(controller.controls.target.x).toBeCloseTo(50, 6);
    expect(controller.controls.target.z).toBeCloseTo(50, 6);

    // Verify camera local right axis (+X) is strictly aligned with world +X (zero yaw tilt)
    controller.camera.updateMatrixWorld(true);
    const rightAxis = new THREE.Vector3(1, 0, 0).transformDirection(
      controller.camera.matrixWorld,
    );
    expect(rightAxis.x).toBeCloseTo(1, 5);
    expect(Math.abs(rightAxis.z)).toBeLessThan(1e-5);

    controller.dispose();
  });

  it('DEF-V2-02 regression: mouse orbit and wheel zoom pivot around selected entity (and camera focus when unselected) while preserving right-drag pan and WASD', () => {
    const keyboard = createMockEventTarget();
    const { element, evt, docEvt } = createMockDomElement();
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    syncer.sync(
      makeSnapshot({
        hives: [makeHive('hive-1', 15, 15)],
        flowers: [makeFlower('flower-1', 20, 20, 5)],
        bees: [makeBee('bee-rest', 15, 15, 0, 'resting_in_hive', 'hive-1')],
      }),
    );

    const controller = new CameraController(
      element,
      800,
      600,
      DEFAULT_SIMULATION_CONFIG,
      {
        keyboardTarget: keyboard,
        visibilityTarget: null,
        getTargetInfo: (sel) => syncer.getCameraTargetInfo(sel),
      },
    );

    // 1. Select flower-1 at (20, y, 20) while camera looks at (50, 1.5, 50)
    const flowerPivot = syncer.getCameraTargetInfo({ kind: 'flower', id: 'flower-1' })!.position;
    const oldFocus = controller.controls.target.clone();
    controller.setSelectedEntity({ kind: 'flower', id: 'flower-1' });

    const distToFlowerBeforeOrbit = controller.camera.position.distanceTo(flowerPivot);
    const distToOldFocusBeforeOrbit = controller.camera.position.distanceTo(oldFocus);

    // Mouse left-drag orbit
    evt.emit('pointerdown', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    docEvt.emit('pointermove', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 520,
      clientY: 300,
    });
    docEvt.emit('pointerup', {
      pointerId: 1,
      pointerType: 'mouse',
      button: 0,
      clientX: 520,
      clientY: 300,
    });
    for (let i = 0; i < 6; i += 1) {
      controller.update(0.016);
    }

    // Distance to selected flower stays constant while distance to old focus changes
    expect(controller.camera.position.distanceTo(flowerPivot)).toBeCloseTo(
      distToFlowerBeforeOrbit,
      3,
    );
    expect(
      Math.abs(controller.camera.position.distanceTo(oldFocus) - distToOldFocusBeforeOrbit),
    ).toBeGreaterThan(1.0);

    // 2. Mouse wheel zoom in moves camera directly toward selected flower pivot
    // Drain residual orbit damping from step 1 before testing pure wheel zoom
    for (let i = 0; i < 80; i += 1) {
      controller.update(0.016);
    }
    const dirToFlowerBeforeZoom = controller.camera.position
      .clone()
      .sub(flowerPivot)
      .normalize();
    const distToFlowerBeforeZoom = controller.camera.position.distanceTo(flowerPivot);
    evt.emit('wheel', {
      deltaY: -120,
      deltaMode: 0,
      preventDefault: vi.fn(),
    });
    for (let i = 0; i < 6; i += 1) {
      controller.update(0.016);
    }
    const distToFlowerAfterZoom = controller.camera.position.distanceTo(flowerPivot);
    const dirToFlowerAfterZoom = controller.camera.position
      .clone()
      .sub(flowerPivot)
      .normalize();
    expect(distToFlowerAfterZoom).toBeLessThan(distToFlowerBeforeZoom - 0.5);
    // Direction ray from flower pivot to camera is preserved during pure zoom
    expect(dirToFlowerAfterZoom.dot(dirToFlowerBeforeZoom)).toBeGreaterThan(0.9999);

    // 3. Right-drag pan still translates both camera and target together while entity is selected
    for (let i = 0; i < 120; i += 1) {
      controller.update(0.016);
    }
    const posBeforePan = controller.camera.position.clone();
    const targetBeforePan = controller.controls.target.clone();
    evt.emit('pointerdown', {
      pointerId: 2,
      pointerType: 'mouse',
      button: 2,
      clientX: 400,
      clientY: 300,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    docEvt.emit('pointermove', {
      pointerId: 2,
      pointerType: 'mouse',
      button: 2,
      clientX: 480,
      clientY: 300,
    });
    docEvt.emit('pointerup', {
      pointerId: 2,
      pointerType: 'mouse',
      button: 2,
      clientX: 480,
      clientY: 300,
    });
    controller.update(0.016);
    const camPanDelta = controller.camera.position.clone().sub(posBeforePan);
    const targetPanDelta = controller.controls.target.clone().sub(targetBeforePan);
    expect(camPanDelta.length()).toBeGreaterThan(0.1);
    expect(camPanDelta.distanceTo(targetPanDelta)).toBeLessThan(1e-3);

    // 4. Resting bee uses assigned hive as mouse-orbit pivot
    const hivePivot = syncer.getCameraTargetInfo({ kind: 'hive', id: 'hive-1' })!.position;
    controller.setSelectedEntity({ kind: 'bee', id: 'bee-rest' });
    // Drain any prior pan damping first
    for (let i = 0; i < 120; i += 1) controller.update(0.016);
    const distToHiveBeforeOrbit = controller.camera.position.distanceTo(hivePivot);
    evt.emit('pointerdown', {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    docEvt.emit('pointermove', {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 490,
      clientY: 300,
    });
    docEvt.emit('pointerup', {
      pointerId: 3,
      pointerType: 'mouse',
      button: 0,
      clientX: 490,
      clientY: 300,
    });
    for (let i = 0; i < 6; i += 1) controller.update(0.016);
    expect(controller.camera.position.distanceTo(hivePivot)).toBeCloseTo(
      distToHiveBeforeOrbit,
      3,
    );

    // 5. Clearing selection restores camera focus (controls.target) as mouse-orbit pivot
    controller.setSelectedEntity(null);
    for (let i = 0; i < 120; i += 1) controller.update(0.016);
    const focusPivot = controller.controls.target.clone();
    const distToFocusBefore = controller.camera.position.distanceTo(focusPivot);
    evt.emit('pointerdown', {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 400,
      clientY: 300,
      ctrlKey: false,
      metaKey: false,
      shiftKey: false,
    });
    docEvt.emit('pointermove', {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 490,
      clientY: 300,
    });
    docEvt.emit('pointerup', {
      pointerId: 4,
      pointerType: 'mouse',
      button: 0,
      clientX: 490,
      clientY: 300,
    });
    for (let i = 0; i < 6; i += 1) controller.update(0.016);
    expect(controller.camera.position.distanceTo(focusPivot)).toBeCloseTo(
      distToFocusBefore,
      3,
    );

    controller.dispose();
    syncer.dispose();
  });
});
