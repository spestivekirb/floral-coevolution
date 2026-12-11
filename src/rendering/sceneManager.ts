import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../shared/config.ts';
import { getWorldDetectionRadius } from '../shared/math.ts';
import type {
  DeepReadonly,
  EntityId,
  EntitySelection,
  SimulationConfig,
  SimulationSnapshot,
} from '../shared/types.ts';
import {
  EnvironmentRig,
  type LightingState,
} from './environment/index.ts';
import {
  AssignedHiveHighlight,
  createBeeModel,
  createFlowerModel,
  createHiveModel,
  ModelResourcePool,
  RadiusIndicator,
  SelectionHighlight,
  updateBeeTransform,
  type ResourcePoolStats,
} from './models/index.ts';

export interface SceneEntityCounts {
  readonly hives: number;
  readonly flowers: number;
  readonly bees: number;
}

/**
 * Presentation-only snapshot of a selected entity's current 3D transform used
 * by CameraController for entity pivots and follow mode.
 */
export interface CameraTargetInfo {
  readonly selection: EntitySelection;
  readonly position: THREE.Vector3;
  readonly visible: boolean;
  readonly footprintRadius: number;
  /** Rendered Three.js Y-axis yaw for bees (local forward +Z). */
  readonly renderedYaw?: number;
  /** World position of the assigned hive when selection is a bee. */
  readonly assignedHivePosition?: THREE.Vector3;
}

/**
 * Headless-compatible Three.js scene synchronizer.
 *
 * Maintains a 1:1 mapping from simulation entity IDs to Three.js object groups,
 * drives cosmetic day/night lighting from `snapshot.clock.timeOfDay`, and manages
 * resource reuse/disposal without requiring a WebGL context or browser DOM.
 */
export class SceneSynchronizer {
  readonly scene: THREE.Scene;
  readonly resourcePool: ModelResourcePool;
  readonly selectionHighlight: SelectionHighlight;
  readonly radiusIndicator: RadiusIndicator;
  readonly assignedHiveHighlight: AssignedHiveHighlight;

  private environment: EnvironmentRig;
  private environmentConfigSignature: string;
  private lastConfig: DeepReadonly<SimulationConfig>;
  private lastSnapshot: SimulationSnapshot | null = null;
  private readonly hivesGroup = new THREE.Group();
  private readonly flowersGroup = new THREE.Group();
  private readonly beesGroup = new THREE.Group();

  private readonly hiveMeshes = new Map<EntityId, THREE.Group>();
  private readonly flowerMeshes = new Map<EntityId, THREE.Group>();
  private readonly beeMeshes = new Map<EntityId, THREE.Group>();

  private selectedEntity: EntitySelection | null = null;
  private disposed = false;

  constructor(
    config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
  ) {
    this.scene = new THREE.Scene();
    this.resourcePool = new ModelResourcePool();
    this.lastConfig = config;
    this.environment = new EnvironmentRig(this.scene, config);
    this.environmentConfigSignature = getEnvironmentSignature(config);

    this.hivesGroup.name = 'hives';
    this.flowersGroup.name = 'flowers';
    this.beesGroup.name = 'bees';

    this.scene.add(this.hivesGroup);
    this.scene.add(this.flowersGroup);
    this.scene.add(this.beesGroup);

    this.selectionHighlight = new SelectionHighlight(this.resourcePool);
    this.radiusIndicator = new RadiusIndicator(this.resourcePool);
    this.assignedHiveHighlight = new AssignedHiveHighlight(this.resourcePool);
    this.scene.add(this.selectionHighlight.mesh);
    this.scene.add(this.radiusIndicator.mesh);
    this.scene.add(this.assignedHiveHighlight.mesh);
  }

