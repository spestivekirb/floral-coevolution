import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  DeepReadonly,
  EntitySelection,
  ReadonlyBee,
  SimulationConfig,
} from '../../shared/types.ts';
import { getTerrainElevation } from '../environment/terrain.ts';
import { ModelResourcePool } from './sharedResources.ts';

const BEE_FLIGHT_HOVER_HEIGHT = 1.35;
const BEE_HANDLING_HOVER_HEIGHT = 0.85;

/**
 * Converts a simulation heading (radians in XZ where dx = cos(h), dz = sin(h))
 * to Three.js rotation.y for a bee model whose local forward axis is +Z.
 */
export function getBeeYawFromHeading(heading: number): number {
  return Math.PI / 2 - heading;
}

/**
 * Builds a procedural bee mesh hierarchy matching DESIGN.md §13.2:
 * yellow ellipsoid body, black stripes, black eyes, two antennae,
 * small stinger, and simple translucent wings.
 *
 * All bees share identical visual geometry and materials regardless of genome.
 */
export function createBeeModel(
  bee: ReadonlyBee,
  pool: ModelResourcePool,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): THREE.Group {
  const root = new THREE.Group();
  root.name = `bee:${bee.id}`;

  const selection: EntitySelection = { kind: 'bee', id: bee.id };
  root.userData.entitySelection = selection;

  // Yellow ellipsoid body oriented along +Z (forward)
  const body = new THREE.Mesh(pool.beeBodyGeometry, pool.beeBodyMaterial);
  body.name = 'bee-body';
  body.scale.set(0.22, 0.19, 0.34);
  body.castShadow = true;
  root.add(body);

  // Black stripes wrapping the torso
  const stripeSpecs: readonly { name: string; z: number; rx: number; ry: number }[] = [
    { name: 'bee-stripe-1', z: 0.08, rx: 0.215, ry: 0.186 },
    { name: 'bee-stripe-2', z: -0.05, rx: 0.218, ry: 0.188 },
    { name: 'bee-stripe-3', z: -0.17, rx: 0.19, ry: 0.165 },
  ];
  for (const spec of stripeSpecs) {
    const stripe = new THREE.Mesh(pool.beeStripeGeometry, pool.beeDarkMaterial);
    stripe.name = spec.name;
    stripe.position.set(0, 0, spec.z);
    stripe.scale.set(spec.rx, spec.ry, 0.16);
    root.add(stripe);
  }

  // Black eyes at the front (+Z)
  const leftEye = new THREE.Mesh(pool.beeEyeGeometry, pool.beeDarkMaterial);
  leftEye.name = 'bee-eye-left';
  leftEye.position.set(0.11, 0.05, 0.27);
  root.add(leftEye);

  const rightEye = new THREE.Mesh(pool.beeEyeGeometry, pool.beeDarkMaterial);
  rightEye.name = 'bee-eye-right';
  rightEye.position.set(-0.11, 0.05, 0.27);
  root.add(rightEye);

  // Two antennae extending forward and upward
  const leftAntenna = new THREE.Mesh(
    pool.beeAntennaGeometry,
    pool.beeDarkMaterial,
  );
  leftAntenna.name = 'bee-antenna-left';
  leftAntenna.position.set(0.07, 0.14, 0.34);
  leftAntenna.rotation.set(0.55, 0, -0.25);
  root.add(leftAntenna);

  const rightAntenna = new THREE.Mesh(
    pool.beeAntennaGeometry,
    pool.beeDarkMaterial,
  );
  rightAntenna.name = 'bee-antenna-right';
  rightAntenna.position.set(-0.07, 0.14, 0.34);
  rightAntenna.rotation.set(0.55, 0, 0.25);
  root.add(rightAntenna);

  // Small stinger at rear (-Z)
  const stinger = new THREE.Mesh(pool.beeStingerGeometry, pool.beeDarkMaterial);
  stinger.name = 'bee-stinger';
  stinger.position.set(0, -0.02, -0.39);
  stinger.rotation.x = -Math.PI / 2;
  root.add(stinger);

  // Translucent wings on top of the thorax
  const leftWing = new THREE.Mesh(pool.beeWingGeometry, pool.beeWingMaterial);
  leftWing.name = 'bee-wing-left';
  leftWing.position.set(0.24, 0.19, 0.03);
  leftWing.scale.set(0.26, 0.018, 0.13);
  leftWing.rotation.set(0.1, -0.15, 0.35);
  root.add(leftWing);

  const rightWing = new THREE.Mesh(pool.beeWingGeometry, pool.beeWingMaterial);
  rightWing.name = 'bee-wing-right';
  rightWing.position.set(-0.24, 0.19, 0.03);
  rightWing.scale.set(0.26, 0.018, 0.13);
  rightWing.rotation.set(0.1, 0.15, -0.35);
  root.add(rightWing);

  updateBeeTransform(root, bee, config);
  return root;
}

/**
 * Updates a bee model's 3D world position, visibility, and facing orientation
 * from read-only state. Bees resting inside their hive are hidden while their
 * mesh remains pooled in the scene synchronizer.
 */
export function updateBeeTransform(
  beeGroup: THREE.Group,
  bee: ReadonlyBee,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): void {
  const isRestingInHive = bee.state === 'resting_in_hive';
  beeGroup.visible = !isRestingInHive;

  const terrainY = getTerrainElevation(bee.position.x, bee.position.z, config);
  const hoverHeight =
    bee.state === 'handling_flower'
      ? BEE_HANDLING_HOVER_HEIGHT
      : BEE_FLIGHT_HOVER_HEIGHT;

  beeGroup.position.set(bee.position.x, terrainY + hoverHeight, bee.position.z);
  beeGroup.rotation.y = getBeeYawFromHeading(bee.heading);
}
