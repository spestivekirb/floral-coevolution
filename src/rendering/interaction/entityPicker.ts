import * as THREE from 'three';
import type { EntitySelection } from '../../shared/types.ts';

const DEFAULT_CLICK_DRAG_THRESHOLD_PX = 5;
export const DEFAULT_BEE_PICK_TOLERANCE_PX = 16;
const DISTANCE_TIE_EPSILON_PX = 1e-6;

function isValidEntitySelection(value: unknown): value is EntitySelection {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const validKind =
    candidate.kind === 'bee' ||
    candidate.kind === 'flower' ||
    candidate.kind === 'hive';
  return validKind && typeof candidate.id === 'string' && candidate.id.length > 0;
}

/**
 * Walks up a Three.js object hierarchy to find the enclosing entity selection tag.
 */
export function findEntitySelectionFromObject(
  object: THREE.Object3D | null,
): EntitySelection | null {
  let current: THREE.Object3D | null = object;
  while (current !== null) {
    const candidate: unknown = current.userData?.entitySelection;
    if (isValidEntitySelection(candidate)) {
      return { kind: candidate.kind, id: candidate.id };
    }
    current = current.parent;
  }
  return null;
}

/**
 * Returns true if `object` and every ancestor up to the scene root are visible.
 */
export function isObjectVisible(object: THREE.Object3D | null): boolean {
  let current: THREE.Object3D | null = object;
  while (current !== null) {
    if (!current.visible) {
      return false;
    }
    current = current.parent;
  }
  return true;
}

/**
 * Extracts the nearest visible selectable entity from raycaster intersections.
 * Skips hidden objects (such as bees resting inside a hive) so overlapping
 * visible entities (such as the hive itself) are reliably selected.
 */
export function pickEntityFromIntersections(
  intersections: readonly THREE.Intersection[],
): EntitySelection | null {
  for (const hit of intersections) {
    if (!isObjectVisible(hit.object)) {
      continue;
    }
    const selection = findEntitySelectionFromObject(hit.object);
    if (selection !== null) {
      return selection;
    }
  }
  return null;
}

/**
 * Distinguishes a pointer click from an orbit/pan drag gesture.
 */
export function isPointerClick(
  downX: number,
  downY: number,
  upX: number,
  upY: number,
  thresholdPx = DEFAULT_CLICK_DRAG_THRESHOLD_PX,
): boolean {
  return Math.hypot(upX - downX, upY - downY) <= thresholdPx;
}

/** Projected screen-space candidate returned by bee near-miss fallback picking. */
export interface BeeNearMissCandidate {
  readonly selection: EntitySelection;
  readonly screenX: number;
  readonly screenY: number;
  readonly distancePx: number;
  readonly ndcZ: number;
}

/** Active hover cue state when a near-miss click at the pointer would select a bee. */
export interface BeeHoverFallbackState {
  readonly selection: EntitySelection;
  readonly pointerX: number;
  readonly pointerY: number;
  readonly beeScreenX: number;
  readonly beeScreenY: number;
  readonly distancePx: number;
}

const _projectedCenter = new THREE.Vector3();

/**
 * Projects visible, living, on-screen bee model centres into viewport CSS pixels
 * and returns the closest bee within `tolerancePx` of `(pointerX, pointerY)`.
 * Equal screen-space distances break ties in favour of nearer camera depth (`ndcZ`).
 * Hidden (e.g. resting) and offscreen/behind-camera bees are excluded.
 */
export function findNearestBeeWithinTolerance(
  pointerX: number,
  pointerY: number,
  viewportWidth: number,
  viewportHeight: number,
  camera: THREE.Camera,
  beeObjects: readonly THREE.Object3D[],
  tolerancePx = DEFAULT_BEE_PICK_TOLERANCE_PX,
): BeeNearMissCandidate | null {
  if (
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    tolerancePx < 0 ||
    beeObjects.length === 0
  ) {
    return null;
  }

  camera.updateMatrixWorld();

  let best: BeeNearMissCandidate | null = null;

  for (const beeObject of beeObjects) {
    if (!isObjectVisible(beeObject)) {
      continue;
    }
    const selection = findEntitySelectionFromObject(beeObject);
    if (selection === null || selection.kind !== 'bee') {
      continue;
    }

    beeObject.updateWorldMatrix(true, false);
    _projectedCenter.setFromMatrixPosition(beeObject.matrixWorld);
    _projectedCenter.project(camera);

    // Must be within camera frustum (in front of camera and on-screen)
    if (
      !Number.isFinite(_projectedCenter.x) ||
      !Number.isFinite(_projectedCenter.y) ||
      !Number.isFinite(_projectedCenter.z) ||
      _projectedCenter.z < -1 ||
      _projectedCenter.z > 1 ||
      _projectedCenter.x < -1 ||
      _projectedCenter.x > 1 ||
      _projectedCenter.y < -1 ||
      _projectedCenter.y > 1
    ) {
      continue;
    }

    const screenX = ((_projectedCenter.x + 1) * 0.5) * viewportWidth;
    const screenY = ((1 - _projectedCenter.y) * 0.5) * viewportHeight;
    const distancePx = Math.hypot(screenX - pointerX, screenY - pointerY);

    if (distancePx > tolerancePx) {
      continue;
    }

    if (
      best === null ||
      distancePx < best.distancePx - DISTANCE_TIE_EPSILON_PX ||
      (Math.abs(distancePx - best.distancePx) <= DISTANCE_TIE_EPSILON_PX &&
        _projectedCenter.z < best.ndcZ)
    ) {
      best = {
        selection,
        screenX,
        screenY,
        distancePx,
        ndcZ: _projectedCenter.z,
      };
    }
  }

  return best;
}

