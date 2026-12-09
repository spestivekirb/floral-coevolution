/**
 * Spatial queries, movement math, and flower placement validation.
 *
 * All calculations operate on the horizontal XZ plane using pure TypeScript
 * without rendering dependencies (DESIGN.md §2.1, §6.2, §8.6; ARCHITECTURE.md §8).
 */

import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import {
  clamp,
  distance2D,
  getFlowerRadius,
  isWithinField,
  lerp,
} from '../../shared/math.ts';
import type {
  EntityId,
  Flower,
  Hive,
  SimulationConfig,
  Vec2,
} from '../../shared/types.ts';
import type { MoveTowardsResult } from './contracts.ts';
import type { SeededRng } from './rng.ts';

/** Small tolerance preventing IEEE-754 rounding artifacts on exact boundary checks. */
const SPATIAL_EPSILON = 1e-12;

/** Small radial nudge so ring-placed offspring strictly exceed minimum spacing. */
const PLACEMENT_SAFETY_NUDGE = 1e-4;

/** Any object describing a flower's horizontal placement footprint. */
export type FlowerFootprintLike =
  | { readonly position: Vec2; readonly petalSize: number }
  | { readonly position: Vec2; readonly genome: { readonly petalSize: number } };

/** Minimal hive shape required for overlap checks. */
export type HiveFootprintLike = Pick<Hive, 'position' | 'radius'>;

function extractPetalSize(item: FlowerFootprintLike): number {
  if ('petalSize' in item) {
    return item.petalSize;
  }
  return item.genome.petalSize;
}

/**
 * Computes the required minimum centre-to-centre distance between two flowers.
 * Formula (DESIGN.md §8.6): `radiusA + radiusB + spacingMargin`.
 */
export function getMinimumFlowerSpacing(
  petalSizeA: number,
  petalSizeB: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  return (
    getFlowerRadius(petalSizeA, config) +
    getFlowerRadius(petalSizeB, config) +
    config.placement.flowerSpacingMargin
  );
}

/**
 * Validates whether a flower with `petalSize` may be placed at `position`.
 *
 * A position is valid if and only if:
 * 1. Coordinates are finite and the entire flower footprint lies within `[0, fieldWidth] x [0, fieldLength]`.
 * 2. It does not overlap any hive (`dist >= flowerRadius + hive.radius + spacingMargin`).
 * 3. It does not overlap any existing living flower (`dist >= radiusA + radiusB + spacingMargin`).
 * 4. It does not overlap any pending flower birth queued during the same step.
 */
export function isFlowerPositionValid(
  position: Vec2,
  petalSize: number,
  existingFlowers: Iterable<FlowerFootprintLike>,
  pendingFlowers: Iterable<FlowerFootprintLike>,
  hives: Iterable<HiveFootprintLike>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (!Number.isFinite(position.x) || !Number.isFinite(position.z)) {
    return false;
  }

  const flowerRadius = getFlowerRadius(petalSize, config);
  if (
    !isWithinField(
      position,
      flowerRadius,
      config.environment.fieldWidth,
      config.environment.fieldLength,
    )
  ) {
    return false;
  }

  const margin = config.placement.flowerSpacingMargin;

  for (const hive of hives) {
    const minHiveDistance = flowerRadius + hive.radius + margin;
    if (distance2D(position, hive.position) < minHiveDistance - SPATIAL_EPSILON) {
      return false;
    }
  }

  for (const flower of existingFlowers) {
    const minDistance = getMinimumFlowerSpacing(
      petalSize,
      extractPetalSize(flower),
      config,
    );
    if (distance2D(position, flower.position) < minDistance - SPATIAL_EPSILON) {
      return false;
    }
  }

  for (const pending of pendingFlowers) {
    const minDistance = getMinimumFlowerSpacing(
      petalSize,
      extractPetalSize(pending),
      config,
    );
    if (distance2D(position, pending.position) < minDistance - SPATIAL_EPSILON) {
      return false;
    }
  }

  return true;
}

/**
 * Searches for a valid non-overlapping offspring position as close as possible
 * to `parentPosition` within `config.placement.maxSeedDispersalRadius`.
 *
 * The search expands outward across concentric rings and is strictly bounded
 * by `config.placement.maxPlacementAttempts`. Returns `null` when crowded.
 */
