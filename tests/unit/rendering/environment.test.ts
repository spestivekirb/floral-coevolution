import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  createSimulationConfig,
  DEFAULT_SIMULATION_CONFIG,
} from '../../../src/shared/config.ts';
import {
  computeLightingState,
  createTerrainMesh,
  EnvironmentRig,
  getTerrainElevation,
} from '../../../src/rendering/index.ts';

describe('Terrain (REN-08)', () => {
  it('bounds terrain elevation strictly within [minTerrainElevation, maxTerrainElevation]', () => {
    const { fieldWidth, fieldLength, minTerrainElevation, maxTerrainElevation } =
      DEFAULT_SIMULATION_CONFIG.environment;

    let minObserved = Infinity;
    let maxObserved = -Infinity;

    for (let x = 0; x <= fieldWidth; x += 2) {
      for (let z = 0; z <= fieldLength; z += 2) {
        const y = getTerrainElevation(x, z, DEFAULT_SIMULATION_CONFIG);
        expect(Number.isFinite(y)).toBe(true);
        expect(y).toBeGreaterThanOrEqual(minTerrainElevation);
        expect(y).toBeLessThanOrEqual(maxTerrainElevation);
        if (y < minObserved) minObserved = y;
        if (y > maxObserved) maxObserved = y;
      }
    }

    // Gentle rolling hills should have non-trivial elevation variation
    expect(maxObserved - minObserved).toBeGreaterThan(0.5);
  });

  it('is deterministic and respects custom flat elevation bounds', () => {
    const first = getTerrainElevation(37.5, 62.25);
    const second = getTerrainElevation(37.5, 62.25);
    expect(first).toBe(second);

    const flatConfig = createSimulationConfig({
      environment: { minTerrainElevation: 1.5, maxTerrainElevation: 1.5 },
    });
    expect(getTerrainElevation(10, 20, flatConfig)).toBe(1.5);
    expect(getTerrainElevation(80, 90, flatConfig)).toBe(1.5);
  });

  it('creates a green terrain mesh covering [0, fieldWidth] x [0, fieldLength] with matching vertex heights', () => {
    const mesh = createTerrainMesh(DEFAULT_SIMULATION_CONFIG, 20);
    const { fieldWidth, fieldLength } = DEFAULT_SIMULATION_CONFIG.environment;

    expect(mesh.position.x).toBeCloseTo(fieldWidth / 2, 6);
    expect(mesh.position.z).toBeCloseTo(fieldLength / 2, 6);
    expect(mesh.receiveShadow).toBe(true);
    expect(mesh.userData.isTerrain).toBe(true);

    const pos = mesh.geometry.attributes.position;
    const color = mesh.geometry.attributes.color;
    expect(color).toBeDefined();

    for (let i = 0; i < pos.count; i += 1) {
      const worldX = pos.getX(i) + mesh.position.x;
      const worldZ = pos.getZ(i) + mesh.position.z;
      const expectedY = getTerrainElevation(worldX, worldZ);
      expect(pos.getY(i)).toBeCloseTo(expectedY, 6);

      // Green channel should dominate for a green meadow field
      expect(color.getY(i)).toBeGreaterThan(color.getX(i));
      expect(color.getY(i)).toBeGreaterThan(color.getZ(i));
    }

    mesh.geometry.dispose();
    (mesh.material as THREE.Material).dispose();
  });
});

