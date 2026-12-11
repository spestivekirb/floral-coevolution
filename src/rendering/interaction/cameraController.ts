import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import type {
  DeepReadonly,
  EntitySelection,
  SimulationConfig,
} from '../../shared/types.ts';
import type { CameraTargetInfo } from '../sceneManager.ts';

export type CameraMode = 'free' | 'follow' | 'overhead';

export interface CameraPose {
  readonly position: THREE.Vector3;
  readonly target: THREE.Vector3;
}

export interface CameraControllerOptions {
  readonly onCameraModeChange?: (mode: CameraMode) => void;
  readonly getTargetInfo?: (
    selection: EntitySelection | null,
  ) => CameraTargetInfo | null;
  readonly keyboardTarget?: EventTarget | null;
  readonly visibilityTarget?: EventTarget | null;
  readonly now?: () => number;
}

type HeldCameraKey = 'w' | 'a' | 's' | 'd' | 'q' | 'e' | 'z' | 'c';

const HELD_CAMERA_KEYS = new Set<HeldCameraKey>([
  'w',
  'a',
  's',
  'd',
  'q',
  'e',
  'z',
  'c',
]);

const IGNORED_TAG_NAMES = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON']);

const IGNORED_ARIA_ROLES = new Set([
  'slider',
  'spinbutton',
  'textbox',
  'combobox',
  'listbox',
  'menuitem',
  'button',
  'checkbox',
  'radio',
  'switch',
  'tab',
]);

const MAX_RENDER_DELTA_SECONDS = 0.1;
const GROUND_MOVE_SPEED = 32; // world units per render second
const KEYBOARD_ORBIT_SPEED = 1.6; // radians per render second
const KEYBOARD_ZOOM_RATE = 1.4; // exponential zoom rate per render second
const FOLLOW_BEE_DISTANCE = 4.5;
const FOLLOW_BEE_HEIGHT = 2.0;
const FOLLOW_HIVE_ANCHOR_DISTANCE = 6.5;
const FOLLOW_HIVE_ANCHOR_HEIGHT = 3.5;
const FOLLOW_FLOWER_HEIGHT = 2.2;
const OVERHEAD_MARGIN_FACTOR = 1.12;
const WORLD_UP = new THREE.Vector3(0, 1, 0);

function defaultNow(): number {
  if (
    typeof performance !== 'undefined' &&
    typeof performance.now === 'function'
  ) {
    return performance.now();
  }
  return Date.now();
}

interface ElementLike {
  readonly tagName?: string;
  readonly isContentEditable?: boolean;
  readonly getAttribute?: (name: string) => string | null;
  readonly hasAttribute?: (name: string) => boolean;
  readonly parentElement?: ElementLike | null;
}

/**
 * Returns true if keyboard shortcuts should be suppressed because the event
 * target (or active element) is an editable field or keyboard-operated control.
 */
export function shouldIgnoreCameraShortcutTarget(
  target: EventTarget | null | undefined,
): boolean {
  let current = target as ElementLike | null | undefined;
  while (current && typeof current === 'object') {
    const tag =
      typeof current.tagName === 'string' ? current.tagName.toUpperCase() : '';
    if (IGNORED_TAG_NAMES.has(tag)) {
      return true;
    }
    if (
      tag === 'A' &&
      ((typeof current.hasAttribute === 'function' &&
        current.hasAttribute('href')) ||
        (typeof current.getAttribute === 'function' &&
          current.getAttribute('href') !== null))
    ) {
      return true;
    }
    if (current.isContentEditable === true) {
      return true;
    }
    if (typeof current.getAttribute === 'function') {
      const contentEditable = current.getAttribute('contenteditable');
      if (
        contentEditable !== null &&
        contentEditable.toLowerCase() !== 'false'
      ) {
        return true;
      }
      const role = current.getAttribute('role')?.toLowerCase();
      if (role && IGNORED_ARIA_ROLES.has(role)) {
        return true;
      }
    }
    current = current.parentElement;
  }
  return false;
}