export function findFlowerOffspringPosition(
  parentPosition: Vec2,
  offspringPetalSize: number,
  existingFlowers: Iterable<FlowerFootprintLike>,
  pendingFlowers: Iterable<FlowerFootprintLike>,
  hives: Iterable<HiveFootprintLike>,
  rng: SeededRng,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): Vec2 | null {
  const maxRadius = config.placement.maxSeedDispersalRadius;
  const maxAttempts = config.placement.maxPlacementAttempts;

  if (maxAttempts <= 0 || !Number.isFinite(maxRadius) || maxRadius <= 0) {
    return null;
  }

  // Materialize iterables once so multiple candidate evaluations are deterministic
  // and safe for single-pass iterables (e.g. MapIterator).
  const existingList = Array.isArray(existingFlowers)
    ? (existingFlowers as readonly FlowerFootprintLike[])
    : Array.from(existingFlowers);
  const pendingList = Array.isArray(pendingFlowers)
    ? (pendingFlowers as readonly FlowerFootprintLike[])
    : Array.from(pendingFlowers);
  const hiveList = Array.isArray(hives)
    ? (hives as readonly HiveFootprintLike[])
    : Array.from(hives);

  // Determine the closest physically feasible ring radius from parentPosition.
  let minSearchRadius = 0;
  for (const flower of existingList) {
    if (distance2D(parentPosition, flower.position) < 1e-6) {
      const spacing = getMinimumFlowerSpacing(
        extractPetalSize(flower),
        offspringPetalSize,
        config,
      );
      if (spacing > minSearchRadius) {
        minSearchRadius = spacing;
      }
    }
  }
  for (const pending of pendingList) {
    if (distance2D(parentPosition, pending.position) < 1e-6) {
      const spacing = getMinimumFlowerSpacing(
        extractPetalSize(pending),
        offspringPetalSize,
        config,
      );
      if (spacing > minSearchRadius) {
        minSearchRadius = spacing;
      }
    }
  }

  if (minSearchRadius > maxRadius + SPATIAL_EPSILON) {
    return null;
  }

  // If no flower occupies parentPosition itself, start near one minimum flower spacing
  // so offspring still disperse naturally near the target coordinate.
  const baseRadius =
    minSearchRadius > 0
      ? Math.min(maxRadius, minSearchRadius + PLACEMENT_SAFETY_NUDGE)
      : Math.min(
          maxRadius,
          getMinimumFlowerSpacing(
            offspringPetalSize,
            offspringPetalSize,
            config,
          ),
        );
  const outerRadius =
    maxRadius - baseRadius > PLACEMENT_SAFETY_NUDGE
      ? maxRadius - 1e-6
      : maxRadius;

  const ringCount = Math.max(1, Math.min(4, Math.ceil(maxAttempts / 4)));
  let remainingAttempts = maxAttempts;

  for (let ringIndex = 0; ringIndex < ringCount && remainingAttempts > 0; ringIndex += 1) {
    const remainingRings = ringCount - ringIndex;
    const anglesInRing = Math.ceil(remainingAttempts / remainingRings);
    const t = ringCount === 1 ? 0 : ringIndex / (ringCount - 1);
    const ringRadius = lerp(baseRadius, outerRadius, t);
    const baseAngle = rng.nextFloat(0, Math.PI * 2);

    for (let angleIndex = 0; angleIndex < anglesInRing && remainingAttempts > 0; angleIndex += 1) {
      remainingAttempts -= 1;
      const angle = baseAngle + (angleIndex * Math.PI * 2) / anglesInRing;
      const candidate: Vec2 = {
        x: parentPosition.x + Math.cos(angle) * ringRadius,
        z: parentPosition.z + Math.sin(angle) * ringRadius,
      };

      if (distance2D(candidate, parentPosition) > maxRadius + SPATIAL_EPSILON) {
        continue;
      }

      if (
        isFlowerPositionValid(
          candidate,
          offspringPetalSize,
          existingList,
          pendingList,
          hiveList,
          config,
        )
      ) {
        return candidate;
      }
    }
  }

  return null;
}

/**
 * Returns all flowers whose centre is within `radius` (inclusive boundary:
 * `distance <= radius`) of `center`, preserving iteration order.
 */
export function queryFlowersInRadius(
  flowers: Iterable<Flower>,
  center: Vec2,
  radius: number,
): Flower[] {
  if (!Number.isFinite(radius) || radius < 0) {
    return [];
  }

  const results: Flower[] = [];
  const limit = radius + SPATIAL_EPSILON;

  for (const flower of flowers) {
    if (distance2D(flower.position, center) <= limit) {
      results.push(flower);
    }
  }

  return results;
}

/**
 * Mathematically advances a point from `current` towards `target` by at most
 * `maxDistance` without overshooting, clamping coordinates to `[0, fieldWidth] x [0, fieldLength]`.
 *
 * Safe for zero-distance targets (`arrived: true`, `heading: 0`, no NaN/Infinity).
 */
