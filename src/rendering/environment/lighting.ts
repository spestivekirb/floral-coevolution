import * as THREE from 'three';
import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import { clamp, getDayPhase, lerp } from '../../shared/math.ts';
import type {
  DayPhase,
  DeepReadonly,
  SimulationConfig,
} from '../../shared/types.ts';
import { createTerrainMesh } from './terrain.ts';

/** Pure lighting and sky parameters derived strictly from simulation timeOfDay. */
export interface LightingState {
  readonly phase: DayPhase;
  readonly timeOfDay: number;
  readonly normalizedTimeOfDay: number;
  readonly sunElevation: number;
  readonly sunPosition: {
    readonly x: number;
    readonly y: number;
    readonly z: number;
  };
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly ambientColor: number;
  readonly ambientIntensity: number;
  readonly hemisphereSkyColor: number;
  readonly hemisphereGroundColor: number;
  readonly hemisphereIntensity: number;
  readonly skyColor: number;
  readonly fogColor: number;
}

interface LightingPalette {
  readonly skyColor: number;
  readonly fogColor: number;
  readonly sunColor: number;
  readonly sunIntensity: number;
  readonly ambientColor: number;
  readonly ambientIntensity: number;
  readonly hemisphereSkyColor: number;
  readonly hemisphereGroundColor: number;
  readonly hemisphereIntensity: number;
}

const NIGHT_PALETTE: LightingPalette = {
  skyColor: 0x162238,
  fogColor: 0x1a2740,
  sunColor: 0x7a99c8,
  sunIntensity: 0.28,
  ambientColor: 0x2a3b5c,
  ambientIntensity: 0.32,
  hemisphereSkyColor: 0x324870,
  hemisphereGroundColor: 0x1c2b20,
  hemisphereIntensity: 0.35,
};

const DAWN_PEAK_PALETTE: LightingPalette = {
  skyColor: 0xf0a67e,
  fogColor: 0xe8a580,
  sunColor: 0xffb470,
  sunIntensity: 0.85,
  ambientColor: 0xd99e7c,
  ambientIntensity: 0.45,
  hemisphereSkyColor: 0xf5b990,
  hemisphereGroundColor: 0x3d5434,
  hemisphereIntensity: 0.55,
};

const DAYLIGHT_PALETTE: LightingPalette = {
  skyColor: 0x87ceeb,
  fogColor: 0xa9dcf0,
  sunColor: 0xfff8e7,
  sunIntensity: 1.45,
  ambientColor: 0xdbeeff,
  ambientIntensity: 0.55,
  hemisphereSkyColor: 0x9cd8f5,
  hemisphereGroundColor: 0x4a7038,
  hemisphereIntensity: 0.75,
};

const SUNSET_PEAK_PALETTE: LightingPalette = {
  skyColor: 0xe37d5b,
  fogColor: 0xd97d60,
  sunColor: 0xff8c52,
  sunIntensity: 0.8,
  ambientColor: 0xcf8068,
  ambientIntensity: 0.42,
  hemisphereSkyColor: 0xed9674,
  hemisphereGroundColor: 0x3a472e,
  hemisphereIntensity: 0.52,
};

function smoothstep(t: number): number {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
}

function lerpHexColor(hexA: number, hexB: number, t: number): number {
  const c = clamp(t, 0, 1);
  const rA = (hexA >> 16) & 0xff;
  const gA = (hexA >> 8) & 0xff;
  const bA = hexA & 0xff;

  const rB = (hexB >> 16) & 0xff;
  const gB = (hexB >> 8) & 0xff;
  const bB = hexB & 0xff;

  const r = Math.round(lerp(rA, rB, c));
  const g = Math.round(lerp(gA, gB, c));
  const b = Math.round(lerp(bA, bB, c));

  return (r << 16) | (g << 8) | b;
}

