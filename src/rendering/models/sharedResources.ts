import * as THREE from 'three';
import type { RgbColor } from '../../shared/types.ts';

interface RefCountedMaterial {
  readonly material: THREE.MeshStandardMaterial;
  refCount: number;
}

/** Diagnostic counts of pooled GPU resources for leak verification. */
export interface ResourcePoolStats {
  readonly sharedGeometries: number;
  readonly sharedMaterials: number;
  readonly activePetalMaterials: number;
  readonly disposed: boolean;
}

export function getPetalColorKey(color: RgbColor): string {
  return `${color.r},${color.g},${color.b}`;
}

/**
 * Shared geometry and material pool reused across all bees, flowers, hives,
 * and selection indicators to minimize GPU allocations and ensure clean disposal.
 */
export class ModelResourcePool {
  // Bee geometries
  readonly beeBodyGeometry: THREE.SphereGeometry;
  readonly beeStripeGeometry: THREE.TorusGeometry;
  readonly beeEyeGeometry: THREE.SphereGeometry;
  readonly beeAntennaGeometry: THREE.CylinderGeometry;
  readonly beeStingerGeometry: THREE.ConeGeometry;
  readonly beeWingGeometry: THREE.SphereGeometry;

  // Bee materials
  readonly beeBodyMaterial: THREE.MeshStandardMaterial;
  readonly beeDarkMaterial: THREE.MeshStandardMaterial;
  readonly beeWingMaterial: THREE.MeshStandardMaterial;

  // Flower shared geometries
  readonly flowerStemGeometry: THREE.CylinderGeometry;
  readonly flowerUnitSphereGeometry: THREE.SphereGeometry;

  // Flower shared materials
  readonly flowerStemMaterial: THREE.MeshStandardMaterial;
  readonly flowerLeafMaterial: THREE.MeshStandardMaterial;
  readonly flowerCenterMaterial: THREE.MeshStandardMaterial;

  // Hive shared geometries
  readonly hiveBaseGeometry: THREE.CylinderGeometry;
  readonly hiveTierGeometry: THREE.CylinderGeometry;
  readonly hiveCapGeometry: THREE.SphereGeometry;
  readonly hiveEntranceGeometry: THREE.CylinderGeometry;

  // Hive shared materials
  readonly hiveBaseMaterial: THREE.MeshStandardMaterial;
  readonly hiveBodyMaterial: THREE.MeshStandardMaterial;
  readonly hiveBandMaterial: THREE.MeshStandardMaterial;
  readonly hiveEntranceMaterial: THREE.MeshStandardMaterial;

  // Selection highlight & indicator shared resources
  readonly selectionRingGeometry: THREE.TorusGeometry;
  readonly selectionRingMaterial: THREE.MeshBasicMaterial;
  readonly radiusRingGeometry: THREE.TorusGeometry;
  readonly dispersalRingMaterial: THREE.MeshBasicMaterial;
  readonly detectionRingMaterial: THREE.MeshBasicMaterial;
  readonly assignedHiveRingMaterial: THREE.MeshBasicMaterial;

  private readonly sharedGeometries: THREE.BufferGeometry[];
  private readonly sharedMaterials: THREE.Material[];
  private readonly petalMaterials = new Map<string, RefCountedMaterial>();
  private disposed = false;

  constructor() {
    // Bee geometries
    this.beeBodyGeometry = new THREE.SphereGeometry(1, 14, 10);
    this.beeStripeGeometry = new THREE.TorusGeometry(1, 0.13, 8, 18);
    this.beeEyeGeometry = new THREE.SphereGeometry(0.055, 8, 8);
    this.beeAntennaGeometry = new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6);
    this.beeStingerGeometry = new THREE.ConeGeometry(0.04, 0.15, 6);
    this.beeWingGeometry = new THREE.SphereGeometry(1, 10, 8);