export function moveTowards(
  current: Vec2,
  target: Vec2,
  maxDistance: number,
  fieldWidth: number,
  fieldLength: number,
): MoveTowardsResult {
  if (!Number.isFinite(maxDistance) || maxDistance < 0) {
    throw new Error(`Invalid maxDistance: ${maxDistance}. Must be a finite non-negative number.`);
  }

  const dx = target.x - current.x;
  const dz = target.z - current.z;
  const dist = Math.hypot(dx, dz);

  if (dist <= SPATIAL_EPSILON) {
    return {
      position: {
        x: clamp(current.x, 0, fieldWidth),
        z: clamp(current.z, 0, fieldLength),
      },
      heading: 0,
      arrived: true,
    };
  }

  const heading = Math.atan2(dz, dx);

  if (maxDistance === 0) {
    return {
      position: {
        x: clamp(current.x, 0, fieldWidth),
        z: clamp(current.z, 0, fieldLength),
      },
      heading,
      arrived: false,
    };
  }

  if (dist <= maxDistance + SPATIAL_EPSILON) {
    return {
      position: {
        x: clamp(target.x, 0, fieldWidth),
        z: clamp(target.z, 0, fieldLength),
      },
      heading,
      arrived: true,
    };
  }

  const ratio = maxDistance / dist;
  return {
    position: {
      x: clamp(current.x + dx * ratio, 0, fieldWidth),
      z: clamp(current.z + dz * ratio, 0, fieldLength),
    },
    heading,
    arrived: false,
  };
}

interface IndexedFlowerEntry {
  readonly flower: Flower;
  readonly cellKey: number;
  readonly insertionOrder: number;
}

/**
 * Uniform 2D spatial grid for fast, deterministic radius queries over stationary
 * flowers (ARCHITECTURE.md §8.3).
 *
 * Results are returned in deterministic insertion order matching `world.flowers`.
 */
export class FlowerSpatialIndex {
  private readonly cellSize: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly cells: Map<number, IndexedFlowerEntry[]> = new Map();
  private readonly entriesById: Map<EntityId, IndexedFlowerEntry> = new Map();
  private nextOrder = 0;

  constructor(fieldWidth: number, fieldLength: number, cellSize = 10) {
    this.cellSize = cellSize > 0 ? cellSize : 10;
    this.cols = Math.max(1, Math.ceil(fieldWidth / this.cellSize));
    this.rows = Math.max(1, Math.ceil(fieldLength / this.cellSize));
  }

  private getCellCoords(position: Vec2): { col: number; row: number } {
    const col = clamp(Math.floor(position.x / this.cellSize), 0, this.cols - 1);
    const row = clamp(Math.floor(position.z / this.cellSize), 0, this.rows - 1);
    return { col, row };
  }

  private getCellKey(col: number, row: number): number {
    return row * this.cols + col;
  }

  /** Registers a living flower in the spatial grid. */
  add(flower: Flower): void {
    if (this.entriesById.has(flower.id)) {
      this.remove(flower.id);
    }

    const { col, row } = this.getCellCoords(flower.position);
    const cellKey = this.getCellKey(col, row);
    const entry: IndexedFlowerEntry = {
      flower,
      cellKey,
      insertionOrder: this.nextOrder,
    };
    this.nextOrder += 1;

    let bucket = this.cells.get(cellKey);
    if (!bucket) {
      bucket = [];
      this.cells.set(cellKey, bucket);
    }
    bucket.push(entry);
    this.entriesById.set(flower.id, entry);
  }

  /** Immediately removes a flower from the spatial grid so it cannot appear in queries. */
  remove(flowerId: EntityId): void {
    const entry = this.entriesById.get(flowerId);
    if (!entry) {
      return;
    }

    this.entriesById.delete(flowerId);
    const bucket = this.cells.get(entry.cellKey);
    if (!bucket) {
      return;
    }

    const index = bucket.indexOf(entry);
    if (index !== -1) {
      bucket.splice(index, 1);
    }
    if (bucket.length === 0) {
      this.cells.delete(entry.cellKey);
    }
  }

  /** Clears all indexed flowers (used on simulation reset). */
  clear(): void {
    this.cells.clear();
    this.entriesById.clear();
    this.nextOrder = 0;
  }

  /**
   * Queries all indexed living flowers within `radius` (inclusive) of `center`,
   * returned in deterministic insertion order.
   */
  queryRadius(center: Vec2, radius: number): Flower[] {
    if (!Number.isFinite(radius) || radius < 0 || this.entriesById.size === 0) {
      return [];
    }

    const minCol = clamp(
      Math.floor((center.x - radius) / this.cellSize),
      0,
      this.cols - 1,
    );
    const maxCol = clamp(
      Math.floor((center.x + radius) / this.cellSize),
      0,
      this.cols - 1,
    );
    const minRow = clamp(
      Math.floor((center.z - radius) / this.cellSize),
      0,
      this.rows - 1,
    );
    const maxRow = clamp(
      Math.floor((center.z + radius) / this.cellSize),
      0,
      this.rows - 1,
    );

    const matched: IndexedFlowerEntry[] = [];
    const limit = radius + SPATIAL_EPSILON;

    for (let row = minRow; row <= maxRow; row += 1) {
      for (let col = minCol; col <= maxCol; col += 1) {
        const bucket = this.cells.get(this.getCellKey(col, row));
        if (!bucket) {
          continue;
        }
        for (const entry of bucket) {
          if (distance2D(entry.flower.position, center) <= limit) {
            matched.push(entry);
          }
        }
      }
    }

    matched.sort((a, b) => a.insertionOrder - b.insertionOrder);
    return matched.map((entry) => entry.flower);
  }
}
