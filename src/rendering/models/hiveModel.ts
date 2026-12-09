import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  DeepReadonly,
  EntitySelection,
  ReadonlyHive,
  SimulationConfig,
} from '../../shared/types.ts';
import { getTerrainElevation } from '../environment/terrain.ts';
import { ModelResourcePool } from './sharedResources.ts';

/**
 * Builds a stylized procedural beehive structure matching DESIGN.md §13.4.
 *
 * The model stays strictly within `hive.radius` horizontally, sits grounded on
 * the terrain, and is tagged for raycast selection.
 */
export function createHiveModel(
  hive: ReadonlyHive,
  pool: ModelResourcePool,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `hive:${hive.id}`;

  const r = hive.radius;
  const selection: EntitySelection = { kind: 'hive', id: hive.id };
  root.userData.entitySelection = selection;
  root.userData.footprintRadius = r;

  // Wooden base stand
  const base = new THREE.Mesh(pool.hiveBaseGeometry, pool.hiveBaseMaterial);
  base.name = 'hive-base';
  base.scale.set(r, 1, r);
  base.position.set(0, 0.13, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  root.add(base);

  // Stacked tapered skep tiers
  const tierSpecs: readonly {
    name: string;
    y: number;
    radiusScale: number;
    useBandMaterial: boolean;
  }[] = [
    { name: 'hive-tier-1', y: 0.45, radiusScale: 0.88, useBandMaterial: false },
    { name: 'hive-tier-2', y: 0.85, radiusScale: 0.82, useBandMaterial: true },
    { name: 'hive-tier-3', y: 1.25, radiusScale: 0.72, useBandMaterial: false },
    { name: 'hive-tier-4', y: 1.62, radiusScale: 0.56, useBandMaterial: true },
  ];

  for (const spec of tierSpecs) {
    const tier = new THREE.Mesh(
      pool.hiveTierGeometry,
      spec.useBandMaterial ? pool.hiveBandMaterial : pool.hiveBodyMaterial,
    );
    tier.name = spec.name;
    tier.scale.set(r * spec.radiusScale, 1, r * spec.radiusScale);
    tier.position.set(0, spec.y, 0);
    tier.castShadow = true;
    tier.receiveShadow = true;
    root.add(tier);
  }

  // Dome cap
  const cap = new THREE.Mesh(pool.hiveCapGeometry, pool.hiveBodyMaterial);
  cap.name = 'hive-cap';
  cap.scale.set(r * 0.54, r * 0.35, r * 0.54);
  cap.position.set(0, 1.82, 0);
  cap.castShadow = true;
  cap.receiveShadow = true;
  root.add(cap);

  // Dark arched entrance portal facing +Z
  const entrance = new THREE.Mesh(
    pool.hiveEntranceGeometry,
    pool.hiveEntranceMaterial,
  );
  entrance.name = 'hive-entrance';
  entrance.rotation.x = Math.PI / 2;
  entrance.scale.set(r * 0.85, 1, r * 0.85);
  entrance.position.set(0, 0.48, r * 0.82);
  root.add(entrance);

  const terrainY = getTerrainElevation(hive.position.x, hive.position.z, config);
  root.position.set(hive.position.x, terrainY, hive.position.z);

  return root;
}
