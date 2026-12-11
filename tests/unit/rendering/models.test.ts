import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { getFlowerRadius, getFlowerWidth } from '../../../src/shared/math.ts';
import type {
  ReadonlyBee,
  ReadonlyFlower,
  ReadonlyHive,
} from '../../../src/shared/types.ts';
import {
  createBeeModel,
  createFlowerModel,
  createHiveModel,
  getBeeYawFromHeading,
  getTerrainElevation,
  measureHorizontalFootprint,
  ModelResourcePool,
  updateBeeTransform,
} from '../../../src/rendering/index.ts';

function makeBee(overrides?: Partial<ReadonlyBee>): ReadonlyBee {
  return {
    id: 'bee-1',
    hiveId: 'hive-1',
    genome: {
      preferredColor: { r: 220, g: 40, b: 120 },
      colorSelectivity: 0.4,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    birthTime: 0,
    exemptFromDailySurvival: false,
    age: 10,
    position: { x: 25, z: 30 },
    heading: 0,
    state: 'searching',
    targetFlowerId: null,
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 0,
    dailyNectarCollected: 0,
    lifetimeNectarCollected: 0,
    depositedNectarCredit: 0,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    visitedFlowerIdsToday: [],
    offspringCount: 0,
    ...overrides,
  };
}

function makeFlowerForPetalSize(
  petalSize: number,
  color = { r: 210, g: 60, b: 145 },
): ReadonlyFlower {
  // Maintain valid weighted budget: petalSize + corollaDepth + corollaWidth + 2 * nectarProduction = 20
  const nectarProduction = petalSize >= 9 ? 1 : 2;
  const remaining = 20 - petalSize - 2 * nectarProduction;
  const corollaDepth = Math.min(10, Math.max(1, Math.floor(remaining / 2)));
  const corollaWidth = remaining - corollaDepth;

  return {
    id: `flower-p${petalSize}`,
    genome: {
      color,
      petalSize,
      corollaDepth,
      corollaWidth,
      nectarProduction,
      reproductiveInvestment: 0.5,
    },
    birthTime: 0,
    position: { x: 40, z: 60 },
    age: 0,
    remainingNectarVisits: 4,
    offspringCount: 0,
  };
}

function makeHive(overrides?: Partial<ReadonlyHive>): ReadonlyHive {
  return {
    id: 'hive-1',
    position: { x: 50, z: 50 },
    radius: DEFAULT_SIMULATION_CONFIG.environment.hiveRadius,
    founderGenome: {
      preferredColor: { r: 100, g: 150, b: 200 },
      colorSelectivity: 0.3,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    dailyBirths: 0,
    dailyDeaths: 0,
    totalDepositedNectar: 0,
    ...overrides,
  };
}

describe('Procedural Models (REN-01 to REN-07, REN-12)', () => {
  let pool: ModelResourcePool;

  beforeEach(() => {
    pool = new ModelResourcePool();
  });

  afterEach(() => {
    pool.dispose();
  });

  it('REN-01: builds a bee model with yellow body, black stripes, eyes, antennae, stinger, and translucent wings', () => {
    const bee = makeBee();
    const model = createBeeModel(bee, pool, DEFAULT_SIMULATION_CONFIG);

    const names = new Set(model.children.map((child) => child.name));
    expect(names.has('bee-body')).toBe(true);
    expect(names.has('bee-stripe-1')).toBe(true);
    expect(names.has('bee-stripe-2')).toBe(true);
    expect(names.has('bee-stripe-3')).toBe(true);
    expect(names.has('bee-eye-left')).toBe(true);
    expect(names.has('bee-eye-right')).toBe(true);
    expect(names.has('bee-antenna-left')).toBe(true);
    expect(names.has('bee-antenna-right')).toBe(true);
    expect(names.has('bee-stinger')).toBe(true);
    expect(names.has('bee-wing-left')).toBe(true);
    expect(names.has('bee-wing-right')).toBe(true);

    const wing = model.getObjectByName('bee-wing-left') as THREE.Mesh;
    const wingMat = wing.material as THREE.MeshStandardMaterial;
    expect(wingMat.transparent).toBe(true);
    expect(wingMat.opacity).toBeLessThan(1);

    expect(model.userData.entitySelection).toEqual({ kind: 'bee', id: 'bee-1' });
  });

  it('REN-07: all bees share identical visual geometry and materials regardless of genome', () => {
    const beeA = makeBee({
      id: 'bee-a',
      genome: {
        preferredColor: { r: 255, g: 0, b: 0 },
        colorSelectivity: 0.9,
        proboscisLength: 10,
        bodyWidth: 1,
        flightSpeed: 8,
        detectionRadius: 1,
      },
    });
    const beeB = makeBee({
      id: 'bee-b',
      genome: {
        preferredColor: { r: 0, g: 0, b: 255 },
        colorSelectivity: 0.05,
        proboscisLength: 1,
        bodyWidth: 10,
        flightSpeed: 1,
        detectionRadius: 8,
      },
    });

    const modelA = createBeeModel(beeA, pool, DEFAULT_SIMULATION_CONFIG);
    const modelB = createBeeModel(beeB, pool, DEFAULT_SIMULATION_CONFIG);

    expect(modelA.children.length).toBe(modelB.children.length);
    for (let i = 0; i < modelA.children.length; i += 1) {
      const meshA = modelA.children[i] as THREE.Mesh;
      const meshB = modelB.children[i] as THREE.Mesh;
      expect(meshA.geometry).toBe(meshB.geometry);
      expect(meshA.material).toBe(meshB.material);
      expect(meshA.scale.equals(meshB.scale)).toBe(true);
    }
  });

  it('REN-12: orients bee local forward (+Z) along movement heading and hovers above terrain', () => {
    const headings = [
      0,
      Math.PI / 4,
      Math.PI / 2,
      (3 * Math.PI) / 4,
      Math.PI,
      -Math.PI / 2,
    ];
    const up = new THREE.Vector3(0, 1, 0);

    for (const heading of headings) {
      const yaw = getBeeYawFromHeading(heading);
      const forward = new THREE.Vector3(0, 0, 1).applyAxisAngle(up, yaw);
      expect(forward.x).toBeCloseTo(Math.cos(heading), 6);
      expect(forward.z).toBeCloseTo(Math.sin(heading), 6);
    }

    const bee = makeBee({ position: { x: 42, z: 68 }, heading: Math.PI / 3 });
    const model = createBeeModel(bee, pool, DEFAULT_SIMULATION_CONFIG);
    const groundY = getTerrainElevation(42, 68, DEFAULT_SIMULATION_CONFIG);
    expect(model.position.x).toBe(42);
    expect(model.position.z).toBe(68);
    expect(model.position.y).toBeGreaterThan(groundY);

    const movedBee = makeBee({
      position: { x: 70, z: 20 },
      heading: -Math.PI / 6,
    });
    updateBeeTransform(model, movedBee, DEFAULT_SIMULATION_CONFIG);
    expect(model.position.x).toBe(70);
    expect(model.position.z).toBe(20);
    expect(model.rotation.y).toBeCloseTo(getBeeYawFromHeading(-Math.PI / 6), 6);
  });

  it('REN-02 & REN-03: builds flower model with stem, leaves, centre, and petals matching genome RGB', () => {
    const targetRgb = { r: 235, g: 72, b: 164 };
    const flower = makeFlowerForPetalSize(5, targetRgb);
    const model = createFlowerModel(flower, pool, DEFAULT_SIMULATION_CONFIG);

    expect(model.getObjectByName('flower-stem')).toBeDefined();
    expect(model.getObjectByName('flower-leaf-1')).toBeDefined();
    expect(model.getObjectByName('flower-leaf-2')).toBeDefined();
    expect(model.getObjectByName('flower-center')).toBeDefined();
    expect(model.getObjectByName('flower-petal-0')).toBeDefined();
    expect(model.getObjectByName('flower-petal-7')).toBeDefined();
    expect(model.userData.entitySelection).toEqual({
      kind: 'flower',
      id: flower.id,
    });

    const petal = model.getObjectByName('flower-petal-0') as THREE.Mesh;
    const petalMaterial = petal.material as THREE.MeshStandardMaterial;
    const srgb = { r: 0, g: 0, b: 0 };
    petalMaterial.color.getRGB(srgb, THREE.SRGBColorSpace);

    expect(Math.round(srgb.r * 255)).toBe(targetRgb.r);
    expect(Math.round(srgb.g * 255)).toBe(targetRgb.g);
    expect(Math.round(srgb.b * 255)).toBe(targetRgb.b);
    expect(petalMaterial.userData.rgbColor).toEqual(targetRgb);
  });

  it('REN-04 & REN-05: flower visible diameter matches 0.4 * petalSize and stays within footprint radius 0.2 * petalSize for petalSize 1..10', () => {
    for (let petalSize = 1; petalSize <= 10; petalSize += 1) {
      const flower = makeFlowerForPetalSize(petalSize);
      const model = createFlowerModel(flower, pool, DEFAULT_SIMULATION_CONFIG);
      const footprint = measureHorizontalFootprint(model);

      const expectedWidth = getFlowerWidth(petalSize, DEFAULT_SIMULATION_CONFIG);
      const expectedRadius = getFlowerRadius(
        petalSize,
        DEFAULT_SIMULATION_CONFIG,
      );

      expect(footprint.widthX).toBeCloseTo(expectedWidth, 4);
      expect(footprint.widthZ).toBeCloseTo(expectedWidth, 4);
      expect(footprint.maxRadialDistance).toBeLessThanOrEqual(
        expectedRadius + 1e-4,
      );
    }
  });

  it('REN-06: builds a visually identifiable, selectable hive model respecting hive.radius', () => {
    const hive = makeHive({ position: { x: 18, z: 77 }, radius: 1.5 });
    const model = createHiveModel(hive, pool, DEFAULT_SIMULATION_CONFIG);

    expect(model.getObjectByName('hive-base')).toBeDefined();
    expect(model.getObjectByName('hive-tier-1')).toBeDefined();
    expect(model.getObjectByName('hive-cap')).toBeDefined();
    expect(model.getObjectByName('hive-entrance')).toBeDefined();
    expect(model.userData.entitySelection).toEqual({
      kind: 'hive',
      id: 'hive-1',
    });

    const groundY = getTerrainElevation(18, 77, DEFAULT_SIMULATION_CONFIG);
    expect(model.position.x).toBe(18);
    expect(model.position.y).toBeCloseTo(groundY, 6);
    expect(model.position.z).toBe(77);

    const footprint = measureHorizontalFootprint(model);
    expect(footprint.maxRadialDistance).toBeLessThanOrEqual(hive.radius + 1e-4);
  });
});
