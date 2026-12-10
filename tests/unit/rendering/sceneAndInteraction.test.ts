import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { computeSimulationClock } from '../../../src/shared/math.ts';
import type {
  BeeBehaviorState,
  EntityId,
  EntitySelection,
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
  SimulationSnapshot,
} from '../../../src/shared/types.ts';
import {
  EntityPicker,
  findEntitySelectionFromObject,
  getBeeYawFromHeading,
  isObjectVisible,
  isPointerClick,
  pickEntityFromIntersections,
  SceneSynchronizer,
} from '../../../src/rendering/index.ts';

function createBee(
  id: string,
  x: number,
  z: number,
  heading = 0,
  state: BeeBehaviorState = 'searching',
): ReadonlyBee {
  return {
    id,
    hiveId: 'hive-1',
    genome: {
      preferredColor: { r: 200, g: 100, b: 50 },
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
    offspringCount: 0,
  };
}

function createFlower(
  id: string,
  x: number,
  z: number,
  petalSize = 5,
  color = { r: 240, g: 80, b: 120 },
): ReadonlyFlower {
  return {
    id,
    genome: {
      color,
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

function createHive(id: string, x: number, z: number): ReadonlyHive {
  return {
    id,
    position: { x, z },
    radius: DEFAULT_SIMULATION_CONFIG.environment.hiveRadius,
    founderGenome: {
      preferredColor: { r: 100, g: 120, b: 140 },
      colorSelectivity: 0.25,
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

function createSnapshot(options: {
  stepCount?: number;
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
    seed: 'test-seed',
    config: DEFAULT_SIMULATION_CONFIG,
    clock: computeSimulationClock(
      options.stepCount ?? 0,
      DEFAULT_SIMULATION_CONFIG,
    ),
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

describe('SceneSynchronizer (REN-09 to REN-17 & Resource Management)', () => {
  it('REN-09 to REN-14: synchronizes births, deaths, bee movement/orientation, lighting, and paused stability', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);

    const snap1 = createSnapshot({
      stepCount: 900, // 45s -> daylight
      hives: [createHive('hive-1', 20, 20)],
      flowers: [
        createFlower('flower-1', 35, 35, 5, { r: 255, g: 0, b: 0 }),
        createFlower('flower-2', 45, 45, 6, { r: 0, g: 0, b: 255 }),
      ],
      bees: [createBee('bee-1', 30, 30, 0.2)],
    });

    syncer.sync(snap1);
    expect(syncer.getEntityCounts()).toEqual({ hives: 1, flowers: 2, bees: 1 });
    expect(syncer.getLightingState().phase).toBe('daylight');

    const beeObj = syncer.getEntityObject({ kind: 'bee', id: 'bee-1' });
    expect(beeObj).toBeDefined();
    expect(beeObj?.position.x).toBe(30);
    expect(beeObj?.position.z).toBe(30);

    // Paused simulation (same snapshot) keeps position and lighting frozen
    const posBeforePause = beeObj!.position.clone();
    const intensityBeforePause = syncer.getLightingState().sunIntensity;
    syncer.sync(snap1);
    expect(beeObj!.position.equals(posBeforePause)).toBe(true);
    expect(syncer.getLightingState().sunIntensity).toBe(intensityBeforePause);

    // Advance to night (2100 steps = 105s), move bee-1, remove flower-1, add bee-2
    const snap2 = createSnapshot({
      stepCount: 2100,
      hives: [createHive('hive-1', 20, 20)],
      flowers: [createFlower('flower-2', 45, 45, 6, { r: 0, g: 0, b: 255 })],
      bees: [
        createBee('bee-1', 52, 61, Math.PI / 2),
        createBee('bee-2', 22, 22, -Math.PI / 4),
      ],
    });

    syncer.sync(snap2);
    expect(syncer.getEntityCounts()).toEqual({ hives: 1, flowers: 1, bees: 2 });
    expect(syncer.getEntityObject({ kind: 'flower', id: 'flower-1' })).toBeUndefined();
    expect(syncer.getEntityObject({ kind: 'bee', id: 'bee-2' })).toBeDefined();
    expect(beeObj?.position.x).toBe(52);
    expect(beeObj?.position.z).toBe(61);
    expect(syncer.getLightingState().phase).toBe('night');
    // Only 1 active petal material remains because flower-1's unique red material was released
    expect(syncer.getResourceStats().activePetalMaterials).toBe(1);

    syncer.dispose();
  });

  it('REN-15 & REN-17: handles empty/extinct populations and repeated resets without leaking meshes or materials', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);

    // Empty population sync
    const emptySnap = createSnapshot({ stepCount: 0 });
    expect(() => syncer.sync(emptySnap)).not.toThrow();
    expect(syncer.getEntityCounts()).toEqual({ hives: 0, flowers: 0, bees: 0 });

    const baselineSharedGeos = syncer.getResourceStats().sharedGeometries;
    const baselineSharedMats = syncer.getResourceStats().sharedMaterials;

    // Repeated resets with fresh unique flower colours
    for (let run = 0; run < 5; run += 1) {
      const flowers: ReadonlyFlower[] = [];
      for (let i = 0; i < 20; i += 1) {
        flowers.push(
          createFlower(`f-${run}-${i}`, 10 + i * 3, 20, 4, {
            r: (run * 40 + i * 7) % 256,
            g: (i * 11) % 256,
            b: (run * 50) % 256,
          }),
        );
      }
      const snap = createSnapshot({
        stepCount: run * 100,
        hives: [createHive(`h-${run}`, 50, 50)],
        flowers,
        bees: [createBee(`b-${run}-1`, 50, 50), createBee(`b-${run}-2`, 55, 55)],
      });
      syncer.reset(snap);
      expect(syncer.getEntityCounts()).toEqual({
        hives: 1,
        flowers: 20,
        bees: 2,
      });
      expect(syncer.getResourceStats().sharedGeometries).toBe(baselineSharedGeos);
      expect(syncer.getResourceStats().sharedMaterials).toBe(baselineSharedMats);
    }

    // Reset to empty world releases all per-flower petal materials
    syncer.reset(emptySnap);
    expect(syncer.getEntityCounts()).toEqual({ hives: 0, flowers: 0, bees: 0 });
    expect(syncer.getResourceStats().activePetalMaterials).toBe(0);

    syncer.dispose();
    expect(syncer.getResourceStats().disposed).toBe(true);
    expect(syncer.scene.children.length).toBe(0);
  });

  it('tracks selection highlight visibility across selection and entity death', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const snap = createSnapshot({
      flowers: [createFlower('flower-9', 40, 40, 5)],
    });
    syncer.sync(snap);

    syncer.setSelectedEntity({ kind: 'flower', id: 'flower-9' });
    expect(syncer.selectionHighlight.mesh.visible).toBe(true);
    expect(syncer.selectionHighlight.mesh.position.x).toBe(40);
    expect(syncer.selectionHighlight.mesh.position.z).toBe(40);

    // Flower dies -> highlight hides gracefully
    syncer.sync(createSnapshot({ flowers: [] }));
    expect(syncer.selectionHighlight.mesh.visible).toBe(false);

    syncer.dispose();
  });
});

describe('Entity Selection & Raycasting (REN-21 to REN-23)', () => {
  it('maps raycast intersections on bee, flower, and hive meshes to their EntitySelection', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const snap = createSnapshot({
      hives: [createHive('hive-alpha', 20, 20)],
      flowers: [createFlower('flower-beta', 50, 50, 8)],
      bees: [createBee('bee-gamma', 75, 75, 0)],
    });
    syncer.sync(snap);

    const pickables = syncer.getPickableObjects() as THREE.Object3D[];
    const raycaster = new THREE.Raycaster();

    const targets: readonly EntitySelection[] = [
      { kind: 'hive', id: 'hive-alpha' },
      { kind: 'flower', id: 'flower-beta' },
      { kind: 'bee', id: 'bee-gamma' },
    ];

    for (const expected of targets) {
      const group = syncer.getEntityObject(expected)!;
      group.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(group);
      const center = box.getCenter(new THREE.Vector3());

      // Shoot ray straight down from above the entity's bounding box centre
      raycaster.set(
        new THREE.Vector3(center.x, center.y + 10, center.z),
        new THREE.Vector3(0, -1, 0),
      );
      const hits = raycaster.intersectObjects(pickables, true);
      expect(hits.length).toBeGreaterThan(0);
      expect(pickEntityFromIntersections(hits)).toEqual(expected);
    }

    // Ray aimed at empty space returns null
    raycaster.set(new THREE.Vector3(5, 20, 5), new THREE.Vector3(0, -1, 0));
    expect(
      pickEntityFromIntersections(raycaster.intersectObjects(pickables, true)),
    ).toBeNull();

    // Non-entity object returns null
    expect(findEntitySelectionFromObject(new THREE.Mesh())).toBeNull();

    syncer.dispose();
  });

  it('distinguishes clicks from orbit drags and cleans up DOM listeners on dispose', () => {
    expect(isPointerClick(100, 100, 102, 103, 5)).toBe(true);
    expect(isPointerClick(100, 100, 120, 100, 5)).toBe(false);

    const listeners = new Map<string, Set<(event: PointerEvent) => void>>();
    const mockElement = {
      addEventListener: vi.fn(
        (type: string, cb: (event: PointerEvent) => void) => {
          const set = listeners.get(type) ?? new Set();
          set.add(cb);
          listeners.set(type, set);
        },
      ),
      removeEventListener: vi.fn(
        (type: string, cb: (event: PointerEvent) => void) => {
          listeners.get(type)?.delete(cb);
        },
      ),
      getBoundingClientRect: () => ({
        left: 0,
        top: 0,
        width: 400,
        height: 400,
      }),
    } as unknown as HTMLElement;

    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    syncer.sync(
      createSnapshot({
        hives: [createHive('hive-click', 50, 50)],
      }),
    );

    const hiveObj = syncer.getEntityObject({ kind: 'hive', id: 'hive-click' })!;
    hiveObj.updateMatrixWorld(true);
    const hiveCenter = new THREE.Box3()
      .setFromObject(hiveObj)
      .getCenter(new THREE.Vector3());

    const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
    camera.position.set(hiveCenter.x, hiveCenter.y + 12, hiveCenter.z + 12);
    camera.lookAt(hiveCenter);
    camera.updateMatrixWorld(true);

    const onSelect = vi.fn();
    const picker = new EntityPicker({
      domElement: mockElement,
      camera,
      getPickableObjects: () => syncer.getPickableObjects(),
      onSelectEntity: onSelect,
    });

    const fire = (type: string, clientX: number, clientY: number) => {
      const event = { button: 0, clientX, clientY } as PointerEvent;
      for (const cb of listeners.get(type) ?? []) {
        cb(event);
      }
    };

    // Drag gesture should NOT trigger selection
    fire('pointerdown', 200, 200);
    fire('pointerup', 260, 210);
    expect(onSelect).not.toHaveBeenCalled();

    // Direct click on centre (where hive-click is located) SHOULD trigger selection
    fire('pointerdown', 200, 200);
    fire('pointerup', 201, 201);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({ kind: 'hive', id: 'hive-click' });

    // Dispose removes all DOM listeners
    picker.dispose();
    expect(listeners.get('pointerdown')?.size ?? 0).toBe(0);
    expect(listeners.get('pointerup')?.size ?? 0).toBe(0);

    syncer.dispose();
  });
});

describe('Nocturnal & Resting Bees Presentation', () => {
  it('hides resting_in_hive bees while retaining them in beeMeshes, keeps returning_to_hive_for_night visible, and restores visibility at sunrise', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const hive = createHive('hive-1', 50, 50);

    // Sunset/nightfall: bee-1 is returning for night, bee-2 is already resting in hive
    const duskSnap = createSnapshot({
      stepCount: 1800, // 90s -> night
      hives: [hive],
      bees: [
        createBee('bee-1', 42, 46, 0.4, 'returning_to_hive_for_night'),
        createBee('bee-2', 50, 50, 0, 'resting_in_hive'),
      ],
    });
    syncer.sync(duskSnap);

    expect(syncer.getEntityCounts()).toEqual({ hives: 1, flowers: 0, bees: 2 });

    const bee1Obj = syncer.getEntityObject({ kind: 'bee', id: 'bee-1' })!;
    const bee2Obj = syncer.getEntityObject({ kind: 'bee', id: 'bee-2' })!;
    expect(bee1Obj.visible).toBe(true);
    expect(bee1Obj.position.x).toBe(42);
    expect(bee1Obj.position.z).toBe(46);
    expect(bee1Obj.rotation.y).toBeCloseTo(getBeeYawFromHeading(0.4), 6);
    expect(bee2Obj.visible).toBe(false);

    // bee-1 moves closer to hive while still returning for night
    syncer.sync(
      createSnapshot({
        stepCount: 1840,
        hives: [hive],
        bees: [
          createBee('bee-1', 48, 49, 0.75, 'returning_to_hive_for_night'),
          createBee('bee-2', 50, 50, 0, 'resting_in_hive'),
        ],
      }),
    );
    expect(bee1Obj.visible).toBe(true);
    expect(bee1Obj.position.x).toBe(48);
    expect(bee1Obj.position.z).toBe(49);
    expect(bee1Obj.rotation.y).toBeCloseTo(getBeeYawFromHeading(0.75), 6);

    // bee-1 arrives at hive and enters resting_in_hive -> hidden, same mesh instance retained
    syncer.sync(
      createSnapshot({
        stepCount: 1900,
        hives: [hive],
        bees: [
          createBee('bee-1', 50, 50, 0.75, 'resting_in_hive'),
          createBee('bee-2', 50, 50, 0, 'resting_in_hive'),
        ],
      }),
    );
    expect(syncer.getEntityCounts().bees).toBe(2);
    expect(syncer.getEntityObject({ kind: 'bee', id: 'bee-1' })).toBe(bee1Obj);
    expect(bee1Obj.visible).toBe(false);
    expect(bee2Obj.visible).toBe(false);

    // Sunrise: bees depart hive and transition to searching -> visibility restored without mesh churn
    syncer.sync(
      createSnapshot({
        stepCount: 2400, // Day 2 dawn
        hives: [hive],
        bees: [
          createBee('bee-1', 52, 51, 1.1, 'searching'),
          createBee('bee-2', 49, 53, -0.5, 'searching'),
        ],
      }),
    );
    expect(syncer.getEntityObject({ kind: 'bee', id: 'bee-1' })).toBe(bee1Obj);
    expect(syncer.getEntityObject({ kind: 'bee', id: 'bee-2' })).toBe(bee2Obj);
    expect(bee1Obj.visible).toBe(true);
    expect(bee2Obj.visible).toBe(true);
    expect(bee1Obj.position.x).toBe(52);
    expect(bee1Obj.position.z).toBe(51);

    syncer.dispose();
  });

  it('hides selectionHighlight when selected bee enters resting_in_hive and restores it at sunrise', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const hive = createHive('hive-1', 50, 50);

    syncer.sync(
      createSnapshot({
        stepCount: 1800,
        hives: [hive],
        bees: [createBee('bee-sel', 45, 45, 0, 'returning_to_hive_for_night')],
      }),
    );

    syncer.setSelectedEntity({ kind: 'bee', id: 'bee-sel' });
    expect(syncer.selectionHighlight.mesh.visible).toBe(true);
    expect(syncer.selectionHighlight.mesh.position.x).toBe(45);

    // Selected bee enters hive to rest -> highlight ring hides cleanly
    syncer.sync(
      createSnapshot({
        stepCount: 1900,
        hives: [hive],
        bees: [createBee('bee-sel', 50, 50, 0, 'resting_in_hive')],
      }),
    );
    expect(syncer.selectionHighlight.mesh.visible).toBe(false);

    // Selected bee wakes at sunrise -> highlight ring reappears at new position
    syncer.sync(
      createSnapshot({
        stepCount: 2400,
        hives: [hive],
        bees: [createBee('bee-sel', 54, 48, 0.2, 'searching')],
      }),
    );
    expect(syncer.selectionHighlight.mesh.visible).toBe(true);
    expect(syncer.selectionHighlight.mesh.position.x).toBe(54);
    expect(syncer.selectionHighlight.mesh.position.z).toBe(48);

    syncer.dispose();
  });

  it('skips invisible resting bees during raycasting and selects the overlapping hive instead', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const hive = createHive('hive-night', 50, 50);

    // Place multiple resting bees directly at the hive's coordinates
    syncer.sync(
      createSnapshot({
        stepCount: 2000,
        hives: [hive],
        bees: [
          createBee('bee-rest-1', 50, 50, 0, 'resting_in_hive'),
          createBee('bee-rest-2', 50, 50, 1.2, 'resting_in_hive'),
        ],
      }),
    );

    const restingBeeObj = syncer.getEntityObject({
      kind: 'bee',
      id: 'bee-rest-1',
    })!;
    expect(isObjectVisible(restingBeeObj)).toBe(false);
    expect(isObjectVisible(restingBeeObj.children[0]!)).toBe(false);

    const hiveObj = syncer.getEntityObject({ kind: 'hive', id: 'hive-night' })!;
    expect(isObjectVisible(hiveObj)).toBe(true);
    hiveObj.updateMatrixWorld(true);
    restingBeeObj.updateMatrixWorld(true);

    const hiveCenter = new THREE.Box3()
      .setFromObject(hiveObj)
      .getCenter(new THREE.Vector3());

    // Raycast straight down through the resting bee position into the hive
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(hiveCenter.x, hiveCenter.y + 10, hiveCenter.z),
      new THREE.Vector3(0, -1, 0),
    );
    const pickables = syncer.getPickableObjects() as THREE.Object3D[];
    const intersections = raycaster.intersectObjects(pickables, true);

    expect(intersections.length).toBeGreaterThan(0);
    // Even if Three.js raycaster includes intersections with invisible bee children,
    // pickEntityFromIntersections MUST skip them and select the visible hive!
    expect(pickEntityFromIntersections(intersections)).toEqual({
      kind: 'hive',
      id: 'hive-night',
    });

    syncer.dispose();
  });

  it('remains resource-leak-free across repeated resting, waking, and reset cycles', () => {
    const syncer = new SceneSynchronizer(DEFAULT_SIMULATION_CONFIG);
    const baselineSharedGeos = syncer.getResourceStats().sharedGeometries;
    const baselineSharedMats = syncer.getResourceStats().sharedMaterials;
    const hive = createHive('hive-1', 50, 50);

    for (let cycle = 0; cycle < 4; cycle += 1) {
      // Daytime foraging
      syncer.sync(
        createSnapshot({
          stepCount: cycle * 2400 + 600,
          hives: [hive],
          bees: [
            createBee('bee-1', 40 + cycle, 40, 0, 'searching'),
            createBee('bee-2', 60 - cycle, 60, 1, 'travelling_to_flower'),
          ],
        }),
      );
      // Nighttime resting
      syncer.sync(
        createSnapshot({
          stepCount: cycle * 2400 + 2000,
          hives: [hive],
          bees: [
            createBee('bee-1', 50, 50, 0, 'resting_in_hive'),
            createBee('bee-2', 50, 50, 1, 'resting_in_hive'),
          ],
        }),
      );
      expect(syncer.getEntityCounts()).toEqual({ hives: 1, flowers: 0, bees: 2 });
      expect(syncer.getResourceStats().sharedGeometries).toBe(baselineSharedGeos);
      expect(syncer.getResourceStats().sharedMaterials).toBe(baselineSharedMats);
    }

    syncer.reset(createSnapshot({ stepCount: 0 }));
    expect(syncer.getEntityCounts()).toEqual({ hives: 0, flowers: 0, bees: 0 });
    expect(syncer.getResourceStats().activePetalMaterials).toBe(0);

    syncer.dispose();
    expect(syncer.getResourceStats().disposed).toBe(true);
  });
});
