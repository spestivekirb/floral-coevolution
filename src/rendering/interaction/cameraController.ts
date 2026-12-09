import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type { DeepReadonly, SimulationConfig } from '../../shared/types.ts';

/**
 * Wraps Three.js OrbitControls for orbiting, panning, and zooming across the field.
 * Remains usable regardless of whether the simulation is running or paused.
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  constructor(
    domElement: HTMLElement,
    width: number,
    height: number,
    config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
  ) {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const { fieldWidth, fieldLength } = config.environment;
    const centerX = fieldWidth / 2;
    const centerZ = fieldLength / 2;
    const maxSpan = Math.max(fieldWidth, fieldLength);

    this.camera = new THREE.PerspectiveCamera(
      45,
      safeWidth / safeHeight,
      0.1,
      maxSpan * 6,
    );
    this.camera.position.set(centerX, maxSpan * 0.55, centerZ + maxSpan * 0.72);

    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.enableRotate = true;
    this.controls.enablePan = true;
    this.controls.enableZoom = true;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 3;
    this.controls.maxDistance = maxSpan * 2.2;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.target.set(centerX, 1.5, centerZ);
    this.controls.update();
  }

  update(): void {
    this.controls.update();
  }

  resize(width: number, height: number): void {
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.camera.aspect = safeWidth / safeHeight;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.controls.dispose();
  }
}