  /**
   * Synchronizes the Three.js scene with the read-only SimulationSnapshot.
   * Adds newborn entities, removes dead entities, updates bee positions/headings,
   * and updates cosmetic day/night lighting.
   */
  sync(snapshot: SimulationSnapshot): void {
    if (this.disposed) {
      return;
    }

    this.lastSnapshot = snapshot;
    this.lastConfig = snapshot.config;
    this.environment.updateLighting(snapshot.clock.timeOfDay, snapshot.config);

    // 1. Synchronize hives
    for (const [id, group] of this.hiveMeshes) {
      if (!snapshot.hives.has(id)) {
        this.hivesGroup.remove(group);
        this.hiveMeshes.delete(id);
      }
    }
    for (const [id, hive] of snapshot.hives) {
      if (!this.hiveMeshes.has(id)) {
        const model = createHiveModel(hive, this.resourcePool, snapshot.config);
        this.hiveMeshes.set(id, model);
        this.hivesGroup.add(model);
      }
    }

    // 2. Synchronize flowers
    for (const [id, group] of this.flowerMeshes) {
      if (!snapshot.flowers.has(id)) {
        const colorKey = group.userData.petalColorKey;
        if (typeof colorKey === 'string') {
          this.resourcePool.releasePetalMaterial(colorKey);
        }
        this.flowersGroup.remove(group);
        this.flowerMeshes.delete(id);
      }
    }
    for (const [id, flower] of snapshot.flowers) {
      if (!this.flowerMeshes.has(id)) {
        const model = createFlowerModel(
          flower,
          this.resourcePool,
          snapshot.config,
        );
        this.flowerMeshes.set(id, model);
        this.flowersGroup.add(model);
      }
    }

    // 3. Synchronize bees
    for (const [id, group] of this.beeMeshes) {
      if (!snapshot.bees.has(id)) {
        this.beesGroup.remove(group);
        this.beeMeshes.delete(id);
      }
    }
    for (const [id, bee] of snapshot.bees) {
      let model = this.beeMeshes.get(id);
      if (!model) {
        model = createBeeModel(bee, this.resourcePool, snapshot.config);
        this.beeMeshes.set(id, model);
        this.beesGroup.add(model);
      } else {
        updateBeeTransform(model, bee, snapshot.config);
      }
    }

    this.updateSelectionHighlight();
  }

  setSelectedEntity(selection: EntitySelection | null): void {
    this.selectedEntity = selection
      ? { kind: selection.kind, id: selection.id }
      : null;
    this.updateSelectionHighlight();
  }

  getSelectedEntity(): EntitySelection | null {
    return this.selectedEntity;
  }

  /**
   * Clears all organism meshes and per-flower materials, rebuilds environment if
   * terrain dimensions changed, and synchronizes the new simulation world.
   */
  reset(snapshot: SimulationSnapshot): void {
    if (this.disposed) {
      return;
    }

    this.clearEntities();
    this.lastSnapshot = null;
    this.selectedEntity = null;
    this.hideAllSelectionIndicators();

    const nextSignature = getEnvironmentSignature(snapshot.config);
    if (nextSignature !== this.environmentConfigSignature) {
      this.environment.dispose();
      this.environment = new EnvironmentRig(this.scene, snapshot.config);
      this.environmentConfigSignature = nextSignature;
    }

    this.sync(snapshot);
  }

  getPickableObjects(): readonly THREE.Object3D[] {
    return [this.beesGroup, this.flowersGroup, this.hivesGroup];
  }

  /**
   * Returns the live bee object groups for viewport-space near-miss bee picking.
   */
  getBeeObjects(): readonly THREE.Object3D[] {
    return this.beesGroup.children;
  }

  getEntityObject(selection: EntitySelection): THREE.Group | undefined {
    switch (selection.kind) {
      case 'bee':
        return this.beeMeshes.get(selection.id);
      case 'flower':
        return this.flowerMeshes.get(selection.id);
      case 'hive':
        return this.hiveMeshes.get(selection.id);
    }
  }

  /**
   * Resolves current world transform metadata for the given entity selection
   * so CameraController can compute pivots and follow poses without mutating
   * simulation state.
   */
  getCameraTargetInfo(
    selection: EntitySelection | null = this.selectedEntity,
  ): CameraTargetInfo | null {
    if (selection === null) {
      return null;
    }
    const target = this.getEntityObject(selection);
    if (!target) {
      return null;
    }

    const footprintRadius =
      typeof target.userData.footprintRadius === 'number'
        ? target.userData.footprintRadius
        : selection.kind === 'bee'
          ? 0.4
          : 1.0;

    if (selection.kind === 'bee') {
      const beeData = this.lastSnapshot?.bees.get(selection.id);
      const hiveObj = beeData ? this.hiveMeshes.get(beeData.hiveId) : undefined;
      return {
        selection: { kind: 'bee', id: selection.id },
        position: target.position.clone(),
        visible: target.visible,
        footprintRadius,
        renderedYaw: target.rotation.y,
        assignedHivePosition: hiveObj ? hiveObj.position.clone() : undefined,
      };
    }

    return {
      selection: { kind: selection.kind, id: selection.id },
      position: target.position.clone(),
      visible: target.visible,
      footprintRadius,
    };
  }

