/**
 * Independent integration tests for V2 Camera/Selection Indicators and
 * Headless vs Presentation Parity (TEST_PLAN.md §20.1, V2-CAM-07..09,
 * DESIGN.md §13.5, §14, ARCHITECTURE.md §9.3).
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  SimulationController,
  type SimulationRendererAdapter,
} from '../../src/app/simulationController.ts';
import {
  SceneSynchronizer,
  pickEntityFromIntersections,
  type CameraMode,
} from '../../src/rendering/index.ts';
import type { EntitySelection, SimulationSnapshot } from '../../src/shared/types.ts';
import {
  createRealEngine,
  findFirstCanonicalDifference,
  oracleWorldDetectionRadius,
  toCanonicalState,
} from '../fixtures/index.ts';

describe('V2 §20.1 — Presentation Parity & Selection Indicators (V2-CAM-07..09)', () => {
  it('produces bit-for-bit identical biological state between a pure headless run and a run with presentation/selection/camera-mode interactions', () => {
    const seed = 'v2-presentation-parity';
    const headless = createRealEngine({ seed });
    const presented = createRealEngine({ seed });
    const synchronizer = new SceneSynchronizer(presented.getConfig());

    let mode: CameraMode = 'free';
    const adapter: SimulationRendererAdapter = {
      sync: (snap: SimulationSnapshot) => synchronizer.sync(snap),
      setSelectedEntity: (sel: EntitySelection | null) => synchronizer.setSelectedEntity(sel),
      getCameraMode: () => mode,
      setCameraMode: (next: CameraMode) => {
        mode = next;
      },
      render: () => undefined,
      reset: (snap: SimulationSnapshot) => synchronizer.reset(snap),
      dispose: () => synchronizer.dispose(),
    };

    const controller = new SimulationController({
      engine: presented,
      initialRunning: true,
      initialSpeed: 10,
      maxStepBudgetMs: 500,
    });
    controller.attachRenderer(adapter);

    const firstFlowerId = Array.from(presented.getSnapshot().flowers.keys())[0]!;
    const firstBeeId = Array.from(presented.getSnapshot().bees.keys())[0]!;
    const firstHiveId = Array.from(presented.getSnapshot().hives.keys())[0]!;

    // Drive presented engine via controller frames while exercising selections, camera modes & pause/resume
    let stepsDone = 0;
    let t = 0;
    controller.tickFrame(t); // initializes lastFrameTimestampMs
    while (stepsDone < 2400) {
      t += 50; // 0.05s real * 10x = 0.5s sim = 10 steps per frame
      stepsDone += controller.tickFrame(t);

      if (stepsDone === 100) {
        controller.selectEntity({ kind: 'flower', id: firstFlowerId });
        controller.setCameraMode('follow');
      } else if (stepsDone === 300) {
        controller.setCameraMode('overhead');
      } else if (stepsDone === 600) {
        controller.selectEntity({ kind: 'bee', id: firstBeeId });
        controller.setCameraMode('follow');
      } else if (stepsDone === 900) {
        controller.pause();
        controller.selectEntity({ kind: 'hive', id: firstHiveId });
        controller.tickFrame(t + 50); // paused render frame
        controller.setCameraMode('free');
        controller.play();
        t += 50;
        controller.tickFrame(t); // re-anchor frame timestamp after play()
      } else if (stepsDone === 1500) {
        controller.selectEntity(null);
      }
    }

    headless.stepMany(stepsDone);

    const diff = findFirstCanonicalDifference(
      toCanonicalState(headless.getSnapshot(), headless.getStatisticsHistory()),
      toCanonicalState(presented.getSnapshot(), presented.getStatisticsHistory()),
    );
    expect(diff).toBeNull();

    controller.dispose();
    synchronizer.dispose();
  });

  it('V2-CAM-07..09: displays accurate flower dispersal ring, bee detection ring & assigned-hive highlight, hides external ring for resting bee, cleans up on clear/death/restart, and never intercepts picks', () => {
    const customDispersal = 7.5;
    const engine = createRealEngine({
      seed: 'v2-indicators',
      config: { placement: { maxSeedDispersalRadius: customDispersal } },
    });
    const snap0 = engine.getSnapshot();
    const synchronizer = new SceneSynchronizer(snap0.config);
    synchronizer.sync(snap0);

    // Verify none of the indicator meshes are in getPickableObjects() and all have no-op raycast
    const pickables = synchronizer.getPickableObjects();
    expect(pickables).not.toContain(synchronizer.selectionHighlight.mesh);
    expect(pickables).not.toContain(synchronizer.radiusIndicator.mesh);
    expect(pickables).not.toContain(synchronizer.assignedHiveHighlight.mesh);
    const raycaster = new THREE.Raycaster(new THREE.Vector3(50, 20, 50), new THREE.Vector3(0, -1, 0));
    const hits: THREE.Intersection[] = [];
    synchronizer.radiusIndicator.mesh.raycast(raycaster, hits);
    synchronizer.assignedHiveHighlight.mesh.raycast(raycaster, hits);
    synchronizer.selectionHighlight.mesh.raycast(raycaster, hits);
    expect(hits).toEqual([]);

    // V2-CAM-07: Selected flower -> dispersal ring centred on flower with configured dispersal radius
    const flower = Array.from(snap0.flowers.values())[0]!;
    synchronizer.setSelectedEntity({ kind: 'flower', id: flower.id });
    expect(synchronizer.radiusIndicator.mesh.visible).toBe(true);
    expect(synchronizer.radiusIndicator.kind).toBe('dispersal');
    expect(synchronizer.radiusIndicator.radius).toBeCloseTo(customDispersal, 6);
    expect(synchronizer.radiusIndicator.mesh.position.x).toBeCloseTo(flower.position.x, 4);
    expect(synchronizer.radiusIndicator.mesh.position.z).toBeCloseTo(flower.position.z, 4);
    expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(false);

    // V2-CAM-08: Selected active bee -> detection ring matches shared formula, tracks position, highlights ONLY assigned hive
    const bee = Array.from(snap0.bees.values())[0]!;
    const expectedDetectionRadius = oracleWorldDetectionRadius(bee.genome.detectionRadius);
    synchronizer.setSelectedEntity({ kind: 'bee', id: bee.id });
    expect(synchronizer.radiusIndicator.mesh.visible).toBe(true);
    expect(synchronizer.radiusIndicator.kind).toBe('detection');
    expect(synchronizer.radiusIndicator.radius).toBeCloseTo(expectedDetectionRadius, 6);
    expect(synchronizer.radiusIndicator.mesh.position.x).toBeCloseTo(bee.position.x, 4);
    expect(synchronizer.radiusIndicator.mesh.position.z).toBeCloseTo(bee.position.z, 4);
    expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(true);
    expect(synchronizer.assignedHiveHighlight.hiveId).toBe(bee.hiveId);

    // Advance 20 steps -> bee moves -> detection ring tracks updated bee position
    engine.stepMany(20);
    const snap20 = engine.getSnapshot();
    const movedBee = snap20.bees.get(bee.id)!;
    synchronizer.sync(snap20);
    expect(synchronizer.radiusIndicator.mesh.position.x).toBeCloseTo(movedBee.position.x, 4);
    expect(synchronizer.radiusIndicator.mesh.position.z).toBeCloseTo(movedBee.position.z, 4);

    // Advance to midnight (step 2100) and select a resting bee -> hive highlight stays, external ring hidden!
    engine.stepMany(2100 - 20);
    const snapMidnight = engine.getSnapshot();
    synchronizer.sync(snapMidnight);
    const restingBee = Array.from(snapMidnight.bees.values()).find((b) => b.state === 'resting_in_hive');
    expect(restingBee).toBeDefined();
    if (restingBee) {
      synchronizer.setSelectedEntity({ kind: 'bee', id: restingBee.id });
      expect(synchronizer.selectionHighlight.mesh.visible).toBe(false);
      expect(synchronizer.radiusIndicator.mesh.visible).toBe(false);
      expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(true);
      expect(synchronizer.assignedHiveHighlight.hiveId).toBe(restingBee.hiveId);

      // Indicator meshes never intercept raycast picking even if passed to pickEntityFromIntersections
      const hiveObj = synchronizer.getEntityObject({ kind: 'hive', id: restingBee.hiveId })!;
      const hiveMesh = hiveObj.children.find((c): c is THREE.Mesh => c instanceof THREE.Mesh)!;
      const picked = pickEntityFromIntersections([
        { distance: 0.5, point: new THREE.Vector3(), object: synchronizer.assignedHiveHighlight.mesh },
        { distance: 0.8, point: new THREE.Vector3(), object: synchronizer.radiusIndicator.mesh },
        { distance: 2.0, point: new THREE.Vector3(), object: hiveMesh },
      ]);
      expect(picked).toEqual({ kind: 'hive', id: restingBee.hiveId });

      // Sunrise wake (step 2400) -> resting bee wakes -> detection ring reappears!
      engine.stepMany(300);
      const snapSunrise = engine.getSnapshot();
      synchronizer.sync(snapSunrise);
      if (snapSunrise.bees.has(restingBee.id)) {
        expect(synchronizer.radiusIndicator.mesh.visible).toBe(true);
        expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(true);
      }
    }

    // V2-CAM-09: Clearing selection removes all indicators
    synchronizer.setSelectedEntity(null);
    expect(synchronizer.selectionHighlight.mesh.visible).toBe(false);
    expect(synchronizer.radiusIndicator.mesh.visible).toBe(false);
    expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(false);

    // Target death (flower expires at 3 days = step 7200) cleans up stale indicators
    const livingFlower = Array.from(engine.getSnapshot().flowers.values()).find((f) => f.birthTime === 0);
    if (livingFlower) {
      synchronizer.setSelectedEntity({ kind: 'flower', id: livingFlower.id });
      expect(synchronizer.radiusIndicator.mesh.visible).toBe(true);
      engine.stepMany(7200 - engine.getSnapshot().clock.stepCount);
      synchronizer.sync(engine.getSnapshot());
      expect(engine.getSnapshot().flowers.has(livingFlower.id)).toBe(false);
      expect(synchronizer.radiusIndicator.mesh.visible).toBe(false);
      expect(synchronizer.selectionHighlight.mesh.visible).toBe(false);
    }

    // Restart removes all indicators
    const anyHiveId = Array.from(engine.getSnapshot().hives.keys())[0]!;
    synchronizer.setSelectedEntity({ kind: 'hive', id: anyHiveId });
    expect(synchronizer.selectionHighlight.mesh.visible).toBe(true);
    engine.reset();
    synchronizer.reset(engine.getSnapshot());
    expect(synchronizer.getSelectedEntity()).toBeNull();
    expect(synchronizer.selectionHighlight.mesh.visible).toBe(false);
    expect(synchronizer.radiusIndicator.mesh.visible).toBe(false);
    expect(synchronizer.assignedHiveHighlight.mesh.visible).toBe(false);

    synchronizer.dispose();
  });
});
