import { describe, expect, it } from 'vitest';
import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
} from '../../../src/shared/config.ts';
import {
  distance2D,
  getFlowerRadius,
  getFlowerWidth,
  getWorldFlightSpeed,
} from '../../../src/shared/math.ts';
import {
  createSeededRng,
  findFlowerOffspringPosition,
  FlowerSpatialIndex,
  getMinimumFlowerSpacing,
  isFlowerPositionValid,
  moveTowards,
  queryFlowersInRadius,
} from '../../../src/simulation/core/index.ts';
import { createFlower } from '../../../src/simulation/entities/index.ts';
import { makeValidFlowerGenome } from './fixtures.ts';

describe('movement mechanics (SIM-19..SIM-22)', () => {
  it('SIM-19: uninterrupted movement distance matches genetic flightSpeed over one day', () => {
    const config = DEFAULT_SIMULATION_CONFIG;
    const stepsPerDay = Math.round(
      config.time.dayDuration / config.time.fixedTimestep,
    );

    const cases: ReadonlyArray<{ speedGene: number; expectedDistance: number }> = [
      { speedGene: 1, expectedDistance: 36 },
      { speedGene: 5, expectedDistance: 100 }, // 50 reference flower widths
      { speedGene: 10, expectedDistance: 180 },
    ];

    for (const { speedGene, expectedDistance } of cases) {
      const stepDistance =
        getWorldFlightSpeed(speedGene, config) * config.time.fixedTimestep;
      // Bounce back and forth across a 90-unit span inside the 100x100 field
      // (90 is an exact integer multiple of stepDistance for genes 1, 5, and 10).
      let pos = { x: 5, z: 50 };
      let target = { x: 95, z: 50 };
      let totalTraveled = 0;

      for (let step = 0; step < stepsPerDay; step += 1) {
        const result = moveTowards(
          pos,
          target,
          stepDistance,
          config.environment.fieldWidth,
          config.environment.fieldLength,
        );
        totalTraveled += distance2D(pos, result.position);
        pos = result.position;
        if (result.arrived) {
          target = target.x === 95 ? { x: 5, z: 50 } : { x: 95, z: 50 };
        }
      }

      expect(totalTraveled).toBeCloseTo(expectedDistance, 8);
    }

    // Also verify exact single-step distance for direct flight without turns.
    const singleStep5 = moveTowards(
      { x: 10, z: 10 },
      { x: 90, z: 10 },
      getWorldFlightSpeed(5, config) * config.time.fixedTimestep,
      100,
      100,
    );
    expect(singleStep5.arrived).toBe(false);
    expect(singleStep5.heading).toBeCloseTo(0, 12);
    expect(singleStep5.position.x - 10).toBeCloseTo((100 / 120) * 0.05, 12);
  });

  it('SIM-20: target arrival snaps cleanly to target with no overshooting', () => {
    const exact = moveTowards({ x: 10, z: 10 }, { x: 13, z: 14 }, 5, 100, 100);
    expect(exact.arrived).toBe(true);
    expect(exact.position).toEqual({ x: 13, z: 14 });
    expect(exact.heading).toBeCloseTo(Math.atan2(4, 3), 12);

    const overshootPrevented = moveTowards(
      { x: 10, z: 10 },
      { x: 11, z: 10 },
      25,
      100,
      100,
    );
    expect(overshootPrevented.arrived).toBe(true);
    expect(overshootPrevented.position).toEqual({ x: 11, z: 10 });
  });

  it('SIM-21: zero-distance target produces finite values and arrived=true without NaN', () => {
    const result = moveTowards({ x: 42.5, z: 17.25 }, { x: 42.5, z: 17.25 }, 1.5, 100, 100);
    expect(result.arrived).toBe(true);
    expect(result.position).toEqual({ x: 42.5, z: 17.25 });
    expect(Number.isFinite(result.heading)).toBe(true);
    expect(result.heading).toBe(0);

    const zeroStep = moveTowards({ x: 10, z: 10 }, { x: 20, z: 10 }, 0, 100, 100);
    expect(zeroStep.arrived).toBe(false);
    expect(zeroStep.position).toEqual({ x: 10, z: 10 });

    expect(() => moveTowards({ x: 0, z: 0 }, { x: 1, z: 1 }, -1, 100, 100)).toThrow();
  });

  it('SIM-22: movement clamps resulting coordinates to field boundaries', () => {
    const beyondMax = moveTowards({ x: 99, z: 99 }, { x: 120, z: 120 }, 10, 100, 100);
    expect(beyondMax.position.x).toBeLessThanOrEqual(100);
    expect(beyondMax.position.z).toBeLessThanOrEqual(100);
    expect(beyondMax.position.x).toBeGreaterThanOrEqual(0);
    expect(beyondMax.position.z).toBeGreaterThanOrEqual(0);

    const beyondMin = moveTowards({ x: 1, z: 1 }, { x: -10, z: -10 }, 10, 100, 100);
    expect(beyondMin.position).toEqual({ x: 0, z: 0 });
  });
});

