import * as THREE from 'three';
import type { EntitySelection } from '../../shared/types.ts';

const DEFAULT_CLICK_DRAG_THRESHOLD_PX = 5;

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

export interface EntityPickerOptions {
  readonly domElement: HTMLElement;
  readonly camera: THREE.Camera;
  readonly getPickableObjects: () => readonly THREE.Object3D[];
  readonly onSelectEntity?: (selection: EntitySelection | null) => void;
  readonly dragThresholdPx?: number;
}

/**
 * Handles pointer click raycasting against entity meshes while ignoring camera
 * orbit/pan drag gestures.
 */
export class EntityPicker {
  private readonly domElement: HTMLElement;
  private readonly camera: THREE.Camera;
  private readonly getPickableObjects: () => readonly THREE.Object3D[];
  private readonly onSelectEntity?: (selection: EntitySelection | null) => void;
  private readonly dragThresholdPx: number;
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();

  private pointerDownPos: { x: number; y: number } | null = null;
  private disposed = false;

  constructor(options: EntityPickerOptions) {
    this.domElement = options.domElement;
    this.camera = options.camera;
    this.getPickableObjects = options.getPickableObjects;
    this.onSelectEntity = options.onSelectEntity;
    this.dragThresholdPx =
      options.dragThresholdPx ?? DEFAULT_CLICK_DRAG_THRESHOLD_PX;

    this.domElement.addEventListener('pointerdown', this.handlePointerDown);
    this.domElement.addEventListener('pointerup', this.handlePointerUp);
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      this.pointerDownPos = null;
      return;
    }
    this.pointerDownPos = { x: event.clientX, y: event.clientY };
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    if (event.button !== 0 || this.pointerDownPos === null) {
      this.pointerDownPos = null;
      return;
    }

    const { x: downX, y: downY } = this.pointerDownPos;
    this.pointerDownPos = null;

    if (
      !isPointerClick(
        downX,
        downY,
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

    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const pickable = this.getPickableObjects();
    for (const object of pickable) {
      object.updateMatrixWorld(true);
    }
    const intersections = this.raycaster.intersectObjects(
      pickable as THREE.Object3D[],
      true,
    );
    const selection = pickEntityFromIntersections(intersections);
    this.onSelectEntity?.(selection);
  };

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.domElement.removeEventListener('pointerdown', this.handlePointerDown);
    this.domElement.removeEventListener('pointerup', this.handlePointerUp);
    this.pointerDownPos = null;
    this.disposed = true;
  }
}
