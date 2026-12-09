import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp, lerp } from '../../shared/math.ts';
import type { DeepReadonly, SimulationConfig } from '../../shared/types.ts';

const LOW_MEADOW_COLOR = new THREE.Color(0x4b8b3b);
const HIGH_MEADOW_COLOR = new THREE.Color(0x6fb34c);

/**
 * Deterministic cosmetic terrain elevation at horizontal world coordinates (x, z).
 *
 * Uses layered low-frequency trigonometric waves to produce smooth, gently rolling
 * hills strictly bounded within [minTerrainElevation, maxTerrainElevation].
 * Terrain elevation is purely cosmetic and never affects biological mechanics.
 */
export function getTerrainElevation(
  x: number,
  z: number,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): number {
  const { fieldWidth, fieldLength, minTerrainElevation, maxTerrainElevation } =
    config.environment;

  if (maxTerrainElevation <= minTerrainElevation) {
    return minTerrainElevation;
  }

  const u = fieldWidth > 0 ? x / fieldWidth : 0;
  const v = fieldLength > 0 ? z / fieldLength : 0;

  // Three low-frequency rolling hill harmonics whose weighted sum lies in [-1, 1].
  const primaryHill =
    Math.sin(u * Math.PI * 2 * 1.15 + 0.4) *
    Math.cos(v * Math.PI * 2 * 1.05 + 0.8);
  const diagonalSwell = Math.sin((u + v) * Math.PI * 2 * 0.85 + 1.7);
  const crossUndulation = Math.cos((u - v * 0.8) * Math.PI * 2 * 1.6 + 0.3);

  const combined =
    0.5 * primaryHill + 0.3 * diagonalSwell + 0.2 * crossUndulation;
  const normalized = clamp((combined + 1) * 0.5, 0, 1);

  return lerp(minTerrainElevation, maxTerrainElevation, normalized);
}

/**
 * Creates a smooth procedural green meadow mesh covering [0, fieldWidth] x [0, fieldLength].
 */
export function createTerrainMesh(
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
  segments = 64,
): THREE.Mesh {
  const { fieldWidth, fieldLength, minTerrainElevation, maxTerrainElevation } =
    config.environment;

  const geometry = new THREE.PlaneGeometry(
    fieldWidth,
    fieldLength,
    segments,
    segments,
  );
  geometry.rotateX(-Math.PI / 2);

  const positions = geometry.attributes.position;
  const vertexCount = positions.count;
  const colors = new Float32Array(vertexCount * 3);
  const elevationSpan = maxTerrainElevation - minTerrainElevation;
  const tempColor = new THREE.Color();

  const halfWidth = fieldWidth / 2;
  const halfLength = fieldLength / 2;

  for (let i = 0; i < vertexCount; i += 1) {
    const localX = positions.getX(i);
    const localZ = positions.getZ(i);
    const worldX = localX + halfWidth;
    const worldZ = localZ + halfLength;

    const elevation = getTerrainElevation(worldX, worldZ, config);
    positions.setY(i, elevation);

    const t =
      elevationSpan > 0
        ? clamp((elevation - minTerrainElevation) / elevationSpan, 0, 1)
        : 0.5;
    tempColor.copy(LOW_MEADOW_COLOR).lerp(HIGH_MEADOW_COLOR, t);
    colors[i * 3] = tempColor.r;
    colors[i * 3 + 1] = tempColor.g;
    colors[i * 3 + 2] = tempColor.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.0,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'terrain';
  mesh.position.set(halfWidth, 0, halfLength);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.userData.isTerrain = true;

  return mesh;
}