    // Bee materials
    this.beeBodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xf5c518,
      roughness: 0.55,
      metalness: 0.05,
    });
    this.beeDarkMaterial = new THREE.MeshStandardMaterial({
      color: 0x1a1817,
      roughness: 0.65,
      metalness: 0.05,
    });
    this.beeWingMaterial = new THREE.MeshStandardMaterial({
      color: 0xeef7ff,
      transparent: true,
      opacity: 0.45,
      roughness: 0.2,
      metalness: 0.05,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    // Flower geometries (12x8 sphere guarantees exact vertices at +-X, +-Z tips)
    this.flowerStemGeometry = new THREE.CylinderGeometry(0.07, 0.09, 1, 8);
    this.flowerUnitSphereGeometry = new THREE.SphereGeometry(1, 12, 8);

    // Flower materials
    this.flowerStemMaterial = new THREE.MeshStandardMaterial({
      color: 0x3b8c32,
      roughness: 0.8,
      metalness: 0.0,
    });
    this.flowerLeafMaterial = new THREE.MeshStandardMaterial({
      color: 0x4ca63e,
      roughness: 0.78,
      metalness: 0.0,
    });
    this.flowerCenterMaterial = new THREE.MeshStandardMaterial({
      color: 0xf2b705,
      roughness: 0.65,
      metalness: 0.05,
    });

    // Hive geometries
    this.hiveBaseGeometry = new THREE.CylinderGeometry(0.92, 0.96, 0.26, 16);
    this.hiveTierGeometry = new THREE.CylinderGeometry(0.94, 1.0, 0.42, 16);
    this.hiveCapGeometry = new THREE.SphereGeometry(
      1,
      16,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI / 2,
    );
    this.hiveEntranceGeometry = new THREE.CylinderGeometry(0.22, 0.24, 0.22, 12);

    // Hive materials
    this.hiveBaseMaterial = new THREE.MeshStandardMaterial({
      color: 0x6b472a,
      roughness: 0.85,
      metalness: 0.0,
    });
    this.hiveBodyMaterial = new THREE.MeshStandardMaterial({
      color: 0xdba03b,
      roughness: 0.72,
      metalness: 0.02,
    });
    this.hiveBandMaterial = new THREE.MeshStandardMaterial({
      color: 0xc28529,
      roughness: 0.78,
      metalness: 0.02,
    });
    this.hiveEntranceMaterial = new THREE.MeshStandardMaterial({
      color: 0x261a12,
      roughness: 0.9,
      metalness: 0.0,
    });

    // Selection highlight & V2 indicators
    this.selectionRingGeometry = new THREE.TorusGeometry(1, 0.07, 8, 32);
    this.selectionRingGeometry.rotateX(Math.PI / 2);
    this.selectionRingMaterial = new THREE.MeshBasicMaterial({
      color: 0xfff066,
      transparent: true,
      opacity: 0.9,
    });

    this.radiusRingGeometry = new THREE.TorusGeometry(1, 0.014, 8, 64);
    this.radiusRingGeometry.rotateX(Math.PI / 2);
    this.dispersalRingMaterial = new THREE.MeshBasicMaterial({
      color: 0x5cd675,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.detectionRingMaterial = new THREE.MeshBasicMaterial({
      color: 0x38d9f5,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.assignedHiveRingMaterial = new THREE.MeshBasicMaterial({
      color: 0xff8c42,
      transparent: true,
      opacity: 0.92,
    });

    this.sharedGeometries = [
      this.beeBodyGeometry,
      this.beeStripeGeometry,
      this.beeEyeGeometry,
      this.beeAntennaGeometry,
      this.beeStingerGeometry,
      this.beeWingGeometry,
      this.flowerStemGeometry,
      this.flowerUnitSphereGeometry,
      this.hiveBaseGeometry,
      this.hiveTierGeometry,
      this.hiveCapGeometry,
      this.hiveEntranceGeometry,
      this.selectionRingGeometry,
      this.radiusRingGeometry,
    ];

    this.sharedMaterials = [
      this.beeBodyMaterial,
      this.beeDarkMaterial,
      this.beeWingMaterial,
      this.flowerStemMaterial,
      this.flowerLeafMaterial,
      this.flowerCenterMaterial,
      this.hiveBaseMaterial,
      this.hiveBodyMaterial,
      this.hiveBandMaterial,
      this.hiveEntranceMaterial,
      this.selectionRingMaterial,
      this.dispersalRingMaterial,
      this.detectionRingMaterial,
      this.assignedHiveRingMaterial,
    ];
  }

  /**
   * Acquires a ref-counted petal material matching the flower's exact RGB genome.
   */
  acquirePetalMaterial(color: RgbColor): {
    readonly key: string;
    readonly material: THREE.MeshStandardMaterial;
  } {
    const key = getPetalColorKey(color);
    const existing = this.petalMaterials.get(key);
    if (existing) {
      existing.refCount += 1;
      return { key, material: existing.material };
    }

    const threeColor = new THREE.Color().setRGB(
      color.r / 255,
      color.g / 255,
      color.b / 255,
      THREE.SRGBColorSpace,
    );
    const material = new THREE.MeshStandardMaterial({
      color: threeColor,
      roughness: 0.62,
      metalness: 0.02,
    });
    material.userData.rgbColor = { r: color.r, g: color.g, b: color.b };

    this.petalMaterials.set(key, { material, refCount: 1 });
    return { key, material };
  }

  /**
   * Releases a previously acquired petal material and disposes it when unreferenced.
   */
  releasePetalMaterial(key: string): void {
    const entry = this.petalMaterials.get(key);
    if (!entry) {
      return;
    }
    entry.refCount -= 1;
    if (entry.refCount <= 0) {
      entry.material.dispose();
      this.petalMaterials.delete(key);
    }
  }

  /**
   * Disposes all cached petal materials (e.g. during world reset).
   */
  clearPetalMaterials(): void {
    for (const entry of this.petalMaterials.values()) {
      entry.material.dispose();
    }
    this.petalMaterials.clear();
  }

  getStats(): ResourcePoolStats {
    return {
      sharedGeometries: this.disposed ? 0 : this.sharedGeometries.length,
      sharedMaterials: this.disposed ? 0 : this.sharedMaterials.length,
      activePetalMaterials: this.petalMaterials.size,
      disposed: this.disposed,
    };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.clearPetalMaterials();
    for (const geometry of this.sharedGeometries) {
      geometry.dispose();
    }
    for (const material of this.sharedMaterials) {
      material.dispose();
    }
    this.disposed = true;
  }
}