export interface EntityPickerOptions {
  readonly domElement: HTMLElement;
  readonly camera: THREE.Camera;
  readonly getPickableObjects: () => readonly THREE.Object3D[];
  readonly getBeeObjects?: () => readonly THREE.Object3D[];
  readonly onSelectEntity?: (selection: EntitySelection | null) => void;
  readonly onHoverBeeFallback?: (state: BeeHoverFallbackState | null) => void;
  readonly dragThresholdPx?: number;
  readonly beeTolerancePx?: number;
}

/**
 * Handles pointer click raycasting against entity meshes with a 16 CSS px
 * bee-only near-miss fallback and synchronized hover preview cue, while
 * ignoring camera orbit/pan drag gestures.
 */
export class EntityPicker {
  private readonly domElement: HTMLElement;
  private readonly camera: THREE.Camera;
  private readonly getPickableObjects: () => readonly THREE.Object3D[];
  private readonly getBeeObjects?: () => readonly THREE.Object3D[];
  private readonly onSelectEntity?: (selection: EntitySelection | null) => void;
  private readonly onHoverBeeFallback?: (
    state: BeeHoverFallbackState | null,
  ) => void;
  private readonly dragThresholdPx: number;
  private readonly beeTolerancePx: number;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private pointerDownPos: { x: number; y: number } | null = null;
  private lastHoverClientPos: { x: number; y: number } | null = null;
  private hoverFallbackState: BeeHoverFallbackState | null = null;
  private isDragging = false;
  private disposed = false;

  constructor(options: EntityPickerOptions) {
    this.domElement = options.domElement;
    this.camera = options.camera;
    this.getPickableObjects = options.getPickableObjects;
    this.getBeeObjects = options.getBeeObjects;
    this.onSelectEntity = options.onSelectEntity;
    this.onHoverBeeFallback = options.onHoverBeeFallback;
    this.dragThresholdPx =
      options.dragThresholdPx ?? DEFAULT_CLICK_DRAG_THRESHOLD_PX;
    this.beeTolerancePx =
      options.beeTolerancePx ?? DEFAULT_BEE_PICK_TOLERANCE_PX;

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointerup', this.handlePointerUp);
    this.domElement.addEventListener('pointermove', this.handlePointerMove);
    this.domElement.addEventListener('pointerleave', this.handlePointerLeave);
    this.domElement.addEventListener('pointercancel', this.handlePointerCancel);
  }

  getHoverFallbackState(): BeeHoverFallbackState | null {
    return this.hoverFallbackState;
  }

  /**
   * Re-evaluates the hover cue at the last known pointer position (e.g., when
   * bees move or the camera orbits/pans) so stale hover cues never linger.
   */
  refreshHover(): void {
    if (
      this.disposed ||
      this.isDragging ||
      this.pointerDownPos !== null ||
      this.lastHoverClientPos === null
    ) {
      return;
    }
    this.evaluateHoverAt(
      this.lastHoverClientPos.x,
      this.lastHoverClientPos.y,
    );
  }

  /**
   * Clears any active hover cue and stored pointer state (e.g., on resize,
   * simulation reset, or pointer exit).
   */
  clearHover(): void {
    this.lastHoverClientPos = null;
    this.setHoverFallbackState(null);
  }

  private setHoverFallbackState(next: BeeHoverFallbackState | null): void {
    const prev = this.hoverFallbackState;
    const unchanged =
      prev === null && next === null
        ? true
        : prev !== null &&
          next !== null &&
          prev.selection.id === next.selection.id &&
          prev.pointerX === next.pointerX &&
          prev.pointerY === next.pointerY;

    this.hoverFallbackState = next;
    if (!unchanged) {
      this.onHoverBeeFallback?.(next);
    }
  }

