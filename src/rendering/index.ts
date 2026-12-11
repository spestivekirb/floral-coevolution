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
  type BeeHoverFallbackState,
  type CameraMode,
} from './interaction/index.ts';
import { SceneSynchronizer } from './sceneManager.ts';

function createBeeHoverCueElement(): HTMLDivElement | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const cue = document.createElement('div');
  cue.className = 'fc-bee-pick-cue';
  cue.setAttribute('data-testid', 'bee-pick-cue');
  cue.setAttribute('aria-hidden', 'true');
  cue.style.position = 'absolute';
  cue.style.left = '0';
  cue.style.top = '0';
  cue.style.display = 'none';
  cue.style.pointerEvents = 'none';
  cue.style.userSelect = 'none';
  cue.style.zIndex = '20';
  cue.style.width = '22px';
  cue.style.height = '22px';
  cue.style.alignItems = 'center';
  cue.style.justifyContent = 'center';
  cue.style.borderRadius = '9999px';
  cue.style.background = 'rgba(15, 23, 42, 0.72)';
  cue.style.border = '1px solid rgba(255, 240, 102, 0.85)';
  cue.style.boxShadow = '0 2px 6px rgba(0, 0, 0, 0.35)';
  cue.style.transform = 'translate(10px, -26px)';
  cue.innerHTML =
    '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff394" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><line x1="20" y1="20" x2="16.2" y2="16.2"></line></svg>';
  return cue;
}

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
  private readonly beeHoverCue: HTMLDivElement | null;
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

    if (!this.container.style.position) {
      this.container.style.position = 'relative';
    }
    this.container.appendChild(this.renderer.domElement);

    this.beeHoverCue = createBeeHoverCueElement();
    if (this.beeHoverCue) {
      this.container.appendChild(this.beeHoverCue);
    }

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
      getBeeObjects: () => this.synchronizer.getBeeObjects(),
      onSelectEntity: options.onSelectEntity,
      onHoverBeeFallback: (state) => this.updateBeeHoverCue(state),
    });
  }

  private updateBeeHoverCue(state: BeeHoverFallbackState | null): void {
    if (!this.beeHoverCue) {
      return;
    }
    if (state === null) {
      this.beeHoverCue.style.display = 'none';
      this.beeHoverCue.removeAttribute('data-bee-id');
      return;
    }
    this.beeHoverCue.style.left = `${Math.round(state.pointerX)}px`;
    this.beeHoverCue.style.top = `${Math.round(state.pointerY)}px`;
    this.beeHoverCue.style.display = 'flex';
    this.beeHoverCue.setAttribute('data-bee-id', state.selection.id);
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
    this.entityPicker.refreshHover();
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
    this.entityPicker.clearHover();
    this.cameraController.resize(safeWidth, safeHeight);
    this.renderer.setSize(safeWidth, safeHeight, false);
  }

  reset(snapshot: SimulationSnapshot): void {
    if (this.disposed) {
      return;
    }
    this.entityPicker.clearHover();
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
    if (this.beeHoverCue && this.beeHoverCue.parentElement === this.container) {
      this.container.removeChild(this.beeHoverCue);
    }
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
  DEFAULT_BEE_PICK_TOLERANCE_PX,
  EntityPicker,
  findEntitySelectionFromObject,
  findNearestBeeWithinTolerance,
  isObjectVisible,
  isPointerClick,
  pickEntityFromIntersections,
  shouldIgnoreCameraShortcutTarget,
  type BeeHoverFallbackState,
  type BeeNearMissCandidate,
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
