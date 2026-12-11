import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../shared/config.ts';
import type {
  DeepReadonly,
  EntitySelection,
  SimulationConfig,
  SimulationSnapshot,
} from '../shared/types.ts';
import {
  CameraController,
  EntityPicker,
  type CameraMode,
} from './interaction/index.ts';
import { SceneSynchronizer } from './sceneManager.ts';

export interface SimulationRendererOptions {
  readonly config?: DeepReadonly<SimulationConfig>;
  readonly onSelectEntity?: (selection: EntitySelection | null) => void;
  readonly onCameraModeChange?: (mode: CameraMode) => void;
  readonly antialias?: boolean;
  readonly maxPixelRatio?: number;
}

/**
 * Main 3D WebGL renderer controller connecting the Three.js scene synchronizer,
 * OrbitControls camera, and pointer click entity picker to a DOM container.
 */
export class SimulationRenderer {
  readonly synchronizer: SceneSynchronizer;
  readonly cameraController: CameraController;
  readonly entityPicker: EntityPicker;
  readonly renderer: THREE.WebGLRenderer;

  private readonly container: HTMLElement;
  private disposed = false;

  constructor(
    container: HTMLElement,
    options: SimulationRendererOptions = {},
  ) {
    this.container = container;
    const config = options.config ?? DEFAULT_SIMULATION_CONFIG;
    const width = Math.max(1, container.clientWidth || 800);
    const height = Math.max(1, container.clientHeight || 600);

    this.renderer = new THREE.WebGLRenderer({
      antialias: options.antialias ?? true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(
      Math.min(
        typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
        options.maxPixelRatio ?? 2,
      ),
    );
    this.renderer.setSize(width, height, false);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;

    this.container.appendChild(this.renderer.domElement);

    this.synchronizer = new SceneSynchronizer(config);
    this.cameraController = new CameraController(
      this.renderer.domElement,
      width,
      height,
      config,
      {
        onCameraModeChange: options.onCameraModeChange,
        getTargetInfo: (selection) =>
          this.synchronizer.getCameraTargetInfo(selection),
      },
    );
    this.entityPicker = new EntityPicker({
      domElement: this.renderer.domElement,
      camera: this.cameraController.camera,
      getPickableObjects: () => this.synchronizer.getPickableObjects(),
      onSelectEntity: options.onSelectEntity,
    });
  }

  sync(snapshot: SimulationSnapshot): void {
    if (this.disposed) {
      return;
    }
    this.synchronizer.sync(snapshot);
    this.cameraController.syncTarget();
  }

  setSelectedEntity(selection: EntitySelection | null): void {
    if (this.disposed) {
      return;
    }
    this.synchronizer.setSelectedEntity(selection);
    this.cameraController.setSelectedEntity(selection);
  }

  getCameraMode(): CameraMode {
    return this.cameraController.getCameraMode();
  }

  setCameraMode(mode: CameraMode): void {
    if (this.disposed) {
      return;
    }
    this.cameraController.setCameraMode(mode);
  }

  render(deltaSeconds?: number): void {
    if (this.disposed) {
      return;
    }
    this.cameraController.update(deltaSeconds);
    this.renderer.render(
      this.synchronizer.scene,
      this.cameraController.camera,
    );
  }

  resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.cameraController.resize(safeWidth, safeHeight);
    this.renderer.setSize(safeWidth, safeHeight, false);
  }

  reset(snapshot: SimulationSnapshot): void {
    if (this.disposed) {
      return;
    }
    this.synchronizer.reset(snapshot);
    this.cameraController.reset(snapshot.config);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.entityPicker.dispose();
    this.cameraController.dispose();
    this.synchronizer.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}

/**
 * Factory creating a SimulationRenderer bound to a DOM container.
 */
export function createSimulationRenderer(
  container: HTMLElement,
  options?: SimulationRendererOptions,
): SimulationRenderer {
  return new SimulationRenderer(container, options);
}

export {
  computeLightingState,
  createTerrainMesh,
  EnvironmentRig,
  getTerrainElevation,
  type LightingState,
} from './environment/index.ts';

export {
  AssignedHiveHighlight,
  createBeeModel,
  createFlowerModel,
  createHiveModel,
  getBeeYawFromHeading,
  getPetalColorKey,
  measureHorizontalFootprint,
  ModelResourcePool,
  RadiusIndicator,
  SelectionHighlight,
  updateBeeTransform,
  type HorizontalFootprintMeasurement,
  type RadiusIndicatorKind,
  type ResourcePoolStats,
} from './models/index.ts';

export {
  CameraController,
  EntityPicker,
  findEntitySelectionFromObject,
  isObjectVisible,
  isPointerClick,
  pickEntityFromIntersections,
  shouldIgnoreCameraShortcutTarget,
  type CameraControllerOptions,
  type CameraMode,
  type CameraPose,
  type EntityPickerOptions,
} from './interaction/index.ts';

export {
  SceneSynchronizer,
  type CameraTargetInfo,
  type SceneEntityCounts,
} from './sceneManager.ts';