function normalizeCameraShortcutKey(event: KeyboardEvent): string | null {
  if (typeof event.code === 'string' && event.code.startsWith('Key')) {
    const letter = event.code.slice(3).toLowerCase();
    if (letter.length === 1) {
      return letter;
    }
  }
  if (typeof event.key === 'string' && event.key.length === 1) {
    return event.key.toLowerCase();
  }
  return null;
}

function isFollowEligible(target: CameraTargetInfo | null): boolean {
  return (
    target !== null &&
    (target.selection.kind === 'bee' || target.selection.kind === 'flower')
  );
}

/**
 * Wraps Three.js OrbitControls with V2 camera modes (free, follow, overhead),
 * entity-pivot rotation/zoom, ground-relative WASD movement, and keyboard
 * shortcuts. Operates purely on render time and presentation state so it
 * remains usable while paused and never mutates simulation state.
 */
export class CameraController {
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;

  private config: DeepReadonly<SimulationConfig>;
  private readonly onCameraModeChange?: (mode: CameraMode) => void;
  private readonly getTargetInfo?: (
    selection: EntitySelection | null,
  ) => CameraTargetInfo | null;
  private readonly keyboardTarget: EventTarget | null;
  private readonly visibilityTarget: EventTarget | null;
  private readonly now: () => number;
  private readonly rawControlsUpdate: (deltaTime?: number) => boolean;

  private mode: CameraMode = 'free';
  private previousNonFollowMode: 'free' | 'overhead' = 'free';
  private savedFreePose: CameraPose | null = null;
  private selectedEntity: EntitySelection | null = null;
  private followTargetKey: string | null = null;
  private followOffset = new THREE.Vector3(0, FOLLOW_BEE_HEIGHT, -FOLLOW_BEE_DISTANCE);
  private followBeeWasResting = false;
  private readonly heldKeys = new Set<HeldCameraKey>();
  private lastUpdateMs: number | null = null;
  private disposed = false;

  // Reusable scratch vectors to avoid per-frame allocations
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpMove = new THREE.Vector3();
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpTargetOffset = new THREE.Vector3();
  private readonly tmpPrevPos = new THREE.Vector3();
  private readonly tmpPrevTarget = new THREE.Vector3();
  private readonly tmpPrevOffset = new THREE.Vector3();
  private readonly tmpNextOffset = new THREE.Vector3();
  private readonly tmpPanDelta = new THREE.Vector3();
  private readonly tmpSphPrev = new THREE.Spherical();
  private readonly tmpSphNext = new THREE.Spherical();
  private readonly tmpSphPivot = new THREE.Spherical();
  private readonly tmpQuat = new THREE.Quaternion();

  constructor(
    domElement: HTMLElement,
    width: number,
    height: number,
    config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
    options: CameraControllerOptions = {},
  ) {
    this.config = config;
    this.onCameraModeChange = options.onCameraModeChange;
    this.getTargetInfo = options.getTargetInfo;
    this.keyboardTarget =
      options.keyboardTarget !== undefined
        ? options.keyboardTarget
        : typeof window !== 'undefined'
          ? window
          : null;
    this.visibilityTarget =
      options.visibilityTarget !== undefined
        ? options.visibilityTarget
        : typeof document !== 'undefined'
          ? document
          : null;
    this.now = options.now ?? defaultNow;

    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    const maxSpan = Math.max(
      config.environment.fieldWidth,
      config.environment.fieldLength,
    );

    this.camera = new THREE.PerspectiveCamera(
      45,
      safeWidth / safeHeight,
      0.1,
      maxSpan * 8,
    );

    this.controls = new OrbitControls(this.camera, domElement);
    this.controls.enableRotate = true;
    this.controls.enablePan = true;
    this.controls.enableZoom = true;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = false;
    this.controls.minDistance = 2.0;
    this.controls.maxDistance = Math.max(maxSpan * 2.5, 250);
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;

    const defaultPose = this.computeDefaultFreePose();
    this.camera.position.copy(defaultPose.position);
    this.controls.target.copy(defaultPose.target);

    const rawUpdate = this.controls.update.bind(this.controls);
    this.rawControlsUpdate = rawUpdate;
    this.controls.update = (deltaTime?: number): boolean => {
      if (this.mode === 'free') {
        const selectedPivot = this.resolveSelectedEntityPivot();
        if (selectedPivot !== null) {
          return this.updateControlsAroundEntityPivot(selectedPivot, deltaTime);
        }
      }
      return rawUpdate(deltaTime);
    };

    this.rawControlsUpdate();

    this.attachKeyboardListeners();
  }