  getEntityCounts(): SceneEntityCounts {
    return {
      hives: this.hiveMeshes.size,
      flowers: this.flowerMeshes.size,
      bees: this.beeMeshes.size,
    };
  }

  getLightingState(): LightingState {
    return this.environment.getLightingState();
  }

  getResourceStats(): ResourcePoolStats {
    return this.resourcePool.getStats();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.clearEntities();
    this.lastSnapshot = null;
    this.selectedEntity = null;
    this.hideAllSelectionIndicators();

    this.scene.remove(this.hivesGroup);
    this.scene.remove(this.flowersGroup);
    this.scene.remove(this.beesGroup);
    this.scene.remove(this.selectionHighlight.mesh);
    this.scene.remove(this.radiusIndicator.mesh);
    this.scene.remove(this.assignedHiveHighlight.mesh);

    this.environment.dispose();
    this.resourcePool.dispose();
    this.disposed = true;
  }

  private clearEntities(): void {
    for (const group of this.hiveMeshes.values()) {
      this.hivesGroup.remove(group);
    }
    this.hiveMeshes.clear();

    for (const group of this.flowerMeshes.values()) {
      this.flowersGroup.remove(group);
    }
    this.flowerMeshes.clear();
    this.resourcePool.clearPetalMaterials();

    for (const group of this.beeMeshes.values()) {
      this.beesGroup.remove(group);
    }
    this.beeMeshes.clear();
  }

  private hideAllSelectionIndicators(): void {
    this.selectionHighlight.hide();
    this.radiusIndicator.hide();
    this.assignedHiveHighlight.hide();
  }

  private updateSelectionHighlight(): void {
    if (this.selectedEntity === null) {
      this.hideAllSelectionIndicators();
      return;
    }

    const target = this.getEntityObject(this.selectedEntity);
    if (!target) {
      this.hideAllSelectionIndicators();
      return;
    }

    const config = this.lastSnapshot?.config ?? this.lastConfig;

    if (this.selectedEntity.kind === 'bee') {
      const beeData = this.lastSnapshot?.bees.get(this.selectedEntity.id);
      const hiveId = beeData?.hiveId;
      const hiveObj = hiveId ? this.hiveMeshes.get(hiveId) : undefined;

      if (hiveId && hiveObj && hiveObj.visible) {
        const hiveFootprintRadius =
          typeof hiveObj.userData.footprintRadius === 'number'
            ? hiveObj.userData.footprintRadius
            : config.environment.hiveRadius;
        this.assignedHiveHighlight.showAt(
          hiveId,
          hiveObj.position,
          hiveFootprintRadius + 0.32,
          0.1,
        );
      } else {
        this.assignedHiveHighlight.hide();
      }

      if (!target.visible) {
        // Resting bee: keep assigned hive highlight without revealing bee or external ring.
        this.selectionHighlight.hide();
        this.radiusIndicator.hide();
        return;
      }

      this.selectionHighlight.showAt(target.position, 0.55, 0);
      if (beeData) {
        const detectionRadius = getWorldDetectionRadius(
          beeData.genome.detectionRadius,
          config as SimulationConfig,
        );
        this.radiusIndicator.showAt(
          target.position,
          detectionRadius,
          'detection',
          0,
        );
      } else {
        this.radiusIndicator.hide();
      }
      return;
    }

    this.assignedHiveHighlight.hide();

    if (!target.visible) {
      this.selectionHighlight.hide();
      this.radiusIndicator.hide();
      return;
    }

    const footprintRadius =
      typeof target.userData.footprintRadius === 'number'
        ? target.userData.footprintRadius
        : 1.0;
    this.selectionHighlight.showAt(target.position, footprintRadius + 0.18, 0.08);

    if (this.selectedEntity.kind === 'flower') {
      this.radiusIndicator.showAt(
        target.position,
        config.placement.maxSeedDispersalRadius,
        'dispersal',
        0.12,
      );
    } else {
      this.radiusIndicator.hide();
    }
  }
}

function getEnvironmentSignature(config: DeepReadonly<SimulationConfig>): string {
  const { fieldWidth, fieldLength, minTerrainElevation, maxTerrainElevation } =
    config.environment;
  return `${fieldWidth}:${fieldLength}:${minTerrainElevation}:${maxTerrainElevation}`;
}