  private raycastDirectHit(
    pointerX: number,
    pointerY: number,
    rectWidth: number,
    rectHeight: number,
  ): EntitySelection | null {
    this.pointerNdc.x = (pointerX / rectWidth) * 2 - 1;
    this.pointerNdc.y = -(pointerY / rectHeight) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const pickable = this.getPickableObjects();
    for (const object of pickable) {
      object.updateMatrixWorld(true);
    }
    const intersections = this.raycaster.intersectObjects(
      pickable as THREE.Object3D[],
      true,
    );
    return pickEntityFromIntersections(intersections);
  }

  private evaluateHoverAt(clientX: number, clientY: number): void {
    const beeObjects = this.getBeeObjects?.();
    if (!beeObjects || beeObjects.length === 0) {
      this.setHoverFallbackState(null);
      return;
    }

    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.setHoverFallbackState(null);
      return;
    }

    const pointerX = clientX - rect.left;
    const pointerY = clientY - rect.top;
    if (
      pointerX < 0 ||
      pointerY < 0 ||
      pointerX > rect.width ||
      pointerY > rect.height
    ) {
      this.setHoverFallbackState(null);
      return;
    }

    // Performance guard (ARCHITECTURE.md §9.3): check projected bee tolerance
    // first and skip full-scene raycasting when no visible bee is within 16 px.
    const candidate = findNearestBeeWithinTolerance(
      pointerX,
      pointerY,
      rect.width,
      rect.height,
      this.camera,
      beeObjects,
      this.beeTolerancePx,
    );
    if (candidate === null) {
      this.setHoverFallbackState(null);
      return;
    }

    // A direct entity hit (flower, hive, or bee mesh) takes priority over
    // fallback selection, so only show the near-miss cue when raycasting misses.
    const directHit = this.raycastDirectHit(
      pointerX,
      pointerY,
      rect.width,
      rect.height,
    );
    if (directHit !== null) {
      this.setHoverFallbackState(null);
      return;
    }

    this.setHoverFallbackState({
      selection: candidate.selection,
      pointerX,
      pointerY,
      beeScreenX: candidate.screenX,
      beeScreenY: candidate.screenY,
      distancePx: candidate.distancePx,
    });
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    // Clear hover cue immediately when any pointer button starts an interaction/drag.
    this.setHoverFallbackState(null);

    if (event.button !== 0) {
      this.pointerDownPos = null;
      this.isDragging = true;
      return;
    }
    this.isDragging = false;
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    if (this.disposed) {
      return;
    }

    if (this.pointerDownPos !== null) {
      if (
        !isPointerClick(
          this.pointerDownPos.x,
          this.pointerDownPos.y,
          event.clientX,
          event.clientY,
          this.dragThresholdPx,
        )
      ) {
        this.isDragging = true;
      }
      this.setHoverFallbackState(null);
      return;
    }

    if (typeof event.buttons === 'number' && event.buttons !== 0) {
      this.isDragging = true;
      this.setHoverFallbackState(null);
      return;
    }

    this.isDragging = false;
    this.lastHoverClientPos = { x: event.clientX, y: event.clientY };
    this.evaluateHoverAt(event.clientX, event.clientY);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const downPos = this.pointerDownPos;
    this.pointerDownPos = null;
    this.isDragging = false;

    if (event.button !== 0 || downPos === null) {
      return;
    }

    if (
      !isPointerClick(
        downPos.x,
        downPos.y,
        event.clientX,
        event.clientY,
        this.dragThresholdPx,
      )
    ) {
      return;
    }

    const rect = this.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      return;
    }

    const pointerX = event.clientX - rect.left;
    const pointerY = event.clientY - rect.top;

    // Always re-evaluate fresh on click: direct entity hits keep strict priority.
    let selection = this.raycastDirectHit(
      pointerX,
      pointerY,
      rect.width,
      rect.height,
    );

    if (selection === null && this.getBeeObjects) {
      const fallback = findNearestBeeWithinTolerance(
        pointerX,
        pointerY,
        rect.width,
        rect.height,
        this.camera,
        this.getBeeObjects(),
        this.beeTolerancePx,
      );
      if (fallback !== null) {
        selection = fallback.selection;
      }
    }

    this.lastHoverClientPos = { x: event.clientX, y: event.clientY };
    this.onSelectEntity?.(selection);
    this.evaluateHoverAt(event.clientX, event.clientY);
  };

  private readonly handlePointerLeave = (): void => {
    this.isDragging = false;
    this.pointerDownPos = null;
    this.clearHover();
  };

  private readonly handlePointerCancel = (): void => {
    this.isDragging = false;
    this.pointerDownPos = null;
    this.clearHover();
  };

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.domElement.removeEventListener('pointermove', this.handlePointerMove);
    this.domElement.removeEventListener(
      'pointerleave',
      this.handlePointerLeave,
    );
    this.domElement.removeEventListener(
      'pointercancel',
      this.handlePointerCancel,
    );
    this.pointerDownPos = null;
    this.isDragging = false;
    this.clearHover();
    this.disposed = true;
  }
}