  getCameraMode(): CameraMode {
    return this.mode;
  }

  getHeldKeys(): ReadonlySet<string> {
    return this.heldKeys;
  }

  setConfig(config: DeepReadonly<SimulationConfig>): void {
    this.config = config;
    const maxSpan = Math.max(
      config.environment.fieldWidth,
      config.environment.fieldLength,
    );
    this.camera.far = Math.max(maxSpan * 8, 600);
    this.camera.updateProjectionMatrix();
    this.controls.maxDistance = Math.max(maxSpan * 2.5, 250);
    if (this.mode === 'overhead') {
      this.applyOverheadPose();
    }
  }

  setSelectedEntity(selection: EntitySelection | null): void {
    if (this.disposed) {
      return;
    }
    this.selectedEntity = selection
      ? { kind: selection.kind, id: selection.id }
      : null;

    if (this.mode === 'follow') {
      const targetInfo = this.resolveSelectedTargetInfo();
      if (!isFollowEligible(targetInfo)) {
        this.exitFollowMode();
        return;
      }
      const nextKey = `${targetInfo!.selection.kind}:${targetInfo!.selection.id}`;
      if (nextKey !== this.followTargetKey) {
        this.initializeFollowPose(targetInfo!);
      }
    }
  }

  /**
   * Synchronizes camera follow state after a simulation snapshot update
   * (e.g., exiting follow safely if the followed entity died).
   */
  syncTarget(): void {
    if (this.disposed || this.mode !== 'follow') {
      return;
    }
    const targetInfo = this.resolveSelectedTargetInfo();
    if (!isFollowEligible(targetInfo)) {
      this.exitFollowMode();
      return;
    }
    this.updateFollowAnchor(targetInfo!);
  }

  setCameraMode(nextMode: CameraMode): void {
    if (this.disposed) {
      return;
    }
    if (nextMode === this.mode) {
      return;
    }

    if (nextMode === 'overhead') {
      this.enterOverheadMode();
      return;
    }

    if (nextMode === 'free') {
      this.enterFreeMode(this.mode === 'overhead');
      return;
    }

    if (nextMode === 'follow') {
      this.tryEnterFollowMode();
    }
  }

  toggleOverheadMode(): void {
    if (this.disposed) {
      return;
    }
    if (this.mode === 'overhead') {
      this.enterFreeMode(true);
    } else {
      this.enterOverheadMode();
    }
  }

  toggleFollowMode(): void {
    if (this.disposed) {
      return;
    }
    if (this.mode === 'follow') {
      this.exitFollowMode();
    } else {
      this.tryEnterFollowMode();
    }
  }

  clearHeldKeys(): void {
    this.heldKeys.clear();
  }

  /**
   * Clears transient input/follow state on simulation restart so no stuck keys
   * or stale targets survive a world reset.
   */
  reset(config?: DeepReadonly<SimulationConfig>): void {
    if (this.disposed) {
      return;
    }
    this.clearHeldKeys();
    this.selectedEntity = null;
    this.followTargetKey = null;
    this.followBeeWasResting = false;
    this.lastUpdateMs = null;
    if (config) {
      this.setConfig(config);
    }
    if (this.mode === 'follow') {
      this.exitFollowMode();
    }
  }