describe('spatial queries and flower placement (SIM-25..SIM-34)', () => {
  it('SIM-25..SIM-27: radius query returns nearby flowers, excludes distant, and includes exact boundary', () => {
    const fNear = createFlower({
      id: 'flower-1',
      genome: makeValidFlowerGenome(),
      position: { x: 52, z: 50 },
    });
    const fExactAxis = createFlower({
      id: 'flower-2',
      genome: makeValidFlowerGenome(),
      position: { x: 55, z: 50 }, // dist = 5.0 exactly
    });
    const fExactDiag = createFlower({
      id: 'flower-3',
      genome: makeValidFlowerGenome(),
      position: { x: 53, z: 54 }, // 3-4-5 triangle -> dist = 5.0 exactly
    });
    const fOutside = createFlower({
      id: 'flower-4',
      genome: makeValidFlowerGenome(),
      position: { x: 55.001, z: 50 }, // dist > 5.0
    });
    const fFar = createFlower({
      id: 'flower-5',
      genome: makeValidFlowerGenome(),
      position: { x: 80, z: 80 },
    });

    const all = [fNear, fExactAxis, fExactDiag, fOutside, fFar];
    const center = { x: 50, z: 50 };

    const direct = queryFlowersInRadius(all, center, 5);
    expect(direct.map((f) => f.id)).toEqual(['flower-1', 'flower-2', 'flower-3']);

    // Verify FlowerSpatialIndex returns identical deterministic results
    const index = new FlowerSpatialIndex(100, 100);
    for (const f of all) {
      index.add(f);
    }
    const indexed = index.queryRadius(center, 5);
    expect(indexed.map((f) => f.id)).toEqual(['flower-1', 'flower-2', 'flower-3']);
    expect(index.queryRadius(center, -1)).toEqual([]);
  });

  it('SIM-34: removed flowers immediately disappear from spatial queries', () => {
    const f1 = createFlower({
      id: 'flower-1',
      genome: makeValidFlowerGenome(),
      position: { x: 20, z: 20 },
    });
    const f2 = createFlower({
      id: 'flower-2',
      genome: makeValidFlowerGenome(),
      position: { x: 22, z: 20 },
    });

    const index = new FlowerSpatialIndex(100, 100);
    index.add(f1);
    index.add(f2);
    expect(index.queryRadius({ x: 20, z: 20 }, 5).map((f) => f.id)).toEqual([
      'flower-1',
      'flower-2',
    ]);

    index.remove('flower-1');
    expect(index.queryRadius({ x: 20, z: 20 }, 5).map((f) => f.id)).toEqual([
      'flower-2',
    ]);
  });

  it('SIM-28 & SIM-29: flower footprint and minimum flower spacing match TEST_PLAN.md example', () => {
    // Verify footprint table (petalSize 1, 5, 10)
    expect(getFlowerWidth(1)).toBeCloseTo(0.4, 10);
    expect(getFlowerRadius(1)).toBeCloseTo(0.2, 10);
    expect(getFlowerWidth(5)).toBeCloseTo(2.0, 10);
    expect(getFlowerRadius(5)).toBeCloseTo(1.0, 10);
    expect(getFlowerWidth(10)).toBeCloseTo(4.0, 10);
    expect(getFlowerRadius(10)).toBeCloseTo(2.0, 10);

    // TEST_PLAN.md §7.5 example: Flower A radius 1.0 (petalSize 5), Flower B radius 0.6 (petalSize 3), margin 0.1 => 1.7
    expect(getMinimumFlowerSpacing(5, 3)).toBeCloseTo(1.7, 10);

    const existing = [
      { position: { x: 50, z: 50 }, petalSize: 5 },
    ];

    expect(
      isFlowerPositionValid({ x: 51.699, z: 50 }, 3, existing, [], []),
    ).toBe(false);
    expect(
      isFlowerPositionValid({ x: 51.7, z: 50 }, 3, existing, [], []),
    ).toBe(true);
  });

  it('SIM-30: rejects placements overlapping a hive footprint plus spacing margin', () => {
    const hives = [{ position: { x: 50, z: 50 }, radius: 1.5 }];
    // petalSize 5 => radius 1.0; min hive dist = 1.0 + 1.5 + 0.1 = 2.6
    expect(
      isFlowerPositionValid({ x: 52.59, z: 50 }, 5, [], [], hives),
    ).toBe(false);
    expect(
      isFlowerPositionValid({ x: 52.6, z: 50 }, 5, [], [], hives),
    ).toBe(true);
  });

  it('SIM-31: enforces entire flower footprint remaining inside field boundaries', () => {
    // petalSize 10 => radius 2.0
    expect(isFlowerPositionValid({ x: 1.99, z: 50 }, 10, [], [], [])).toBe(false);
    expect(isFlowerPositionValid({ x: 2.0, z: 50 }, 10, [], [], [])).toBe(true);
    expect(isFlowerPositionValid({ x: 98.0, z: 50 }, 10, [], [], [])).toBe(true);
    expect(isFlowerPositionValid({ x: 98.01, z: 50 }, 10, [], [], [])).toBe(false);
    expect(isFlowerPositionValid({ x: 50, z: 1.99 }, 10, [], [], [])).toBe(false);
    expect(isFlowerPositionValid({ x: 50, z: 98.01 }, 10, [], [], [])).toBe(false);
  });

  it('SIM-32: crowded environment placement search terminates cleanly and returns null', () => {
    const parentPos = { x: 50, z: 50 };
    const existing: Array<{ position: { x: number; z: number }; petalSize: number }> = [
      { position: parentPos, petalSize: 10 },
    ];
    // Pack large flowers tightly across the entire dispersal zone around (50, 50)
    for (let dx = -6; dx <= 6; dx += 2) {
      for (let dz = -6; dz <= 6; dz += 2) {
        if (dx === 0 && dz === 0) continue;
        existing.push({
          position: { x: parentPos.x + dx, z: parentPos.z + dz },
          petalSize: 10,
        });
      }
    }

    const rng = createSeededRng(42);
    const result = findFlowerOffspringPosition(
      parentPos,
      10,
      existing,
      [],
      [],
      rng,
      DEFAULT_SIMULATION_CONFIG,
    );
    expect(result).toBeNull();

    // Also verifies searching closest valid ring first when open space exists
    const singleParent = [{ position: parentPos, petalSize: 5 }];
    const found = findFlowerOffspringPosition(
      parentPos,
      5,
      singleParent,
      [],
      [],
      createSeededRng(7),
      DEFAULT_SIMULATION_CONFIG,
    );
    expect(found).not.toBeNull();
    const minDist = getMinimumFlowerSpacing(5, 5); // 2.1
    const dist = distance2D(parentPos, found!);
    expect(dist).toBeGreaterThanOrEqual(minDist);
    // Should be on the innermost ring close to minDist, well below maxSeedDispersalRadius (5)
    expect(dist).toBeLessThan(minDist + 0.05);
    expect(dist).toBeLessThanOrEqual(
      DEFAULT_SIMULATION_CONFIG.placement.maxSeedDispersalRadius,
    );
  });

  it('SIM-33: pending births are accounted for during placement validation and search', () => {
    const parentPos = { x: 50, z: 50 };
    const existing = [{ position: parentPos, petalSize: 5 }];
    const pending: Array<{ position: { x: number; z: number }; petalSize: number }> = [];
    const rng = createSeededRng(123);

    // Place 6 offspring simultaneously in the same step into pending[]
    for (let i = 0; i < 6; i += 1) {
      const pos = findFlowerOffspringPosition(
        parentPos,
        5,
        existing,
        pending,
        [],
        rng,
        DEFAULT_SIMULATION_CONFIG,
      );
      expect(pos).not.toBeNull();
      expect(
        isFlowerPositionValid(pos!, 5, existing, pending, [], DEFAULT_SIMULATION_CONFIG),
      ).toBe(true);
      pending.push({ position: pos!, petalSize: 5 });
    }

    // Verify no pair among existing + pending overlaps
    const combined = [...existing, ...pending];
    const minSpacing = getMinimumFlowerSpacing(5, 5);
    for (let i = 0; i < combined.length; i += 1) {
      for (let j = i + 1; j < combined.length; j += 1) {
        expect(
          distance2D(combined[i]!.position, combined[j]!.position),
        ).toBeGreaterThanOrEqual(minSpacing - 1e-9);
      }
    }

    // Confirm impossible dispersal radius (< minSpacing) returns null cleanly
    const tightConfig = createSimulationConfig({
      placement: { maxSeedDispersalRadius: 1.0 },
    });
    expect(
      findFlowerOffspringPosition(
        parentPos,
        5,
        existing,
        [],
        [],
        createSeededRng(1),
        tightConfig,
      ),
    ).toBeNull();
  });
});
