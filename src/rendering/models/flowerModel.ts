import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { getFlowerRadius } from '../../shared/math.ts';
import type {
  DeepReadonly,
  EntitySelection,
  ReadonlyFlower,
  SimulationConfig,
} from '../../shared/types.ts';
import { getTerrainElevation } from '../environment/terrain.ts';
import { ModelResourcePool } from './sharedResources.ts';

const PETAL_COUNT = 8;
// Petal geometry parameters in unit-radius space:
// centerOffset + radialSemiAxis = 1.0 and radialSemiAxis > tangentialSemiAxis
// guarantees every petal vertex lies strictly within r <= 1.0 and cardinal tips touch r = 1.0.
const PETAL_CENTER_OFFSET = 0.65;
const PETAL_RADIAL_SEMI_AXIS = 0.35;
const PETAL_TANGENTIAL_SEMI_AXIS = 0.22;
const PETAL_THICKNESS_SEMI_AXIS = 0.06;

/** Measured horizontal footprint of a 3D model relative to its local origin. */
export interface HorizontalFootprintMeasurement {
  readonly widthX: number;
  readonly widthZ: number;
  readonly maxRadialDistance: number;
}

/**
 * Computes the exact horizontal X/Z spans and maximum radial distance of all
 * mesh vertices in an object hierarchy relative to the root's position.
 */
export function measureHorizontalFootprint(
  root: THREE.Object3D,
): HorizontalFootprintMeasurement {
  root.updateMatrixWorld(true);
  const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const localVertex = new THREE.Vector3();

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let maxRadialSq = 0;

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) {
      return;
    }
    const positionAttr = child.geometry.attributes.position;
    if (!positionAttr) {
      return;
    }
    const toRoot = new THREE.Matrix4().multiplyMatrices(
      rootInverse,
      child.matrixWorld,
    );

    for (let i = 0; i < positionAttr.count; i += 1) {
      localVertex.fromBufferAttribute(positionAttr, i).applyMatrix4(toRoot);
      if (localVertex.x < minX) minX = localVertex.x;
      if (localVertex.x > maxX) maxX = localVertex.x;
      if (localVertex.z < minZ) minZ = localVertex.z;
      if (localVertex.z > maxZ) maxZ = localVertex.z;
      const rSq = localVertex.x * localVertex.x + localVertex.z * localVertex.z;
      if (rSq > maxRadialSq) {
        maxRadialSq = rSq;
      }
    }
  });

  if (!Number.isFinite(minX)) {
    return { widthX: 0, widthZ: 0, maxRadialDistance: 0 };
  }

  return {
    widthX: maxX - minX,
    widthZ: maxZ - minZ,
    maxRadialDistance: Math.sqrt(maxRadialSq),
  };
}

/**
 * Builds a procedural flower mesh hierarchy matching DESIGN.md §13.3 and §2.2:
 * green stem, simple leaves, central floral disc, and 8 petals coloured directly
 * from `flower.genome.color`.
 *
 * The visible horizontal diameter equals `getFlowerWidth(petalSize, config)`
 * (`0.4 * petalSize`) and all vertices stay strictly within radius `0.2 * petalSize`.
 */
export function createFlowerModel(
  flower: ReadonlyFlower,
  pool: ModelResourcePool,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `flower:${flower.id}`;

  const targetRadius = getFlowerRadius(
    flower.genome.petalSize,
    config as SimulationConfig,
  );
  const stemHeight = 0.35 + 0.11 * flower.genome.petalSize;

  const { key: petalColorKey, material: petalMaterial } =
    pool.acquirePetalMaterial(flower.genome.color);

  const selection: EntitySelection = { kind: 'flower', id: flower.id };
  root.userData.entitySelection = selection;
  root.userData.petalColorKey = petalColorKey;
  root.userData.footprintRadius = targetRadius;

  // Green stem
  const stem = new THREE.Mesh(pool.flowerStemGeometry, pool.flowerStemMaterial);
  stem.name = 'flower-stem';
  stem.scale.set(targetRadius, stemHeight, targetRadius);
  stem.position.set(0, stemHeight / 2, 0);
  stem.castShadow = true;
  stem.receiveShadow = true;
  root.add(stem);

  // Two simple leaves well inside the flower's horizontal footprint
  const leafOffset = 0.24 * targetRadius;
  const leafScaleX = 0.22 * targetRadius;
  const leafScaleY = Math.max(0.025, 0.04 * stemHeight);
  const leafScaleZ = 0.11 * targetRadius;

  const leftLeaf = new THREE.Mesh(
    pool.flowerUnitSphereGeometry,
    pool.flowerLeafMaterial,
  );
  leftLeaf.name = 'flower-leaf-1';
  leftLeaf.scale.set(leafScaleX, leafScaleY, leafScaleZ);
  leftLeaf.position.set(leafOffset, stemHeight * 0.45, 0);
  leftLeaf.rotation.z = 0.28;
  root.add(leftLeaf);

  const rightLeaf = new THREE.Mesh(
    pool.flowerUnitSphereGeometry,
    pool.flowerLeafMaterial,
  );
  rightLeaf.name = 'flower-leaf-2';
  rightLeaf.scale.set(leafScaleX, leafScaleY, leafScaleZ);
  rightLeaf.position.set(-leafOffset, stemHeight * 0.52, 0);
  rightLeaf.rotation.z = -0.28;
  root.add(rightLeaf);

  // Central floral structure
  const center = new THREE.Mesh(
    pool.flowerUnitSphereGeometry,
    pool.flowerCenterMaterial,
  );
  center.name = 'flower-center';
  center.scale.set(
    0.34 * targetRadius,
    0.13 * targetRadius,
    0.34 * targetRadius,
  );
  center.position.set(0, stemHeight + 0.04 * targetRadius, 0);
  center.castShadow = true;
  root.add(center);

  // 8 radially symmetric petals reaching exact radius `targetRadius`
  const petalY = stemHeight + 0.02 * targetRadius;
  const petalCenterDist = PETAL_CENTER_OFFSET * targetRadius;
  const petalScaleX = PETAL_RADIAL_SEMI_AXIS * targetRadius;
  const petalScaleY = PETAL_THICKNESS_SEMI_AXIS * targetRadius;
  const petalScaleZ = PETAL_TANGENTIAL_SEMI_AXIS * targetRadius;

  for (let i = 0; i < PETAL_COUNT; i += 1) {
    const angle = (i * Math.PI * 2) / PETAL_COUNT;
    const petal = new THREE.Mesh(pool.flowerUnitSphereGeometry, petalMaterial);
    petal.name = `flower-petal-${i}`;
    petal.scale.set(petalScaleX, petalScaleY, petalScaleZ);
    petal.position.set(
      Math.cos(angle) * petalCenterDist,
      petalY,
      Math.sin(angle) * petalCenterDist,
    );
    petal.rotation.y = -angle;
    petal.castShadow = true;
    petal.receiveShadow = true;
    root.add(petal);
  }

  const terrainY = getTerrainElevation(
    flower.position.x,
    flower.position.z,
    config,
  );
  root.position.set(flower.position.x, terrainY, flower.position.z);

  return root;
}