describe('Day/Night Lighting (REN-13)', () => {
  it('derives phase strictly from timeOfDay across dawn, daylight, sunset and night', () => {
    expect(computeLightingState(0).phase).toBe('dawn');
    expect(computeLightingState(7.5).phase).toBe('dawn');
    expect(computeLightingState(14.99).phase).toBe('dawn');

    expect(computeLightingState(15).phase).toBe('daylight');
    expect(computeLightingState(45).phase).toBe('daylight');
    expect(computeLightingState(74.99).phase).toBe('daylight');

    expect(computeLightingState(75).phase).toBe('sunset');
    expect(computeLightingState(82.5).phase).toBe('sunset');
    expect(computeLightingState(89.99).phase).toBe('sunset');

    expect(computeLightingState(90).phase).toBe('night');
    expect(computeLightingState(105).phase).toBe('night');
    expect(computeLightingState(119.99).phase).toBe('night');
  });

  it('transitions smoothly at phase boundaries and is brighter in daylight than at night', () => {
    const dawnStart = computeLightingState(0);
    const dawnMid = computeLightingState(7.5);
    const dayStart = computeLightingState(15);
    const midday = computeLightingState(45);
    const sunsetStart = computeLightingState(75);
    const sunsetMid = computeLightingState(82.5);
    const nightStart = computeLightingState(90);
    const nightEnd = computeLightingState(119.999);

    expect(midday.sunIntensity).toBeGreaterThan(nightStart.sunIntensity);
    expect(midday.ambientIntensity).toBeGreaterThan(nightStart.ambientIntensity);
    expect(midday.hemisphereIntensity).toBeGreaterThan(
      nightStart.hemisphereIntensity,
    );

    // Gradual transitions: dawn & sunset midpoints sit between night and daylight intensity
    expect(dawnMid.sunIntensity).toBeGreaterThan(nightStart.sunIntensity);
    expect(dawnMid.sunIntensity).toBeLessThan(midday.sunIntensity);
    expect(sunsetMid.sunIntensity).toBeGreaterThan(nightStart.sunIntensity);
    expect(sunsetMid.sunIntensity).toBeLessThan(midday.sunIntensity);

    // Continuity across phase boundaries (including wrap-around from 120s -> 0s)
    expect(dawnStart.sunIntensity).toBeCloseTo(nightEnd.sunIntensity, 2);
    expect(dayStart.sunIntensity).toBeCloseTo(midday.sunIntensity, 4);
    expect(sunsetStart.sunIntensity).toBeCloseTo(midday.sunIntensity, 4);
    expect(computeLightingState(120).skyColor).toBe(dawnStart.skyColor);
  });

  it('updates Three.js scene lights and disposes cleanly via EnvironmentRig', () => {
    const scene = new THREE.Scene();
    const rig = new EnvironmentRig(scene, DEFAULT_SIMULATION_CONFIG);

    const dayState = rig.updateLighting(45, DEFAULT_SIMULATION_CONFIG);
    expect(rig.sunLight.intensity).toBeCloseTo(dayState.sunIntensity, 6);
    expect((scene.background as THREE.Color).getHex()).toBe(dayState.skyColor);

    const nightState = rig.updateLighting(105, DEFAULT_SIMULATION_CONFIG);
    expect(rig.sunLight.intensity).toBeCloseTo(nightState.sunIntensity, 6);
    expect((scene.background as THREE.Color).getHex()).toBe(nightState.skyColor);
    expect(rig.sunLight.intensity).toBeLessThan(dayState.sunIntensity);

    rig.dispose();
    expect(scene.children.length).toBe(0);
    expect(scene.background).toBeNull();
    expect(scene.fog).toBeNull();
  });

  it('uses cool moonlit night lighting that stays readable yet clearly darker than daylight', () => {
    const night = computeLightingState(105, DEFAULT_SIMULATION_CONFIG);
    const day = computeLightingState(45, DEFAULT_SIMULATION_CONFIG);

    const rgb = (hex: number) => ({
      r: (hex >> 16) & 0xff,
      g: (hex >> 8) & 0xff,
      b: hex & 0xff,
    });
    const luma = (hex: number) => {
      const { r, g, b } = rgb(hex);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };

    // Cool dark sky (blue channel dominates, clearly darker than daylight sky)
    const nightSky = rgb(night.skyColor);
    expect(nightSky.b).toBeGreaterThan(nightSky.g);
    expect(nightSky.g).toBeGreaterThan(nightSky.r);
    expect(luma(night.skyColor)).toBeLessThan(luma(day.skyColor) * 0.4);

    // Cool soft moonlight (blue channel dominates directional & ambient, readable intensities)
    const moonColor = rgb(night.sunColor);
    expect(moonColor.b).toBeGreaterThanOrEqual(moonColor.g);
    expect(moonColor.g).toBeGreaterThan(moonColor.r);
    expect(night.sunIntensity).toBeGreaterThanOrEqual(0.5);
    expect(night.ambientIntensity).toBeGreaterThanOrEqual(0.4);
    expect(night.hemisphereIntensity).toBeGreaterThanOrEqual(0.5);

    // Night remains strictly darker than daylight across every light source
    expect(night.sunIntensity).toBeLessThan(day.sunIntensity);
    expect(night.ambientIntensity).toBeLessThan(day.ambientIntensity);
    expect(night.hemisphereIntensity).toBeLessThan(day.hemisphereIntensity);
  });
});