function lerpPalette(
  a: LightingPalette,
  b: LightingPalette,
  t: number,
): LightingPalette {
  const s = smoothstep(t);
  return {
    skyColor: lerpHexColor(a.skyColor, b.skyColor, s),
    fogColor: lerpHexColor(a.fogColor, b.fogColor, s),
    sunColor: lerpHexColor(a.sunColor, b.sunColor, s),
    sunIntensity: lerp(a.sunIntensity, b.sunIntensity, s),
    ambientColor: lerpHexColor(a.ambientColor, b.ambientColor, s),
    ambientIntensity: lerp(a.ambientIntensity, b.ambientIntensity, s),
    hemisphereSkyColor: lerpHexColor(
      a.hemisphereSkyColor,
      b.hemisphereSkyColor,
      s,
    ),
    hemisphereGroundColor: lerpHexColor(
      a.hemisphereGroundColor,
      b.hemisphereGroundColor,
      s,
    ),
    hemisphereIntensity: lerp(a.hemisphereIntensity, b.hemisphereIntensity, s),
  };
}

/**
 * Pure function computing cosmetic sky and lighting state strictly from
 * `timeOfDay` and `config.time`. Transitions smoothly across dawn, daylight,
 * sunset and night without maintaining any independent clock.
 */
export function computeLightingState(
  timeOfDay: number,
  config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
): LightingState {
  const {
    dayDuration,
    dawnDuration,
    daylightDuration,
    sunsetDuration,
    nightDuration,
  } = config.time;
  const { fieldWidth, fieldLength } = config.environment;

  const wrappedTime =
    dayDuration > 0
      ? ((timeOfDay % dayDuration) + dayDuration) % dayDuration
      : 0;
  const normalizedTimeOfDay = dayDuration > 0 ? wrappedTime / dayDuration : 0;
  const phase = getDayPhase(wrappedTime, config as SimulationConfig);

  const dawnEnd = dawnDuration;
  const daylightEnd = dawnEnd + daylightDuration;
  const sunsetEnd = daylightEnd + sunsetDuration;

  let palette: LightingPalette;
  let sunArcAngle: number; // 0 = east horizon, PI/2 = zenith, PI = west horizon

  if (wrappedTime < dawnEnd && dawnDuration > 0) {
    const u = wrappedTime / dawnDuration;
    palette =
      u < 0.5
        ? lerpPalette(NIGHT_PALETTE, DAWN_PEAK_PALETTE, u * 2)
        : lerpPalette(DAWN_PEAK_PALETTE, DAYLIGHT_PALETTE, (u - 0.5) * 2);
    sunArcAngle = lerp(0.08, 0.25, u) * Math.PI;
  } else if (wrappedTime < daylightEnd && daylightDuration > 0) {
    const u = (wrappedTime - dawnEnd) / daylightDuration;
    palette = DAYLIGHT_PALETTE;
    sunArcAngle = lerp(0.25, 0.75, u) * Math.PI;
  } else if (wrappedTime < sunsetEnd && sunsetDuration > 0) {
    const u = (wrappedTime - daylightEnd) / sunsetDuration;
    palette =
      u < 0.5
        ? lerpPalette(DAYLIGHT_PALETTE, SUNSET_PEAK_PALETTE, u * 2)
        : lerpPalette(SUNSET_PEAK_PALETTE, NIGHT_PALETTE, (u - 0.5) * 2);
    sunArcAngle = lerp(0.75, 0.92, u) * Math.PI;
  } else {
    const u =
      nightDuration > 0 ? clamp((wrappedTime - sunsetEnd) / nightDuration, 0, 1) : 0;
    palette = NIGHT_PALETTE;
    // Gentle moonlight arc across the night sky so terrain & entities stay readable.
    sunArcAngle = lerp(0.2, 0.8, u) * Math.PI;
  }

  const centerX = fieldWidth / 2;
  const centerZ = fieldLength / 2;
  const orbitRadius = Math.max(fieldWidth, fieldLength) * 0.85;
  const sunElevation = Math.sin(sunArcAngle);

  const sunPosition = {
    x: centerX + Math.cos(sunArcAngle) * orbitRadius,
    y: Math.max(12, sunElevation * orbitRadius),
    z: centerZ + orbitRadius * 0.35,
  };

  return {
    phase,
    timeOfDay: wrappedTime,
    normalizedTimeOfDay,
    sunElevation,
    sunPosition,
    ...palette,
  };
}

/**
 * Manages the Three.js terrain mesh, sky background, fog, and dynamic day/night lights.
 */