  /**
   * Advances render-time camera movement, follow tracking, and OrbitControls.
   * Works identically whether the simulation is running or paused.
   */
  update(deltaSeconds?: number): void {
    if (this.disposed) {
      return;
    }

    const dt = this.resolveRenderDelta(deltaSeconds);

    if (this.mode === 'overhead') {
      return;
    }

    if (this.mode === 'follow') {
      const targetInfo = this.resolveSelectedTargetInfo();
      if (!isFollowEligible(targetInfo)) {
        this.exitFollowMode();
      } else {
        this.updateFollowAnchor(targetInfo!);
        if (dt > 0) {
          this.applyOrbitAndZoomKeys(dt, this.controls.target);
        }
        this.controls.update();
        this.followOffset.copy(this.camera.position).sub(this.controls.target);
        return;
      }
    }

    // Free mode
    if (this.mode === 'free' && dt > 0) {
      const selectedPivot = this.resolveSelectedEntityPivot();
      const activePivot = selectedPivot ?? this.controls.target;
      this.applyGroundMovementKeys(dt);
      this.applyOrbitAndZoomKeys(dt, activePivot);
    }

    this.controls.update();
  }

  resize(width: number, height: number): void {
    if (this.disposed) {
      return;
    }
    const safeWidth = Math.max(1, width);
    const safeHeight = Math.max(1, height);
    this.camera.aspect = safeWidth / safeHeight;
    this.camera.updateProjectionMatrix();
    if (this.mode === 'overhead') {
      this.applyOverheadPose();
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearHeldKeys();
    this.detachKeyboardListeners();
    this.controls.dispose();
  }

  private resolveRenderDelta(deltaSeconds?: number): number {
    const nowMs = this.now();
    if (
      typeof deltaSeconds === 'number' &&
      Number.isFinite(deltaSeconds) &&
      deltaSeconds >= 0
    ) {
      this.lastUpdateMs = nowMs;
      return Math.min(deltaSeconds, MAX_RENDER_DELTA_SECONDS);
    }
    if (this.lastUpdateMs === null) {
      this.lastUpdateMs = nowMs;
      return 0;
    }
    const raw = (nowMs - this.lastUpdateMs) / 1000;
    this.lastUpdateMs = nowMs;
    if (!Number.isFinite(raw) || raw <= 0) {
      return 0;
    }
    return Math.min(raw, MAX_RENDER_DELTA_SECONDS);
  }

  private computeDefaultFreePose(): CameraPose {
    const { fieldWidth, fieldLength } = this.config.environment;
    const centerX = fieldWidth / 2;
    const centerZ = fieldLength / 2;
    const maxSpan = Math.max(fieldWidth, fieldLength);
    return {
      position: new THREE.Vector3(
        centerX,
        maxSpan * 0.55,
        centerZ + maxSpan * 0.72,
      ),
      target: new THREE.Vector3(centerX, 1.5, centerZ),
    };
  }

  private computeOverheadPose(): CameraPose {
    const { fieldWidth, fieldLength, maxTerrainElevation } =
      this.config.environment;
    const centerX = fieldWidth / 2;
    const centerZ = fieldLength / 2;
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const safeAspect = Math.max(this.camera.aspect || 1, 0.2);

    const halfLength = (fieldLength / 2) * OVERHEAD_MARGIN_FACTOR;
    const halfWidth = (fieldWidth / 2) * OVERHEAD_MARGIN_FACTOR;
    const heightForLength = halfLength / tanHalfFov;
    const heightForWidth = halfWidth / (tanHalfFov * safeAspect);
    const overheadY = Math.max(heightForLength, heightForWidth) + maxTerrainElevation;

    // Tiny +Z offset avoids gimbal lock at exact polar angle 0 while framing top-down
    return {
      position: new THREE.Vector3(centerX, overheadY, centerZ + 0.01),
      target: new THREE.Vector3(centerX, 0, centerZ),
    };
  }

  private saveCurrentFreePose(): void {
    this.savedFreePose = {
      position: this.camera.position.clone(),
      target: this.controls.target.clone(),
    };
  }

  private flushControlsDamping(): void {
    const prevDamping = this.controls.enableDamping;
    this.controls.enableDamping = false;
    this.rawControlsUpdate();
    this.controls.enableDamping = prevDamping;
  }

  private applyOverheadPose(): void {
    const pose = this.computeOverheadPose();
    this.controls.maxDistance = Math.max(
      this.controls.maxDistance,
      pose.position.y * 1.25,
    );
    this.flushControlsDamping();
    this.camera.position.copy(pose.position);
    this.controls.target.copy(pose.target);
    this.camera.lookAt(pose.target);
    this.flushControlsDamping();
  }

  private applyControlsForMode(mode: CameraMode): void {
    if (mode === 'free') {
      this.controls.enableRotate = true;
      this.controls.enablePan = true;
      this.controls.enableZoom = true;
    } else if (mode === 'follow') {
      this.controls.enableRotate = true;
      this.controls.enablePan = false;
      this.controls.enableZoom = true;
    } else {
      this.controls.enableRotate = false;
      this.controls.enablePan = false;
      this.controls.enableZoom = false;
    }
  }

  private enterOverheadMode(): void {
    if (this.mode === 'free') {
      this.saveCurrentFreePose();
    }
    this.followTargetKey = null;
    this.followBeeWasResting = false;
    this.previousNonFollowMode = 'overhead';
    this.mode = 'overhead';
    this.applyControlsForMode('overhead');
    this.applyOverheadPose();
    this.onCameraModeChange?.('overhead');
  }

  private enterFreeMode(restoreSavedPose: boolean): void {
    this.followTargetKey = null;
    this.followBeeWasResting = false;
    this.previousNonFollowMode = 'free';
    this.mode = 'free';
    this.applyControlsForMode('free');

    if (restoreSavedPose) {
      const pose = this.savedFreePose ?? this.computeDefaultFreePose();
      this.flushControlsDamping();
      this.camera.position.copy(pose.position);
      this.controls.target.copy(pose.target);
      this.camera.lookAt(pose.target);
      this.flushControlsDamping();
    }

    this.onCameraModeChange?.('free');
  }

  private tryEnterFollowMode(): void {
    const targetInfo = this.resolveSelectedTargetInfo();
    if (!isFollowEligible(targetInfo)) {
      return;
    }

    if (this.mode === 'free') {
      this.saveCurrentFreePose();
      this.previousNonFollowMode = 'free';
    } else if (this.mode === 'overhead') {
      this.previousNonFollowMode = 'overhead';
    }

    this.mode = 'follow';
    this.applyControlsForMode('follow');
    this.initializeFollowPose(targetInfo!);
    this.onCameraModeChange?.('follow');
  }

  private exitFollowMode(): void {
    if (this.mode !== 'follow') {
      return;
    }
    this.followTargetKey = null;
    this.followBeeWasResting = false;
    if (this.previousNonFollowMode === 'overhead') {
      this.mode = 'overhead';
      this.applyControlsForMode('overhead');
      this.applyOverheadPose();
      this.onCameraModeChange?.('overhead');
    } else {
      this.mode = 'free';
      this.applyControlsForMode('free');
      this.onCameraModeChange?.('free');
    }
  }

  private initializeFollowPose(targetInfo: CameraTargetInfo): void {
    this.followTargetKey = `${targetInfo.selection.kind}:${targetInfo.selection.id}`;

    if (targetInfo.selection.kind === 'bee') {
      if (!targetInfo.visible && targetInfo.assignedHivePosition) {
        this.followBeeWasResting = true;
        const anchor = targetInfo.assignedHivePosition;
        this.followOffset.set(
          0,
          FOLLOW_HIVE_ANCHOR_HEIGHT,
          FOLLOW_HIVE_ANCHOR_DISTANCE,
        );
        this.flushControlsDamping();
        this.controls.target.copy(anchor);
        this.camera.position.copy(anchor).add(this.followOffset);
        this.camera.lookAt(anchor);
        this.flushControlsDamping();
        return;
      }

      this.followBeeWasResting = false;
      const yaw = targetInfo.renderedYaw ?? 0;
      // Bee local forward is +Z rotated by yaw around Y: (sin(yaw), 0, cos(yaw))
      const forwardX = Math.sin(yaw);
      const forwardZ = Math.cos(yaw);
      this.followOffset.set(
        -forwardX * FOLLOW_BEE_DISTANCE,
        FOLLOW_BEE_HEIGHT,
        -forwardZ * FOLLOW_BEE_DISTANCE,
      );
      this.flushControlsDamping();
      this.controls.target.copy(targetInfo.position);
      this.camera.position.copy(targetInfo.position).add(this.followOffset);
      this.camera.lookAt(targetInfo.position);
      this.flushControlsDamping();
      return;
    }

    // Flower follow: close view from current viewing side
    this.followBeeWasResting = false;
    const sideX = this.camera.position.x - targetInfo.position.x;
    const sideZ = this.camera.position.z - targetInfo.position.z;
    const sideLen = Math.hypot(sideX, sideZ);
    const dirX = sideLen > 1e-4 ? sideX / sideLen : 0;
    const dirZ = sideLen > 1e-4 ? sideZ / sideLen : 1;
    const closeDist = Math.max(3.5, targetInfo.footprintRadius * 2.5 + 2.0);
    this.followOffset.set(dirX * closeDist, FOLLOW_FLOWER_HEIGHT, dirZ * closeDist);
    this.flushControlsDamping();
    this.controls.target.copy(targetInfo.position);
    this.camera.position.copy(targetInfo.position).add(this.followOffset);
    this.camera.lookAt(targetInfo.position);
    this.flushControlsDamping();
  }

  private updateFollowAnchor(targetInfo: CameraTargetInfo): void {
    let anchor: THREE.Vector3;

    if (targetInfo.selection.kind === 'bee') {
      if (!targetInfo.visible) {
        if (!targetInfo.assignedHivePosition) {
          this.exitFollowMode();
          return;
        }
        this.followBeeWasResting = true;
        anchor = targetInfo.assignedHivePosition;
      } else {
        if (this.followBeeWasResting) {
          // Bee departed hive: resume tracking its live world position
          this.followBeeWasResting = false;
          const dist = this.followOffset.length();
          if (dist > FOLLOW_HIVE_ANCHOR_DISTANCE + 2) {
            this.followOffset.setLength(FOLLOW_BEE_DISTANCE);
          }
        }
        anchor = targetInfo.position;
      }
    } else {
      anchor = targetInfo.position;
    }

    this.controls.target.copy(anchor);
    this.camera.position.copy(anchor).add(this.followOffset);
  }

  private resolveSelectedTargetInfo(): CameraTargetInfo | null {
    if (this.selectedEntity === null || !this.getTargetInfo) {
      return null;
    }
    return this.getTargetInfo(this.selectedEntity);
  }

  /**
   * Returns the world pivot of the currently selected entity (or assigned hive
   * for a resting bee), or `null` when no living entity is selected.
   */
  private resolveSelectedEntityPivot(): THREE.Vector3 | null {
    const targetInfo = this.resolveSelectedTargetInfo();
    if (!targetInfo) {
      return null;
    }
    if (targetInfo.selection.kind === 'bee' && !targetInfo.visible) {
      return targetInfo.assignedHivePosition ?? null;
    }
    return targetInfo.position;
  }

  /**
   * Runs raw OrbitControls.update() and re-pivots any mouse orbit or wheel-zoom
   * delta around `pivot` while preserving right-drag panning unchanged.
   */
  private updateControlsAroundEntityPivot(
    pivot: THREE.Vector3,
    deltaTime?: number,
  ): boolean {
    this.tmpPrevPos.copy(this.camera.position);
    this.tmpPrevTarget.copy(this.controls.target);
    this.tmpPrevOffset.copy(this.tmpPrevPos).sub(this.tmpPrevTarget);

    const updated = this.rawControlsUpdate(deltaTime);

    this.tmpPanDelta.copy(this.controls.target).sub(this.tmpPrevTarget);
    this.tmpNextOffset.copy(this.camera.position).sub(this.controls.target);

    if (
      this.tmpPrevOffset.lengthSq() < 1e-10 ||
      this.tmpNextOffset.lengthSq() < 1e-10
    ) {
      return updated;
    }

    this.tmpSphPrev.setFromVector3(this.tmpPrevOffset);
    this.tmpSphNext.setFromVector3(this.tmpNextOffset);

    let dTheta = this.tmpSphNext.theta - this.tmpSphPrev.theta;
    if (dTheta > Math.PI) dTheta -= Math.PI * 2;
    if (dTheta < -Math.PI) dTheta += Math.PI * 2;
    const dPhi = this.tmpSphNext.phi - this.tmpSphPrev.phi;
    const zoomRatio =
      this.tmpSphPrev.radius > 1e-6
        ? this.tmpSphNext.radius / this.tmpSphPrev.radius
        : 1;

    // Pure pan or idle: keep OrbitControls output untouched.
    if (
      Math.abs(dTheta) < 1e-7 &&
      Math.abs(dPhi) < 1e-7 &&
      Math.abs(zoomRatio - 1) < 1e-7
    ) {
      return updated;
    }

    this.tmpOffset.copy(this.tmpPrevPos).sub(pivot);
    const prevPivotDist = this.tmpOffset.length();
    if (prevPivotDist < 1e-5) {
      return updated;
    }

    this.tmpPrevOffset.copy(this.tmpOffset).normalize();

    this.tmpSphPivot.setFromVector3(this.tmpOffset);
    this.tmpSphPivot.theta += dTheta;
    this.tmpSphPivot.phi = THREE.MathUtils.clamp(
      this.tmpSphPivot.phi + dPhi,
      Math.max(0.01, this.controls.minPolarAngle),
      this.controls.maxPolarAngle,
    );
    this.tmpSphPivot.radius = THREE.MathUtils.clamp(
      prevPivotDist * zoomRatio,
      this.controls.minDistance,
      this.controls.maxDistance,
    );
    const actualRatio = this.tmpSphPivot.radius / prevPivotDist;

    this.tmpOffset.setFromSpherical(this.tmpSphPivot);
    this.tmpNextOffset.copy(this.tmpOffset).normalize();
    this.tmpQuat.setFromUnitVectors(this.tmpPrevOffset, this.tmpNextOffset);

    this.camera.position.copy(pivot).add(this.tmpOffset).add(this.tmpPanDelta);
    this.tmpTargetOffset
      .copy(this.tmpPrevTarget)
      .sub(pivot)
      .applyQuaternion(this.tmpQuat)
      .multiplyScalar(actualRatio);
    this.controls.target
      .copy(pivot)
      .add(this.tmpTargetOffset)
      .add(this.tmpPanDelta);
    this.camera.lookAt(this.controls.target);
    return true;
  }

  private applyGroundMovementKeys(dt: number): void {
    const forwardInput =
      (this.heldKeys.has('w') ? 1 : 0) - (this.heldKeys.has('s') ? 1 : 0);
    const rightInput =
      (this.heldKeys.has('d') ? 1 : 0) - (this.heldKeys.has('a') ? 1 : 0);

    if (forwardInput === 0 && rightInput === 0) {
      return;
    }

    this.camera.getWorldDirection(this.tmpForward);
    this.tmpForward.y = 0;
    if (this.tmpForward.lengthSq() < 1e-6) {
      this.tmpForward.set(0, 0, -1);
    } else {
      this.tmpForward.normalize();
    }

    this.tmpRight.crossVectors(this.tmpForward, WORLD_UP).normalize();

    this.tmpMove
      .set(0, 0, 0)
      .addScaledVector(this.tmpForward, forwardInput)
      .addScaledVector(this.tmpRight, rightInput);

    if (this.tmpMove.lengthSq() > 0) {
      this.tmpMove.normalize().multiplyScalar(GROUND_MOVE_SPEED * dt);
      this.camera.position.add(this.tmpMove);
      this.controls.target.add(this.tmpMove);
    }
  }

  private applyOrbitAndZoomKeys(dt: number, pivot: THREE.Vector3): void {
    // Q = orbit left (counter-clockwise around Y), E = orbit right (clockwise around Y)
    const orbitInput =
      (this.heldKeys.has('q') ? 1 : 0) - (this.heldKeys.has('e') ? 1 : 0);
    if (orbitInput !== 0) {
      const deltaAngle = orbitInput * KEYBOARD_ORBIT_SPEED * dt;
      this.tmpOffset.copy(this.camera.position).sub(pivot);
      this.tmpOffset.applyAxisAngle(WORLD_UP, deltaAngle);
      this.camera.position.copy(pivot).add(this.tmpOffset);

      if (pivot !== this.controls.target) {
        this.tmpTargetOffset.copy(this.controls.target).sub(pivot);
        this.tmpTargetOffset.applyAxisAngle(WORLD_UP, deltaAngle);
        this.controls.target.copy(pivot).add(this.tmpTargetOffset);
      }
    }

    // Z = zoom in, C = zoom out
    const zoomInput =
      (this.heldKeys.has('c') ? 1 : 0) - (this.heldKeys.has('z') ? 1 : 0);
    if (zoomInput !== 0) {
      this.tmpOffset.copy(this.camera.position).sub(pivot);
      const currentDist = this.tmpOffset.length();
      if (currentDist > 1e-5) {
        const scale = Math.exp(zoomInput * KEYBOARD_ZOOM_RATE * dt);
        const clampedDist = THREE.MathUtils.clamp(
          currentDist * scale,
          this.controls.minDistance,
          this.controls.maxDistance,
        );
        const ratio = clampedDist / currentDist;
        this.tmpOffset.multiplyScalar(ratio);
        this.camera.position.copy(pivot).add(this.tmpOffset);

        if (pivot !== this.controls.target) {
          this.tmpTargetOffset.copy(this.controls.target).sub(pivot);
          this.tmpTargetOffset.multiplyScalar(ratio);
          this.controls.target.copy(pivot).add(this.tmpTargetOffset);
        }
      }
    }
  }

  private readonly handleKeyDown = (rawEvent: Event): void => {
    if (this.disposed) {
      return;
    }
    const event = rawEvent as KeyboardEvent;
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }
    if (shouldIgnoreCameraShortcutTarget(event.target)) {
      return;
    }
    if (
      typeof document !== 'undefined' &&
      shouldIgnoreCameraShortcutTarget(document.activeElement)
    ) {
      return;
    }

    const key = normalizeCameraShortcutKey(event);
    if (key === null) {
      return;
    }

    if (key === 'f') {
      if (!event.repeat) {
        this.toggleFollowMode();
      }
      return;
    }

    if (key === 'o') {
      if (!event.repeat) {
        this.toggleOverheadMode();
      }
      return;
    }

    if (HELD_CAMERA_KEYS.has(key as HeldCameraKey)) {
      this.heldKeys.add(key as HeldCameraKey);
    }
  };

