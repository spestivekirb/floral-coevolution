import * as THREE from 'three';
import type { EntityId } from '../../shared/types.ts';
import { ModelResourcePool } from './sharedResources.ts';

export type RadiusIndicatorKind = 'dispersal' | 'detection';

function disableRaycast(): void {
  // Visual-aid indicators must never intercept pointer raycasting.
}

/**
 * Purely cosmetic highlight ring positioned around the currently selected entity.
 */
export class SelectionHighlight {
  readonly mesh: THREE.Mesh;

  constructor(pool: ModelResourcePool) {
    this.mesh = new THREE.Mesh(
      pool.selectionRingGeometry,
      pool.selectionRingMaterial,
    );
    this.mesh.name = 'selection-highlight';
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
    this.mesh.userData.isHighlight = true;
    this.mesh.userData.isSelectionIndicator = true;
    this.mesh.raycast = disableRaycast;
  }

  showAt(position: THREE.Vector3, radius: number, yOffset = 0.08): void {
    const safeRadius = Math.max(0.35, radius);
    this.mesh.position.set(position.x, position.y + yOffset, position.z);
    this.mesh.scale.set(safeRadius, safeRadius, safeRadius);
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}

/**
 * Non-pickable circular indicator showing either a selected flower's configured
 * seed dispersal radius or a selected bee's world detection radius.
 */
export class RadiusIndicator {
  readonly mesh: THREE.Mesh;

  private readonly dispersalMaterial: THREE.MeshBasicMaterial;
  private readonly detectionMaterial: THREE.MeshBasicMaterial;
  private currentKind: RadiusIndicatorKind | null = null;
  private currentRadius = 0;

  constructor(pool: ModelResourcePool) {
    this.dispersalMaterial = pool.dispersalRingMaterial;
    this.detectionMaterial = pool.detectionRingMaterial;
    this.mesh = new THREE.Mesh(
      pool.radiusRingGeometry,
      this.dispersalMaterial,
    );
    this.mesh.name = 'selection-radius-indicator';
    this.mesh.visible = false;
    this.mesh.renderOrder = 9;
    this.mesh.userData.isHighlight = true;
    this.mesh.userData.isSelectionIndicator = true;
    this.mesh.raycast = disableRaycast;
  }

  get kind(): RadiusIndicatorKind | null {
    return this.mesh.visible ? this.currentKind : null;
  }

  get radius(): number {
    return this.mesh.visible ? this.currentRadius : 0;
  }

  showAt(
    position: THREE.Vector3,
    radius: number,
    kind: RadiusIndicatorKind,
    yOffset = 0.12,
  ): void {
    if (!Number.isFinite(radius) || radius <= 0) {
      this.hide();
      return;
    }
    this.currentKind = kind;
    this.currentRadius = radius;
    this.mesh.material =
      kind === 'dispersal' ? this.dispersalMaterial : this.detectionMaterial;
    this.mesh.position.set(position.x, position.y + yOffset, position.z);
    this.mesh.scale.set(radius, 1, radius);
    this.mesh.userData.indicatorKind = kind;
    this.mesh.userData.indicatorRadius = radius;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
    this.currentKind = null;
    this.currentRadius = 0;
    this.mesh.userData.indicatorKind = null;
    this.mesh.userData.indicatorRadius = 0;
  }
}

/**
 * Non-pickable highlight placed around a selected bee's assigned home hive,
 * visually distinct from the primary selection ring.
 */
export class AssignedHiveHighlight {
  readonly mesh: THREE.Mesh;
  private currentHiveId: EntityId | null = null;

  constructor(pool: ModelResourcePool) {
    this.mesh = new THREE.Mesh(
      pool.selectionRingGeometry,
      pool.assignedHiveRingMaterial,
    );
    this.mesh.name = 'assigned-hive-highlight';
    this.mesh.visible = false;
    this.mesh.renderOrder = 10;
    this.mesh.userData.isHighlight = true;
    this.mesh.userData.isSelectionIndicator = true;
    this.mesh.raycast = disableRaycast;
  }

  get hiveId(): EntityId | null {
    return this.mesh.visible ? this.currentHiveId : null;
  }

  showAt(
    hiveId: EntityId,
    position: THREE.Vector3,
    radius: number,
    yOffset = 0.1,
  ): void {
    const safeRadius = Math.max(0.5, radius);
    this.currentHiveId = hiveId;
    this.mesh.position.set(position.x, position.y + yOffset, position.z);
    this.mesh.scale.set(safeRadius, safeRadius, safeRadius);
    this.mesh.userData.assignedHiveId = hiveId;
    this.mesh.visible = true;
  }

  hide(): void {
    this.mesh.visible = false;
    this.currentHiveId = null;
    this.mesh.userData.assignedHiveId = null;
  }
}