export class EnvironmentRig {
  readonly terrainMesh: THREE.Mesh;
  readonly sunLight: THREE.DirectionalLight;
  readonly ambientLight: THREE.AmbientLight;
  readonly hemisphereLight: THREE.HemisphereLight;

  private readonly scene: THREE.Scene;
  private readonly skyColor: THREE.Color;
  private readonly fog: THREE.Fog;
  private lastLightingState: LightingState;

  constructor(
    scene: THREE.Scene,
    config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
  ) {
    this.scene = scene;
    this.terrainMesh = createTerrainMesh(config);
    this.scene.add(this.terrainMesh);

    const { fieldWidth, fieldLength } = config.environment;
    const centerX = fieldWidth / 2;
    const centerZ = fieldLength / 2;
    const shadowHalfExtent = Math.max(fieldWidth, fieldLength) * 0.65;

    this.sunLight = new THREE.DirectionalLight(
      DAYLIGHT_PALETTE.sunColor,
      DAYLIGHT_PALETTE.sunIntensity,
    );
    this.sunLight.name = 'sun-light';
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = Math.max(fieldWidth, fieldLength) * 3;
    this.sunLight.shadow.camera.left = -shadowHalfExtent;
    this.sunLight.shadow.camera.right = shadowHalfExtent;
    this.sunLight.shadow.camera.top = shadowHalfExtent;
    this.sunLight.shadow.camera.bottom = -shadowHalfExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.target.position.set(centerX, 0, centerZ);
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.ambientLight = new THREE.AmbientLight(
      DAYLIGHT_PALETTE.ambientColor,
      DAYLIGHT_PALETTE.ambientIntensity,
    );
    this.ambientLight.name = 'ambient-light';
    this.scene.add(this.ambientLight);

    this.hemisphereLight = new THREE.HemisphereLight(
      DAYLIGHT_PALETTE.hemisphereSkyColor,
      DAYLIGHT_PALETTE.hemisphereGroundColor,
      DAYLIGHT_PALETTE.hemisphereIntensity,
    );
    this.hemisphereLight.name = 'hemisphere-light';
    this.scene.add(this.hemisphereLight);

    this.skyColor = new THREE.Color(DAYLIGHT_PALETTE.skyColor);
    this.scene.background = this.skyColor;

    this.fog = new THREE.Fog(
      DAYLIGHT_PALETTE.fogColor,
      Math.max(fieldWidth, fieldLength) * 1.1,
      Math.max(fieldWidth, fieldLength) * 3.2,
    );
    this.scene.fog = this.fog;

    this.lastLightingState = this.updateLighting(0, config);
  }

  getLightingState(): LightingState {
    return this.lastLightingState;
  }

  updateLighting(
    timeOfDay: number,
    config: DeepReadonly<SimulationConfig> = DEFAULT_SIMULATION_CONFIG,
  ): LightingState {
    const state = computeLightingState(timeOfDay, config);
    this.lastLightingState = state;

    this.sunLight.color.setHex(state.sunColor);
    this.sunLight.intensity = state.sunIntensity;
    this.sunLight.position.set(
      state.sunPosition.x,
      state.sunPosition.y,
      state.sunPosition.z,
    );

    this.ambientLight.color.setHex(state.ambientColor);
    this.ambientLight.intensity = state.ambientIntensity;

    this.hemisphereLight.color.setHex(state.hemisphereSkyColor);
    this.hemisphereLight.groundColor.setHex(state.hemisphereGroundColor);
    this.hemisphereLight.intensity = state.hemisphereIntensity;

    this.skyColor.setHex(state.skyColor);
    this.fog.color.setHex(state.fogColor);

    return state;
  }

  dispose(): void {
    this.scene.remove(this.terrainMesh);
    this.terrainMesh.geometry.dispose();
    if (Array.isArray(this.terrainMesh.material)) {
      for (const material of this.terrainMesh.material) {
        material.dispose();
      }
    } else {
      this.terrainMesh.material.dispose();
    }

    this.scene.remove(this.sunLight);
    this.scene.remove(this.sunLight.target);
    this.sunLight.dispose();

    this.scene.remove(this.ambientLight);
    this.ambientLight.dispose();

    this.scene.remove(this.hemisphereLight);
    this.hemisphereLight.dispose();

    this.scene.background = null;
    this.scene.fog = null;
  }
}