  private readonly handleKeyUp = (rawEvent: Event): void => {
    const event = rawEvent as KeyboardEvent;
    const key = normalizeCameraShortcutKey(event);
    if (key !== null && HELD_CAMERA_KEYS.has(key as HeldCameraKey)) {
      this.heldKeys.delete(key as HeldCameraKey);
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.clearHeldKeys();
  };

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.hidden) {
      this.clearHeldKeys();
    }
  };

  private attachKeyboardListeners(): void {
    if (this.keyboardTarget) {
      this.keyboardTarget.addEventListener('keydown', this.handleKeyDown);
      this.keyboardTarget.addEventListener('keyup', this.handleKeyUp);
      this.keyboardTarget.addEventListener('blur', this.handleWindowBlur);
    }
    if (this.visibilityTarget) {
      this.visibilityTarget.addEventListener(
        'visibilitychange',
        this.handleVisibilityChange,
      );
    }
  }

  private detachKeyboardListeners(): void {
    if (this.keyboardTarget) {
      this.keyboardTarget.removeEventListener('keydown', this.handleKeyDown);
      this.keyboardTarget.removeEventListener('keyup', this.handleKeyUp);
      this.keyboardTarget.removeEventListener('blur', this.handleWindowBlur);
    }
    if (this.visibilityTarget) {
      this.visibilityTarget.removeEventListener(
        'visibilitychange',
        this.handleVisibilityChange,
      );
    }
  }
}
