import * as THREE from 'three';
import { ModelResourcePool } from './sharedResources.ts';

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
