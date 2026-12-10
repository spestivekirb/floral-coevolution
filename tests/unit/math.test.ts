import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../src/shared/config.ts';
import {
  clamp,
  computeSimulationClock,
  distance2D,
  distanceSquared2D,
  getDayPhase,
  getFlowerRadius,
  getFlowerWidth,
  getPollenProduction,
  getWorldDetectionRadius,
  getWorldFlightSpeed,
  isWithinField,
  lerp,
} from '../../src/shared/math.ts';

describe('numeric and 2D math utilities', () => {
  it('clamps values to [min, max]', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-3, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
    expect(() => clamp(5, 10, 0)).toThrow();
  });

  it('linearly interpolates values', () => {
    expect(lerp(10, 20, 0)).toBe(10);
    expect(lerp(10, 20, 0.5)).toBe(15);
    expect(lerp(10, 20, 1)).toBe(20);
  });

  it('computes 2D distances on the XZ plane', () => {
    expect(distanceSquared2D({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(25);
    expect(distance2D({ x: 0, z: 0 }, { x: 3, z: 4 })).toBe(5);
  });

  it('checks field boundary containment including radius', () => {
    expect(isWithinField({ x: 50, z: 50 }, 2, 100, 100)).toBe(true);
    expect(isWithinField({ x: 2, z: 2 }, 2, 100, 100)).toBe(true);
    expect(isWithinField({ x: 1.9, z: 50 }, 2, 100, 100)).toBe(false);
    expect(isWithinField({ x: 50, z: 98.1 }, 2, 100, 100)).toBe(false);
  });
});

describe('derived biological and environmental scale helpers', () => {
  it('derives pollenProduction from reproductiveInvestment', () => {
    expect(getPollenProduction(0)).toBe(1);
    expect(getPollenProduction(1)).toBe(0);
    expect(getPollenProduction(0.35)).toBeCloseTo(0.65, 10);
  });

  it('matches flower width and radius table in DESIGN.md §2.2 and §8.6', () => {
    expect(getFlowerWidth(1)).toBeCloseTo(0.4, 10);
    expect(getFlowerWidth(5)).toBeCloseTo(2.0, 10);
    expect(getFlowerWidth(10)).toBeCloseTo(4.0, 10);

    expect(getFlowerRadius(1)).toBeCloseTo(0.2, 10);
    expect(getFlowerRadius(5)).toBeCloseTo(1.0, 10);
    expect(getFlowerRadius(10)).toBeCloseTo(2.0, 10);
  });

  it('computes flight speeds with default 3.0 flightSpeedMultiplier and custom multipliers', () => {
    // Default 3.0x: gene 1 -> 108/120 = 0.9, gene 5 -> 300/120 = 2.5, gene 10 -> 540/120 = 4.5
    expect(getWorldFlightSpeed(1)).toBeCloseTo(0.9, 10);
    expect(getWorldFlightSpeed(5)).toBeCloseTo(2.5, 10);
    expect(getWorldFlightSpeed(10)).toBeCloseTo(4.5, 10);

    // Custom multiplier 1.0x preserves base travel distance formula
    const mult1 = createSimulationConfig({ behavior: { flightSpeedMultiplier: 1.0 } });
    expect(getWorldFlightSpeed(1, mult1)).toBeCloseTo(0.3, 10);
    expect(getWorldFlightSpeed(5, mult1)).toBeCloseTo(100 / 120, 10);
    expect(getWorldFlightSpeed(10, mult1)).toBeCloseTo(1.5, 10);

    // Custom multiplier 2.0x and 4.0x
    const mult2 = createSimulationConfig({ behavior: { flightSpeedMultiplier: 2.0 } });
    expect(getWorldFlightSpeed(5, mult2)).toBeCloseTo(200 / 120, 10);

    const mult4 = createSimulationConfig({ behavior: { flightSpeedMultiplier: 4.0 } });
    expect(getWorldFlightSpeed(10, mult4)).toBeCloseTo(6.0, 10);

    // Interaction with custom dayDuration
    const customDay = createSimulationConfig({
      behavior: { flightSpeedMultiplier: 3.0 },
      time: {
        dayDuration: 60,
        dawnDuration: 5,
        daylightDuration: 35,
        sunsetDuration: 5,
        nightDuration: 15,
      },
    });
    expect(getWorldFlightSpeed(5, customDay)).toBeCloseTo(5.0, 10);
  });

  it('matches detection radius scaling in DESIGN.md §6.2', () => {
    expect(getWorldDetectionRadius(1)).toBeCloseTo(5, 10);
    expect(getWorldDetectionRadius(10)).toBeCloseTo(30, 10);
    expect(getWorldDetectionRadius(5.5)).toBeCloseTo(17.5, 10);
  });

  it('resolves cosmetic day phases from timeOfDay per DESIGN.md §2.3', () => {
    expect(getDayPhase(0)).toBe('dawn');
    expect(getDayPhase(9.99)).toBe('dawn');
    expect(getDayPhase(10)).toBe('daylight');
    expect(getDayPhase(79.99)).toBe('daylight');
    expect(getDayPhase(80)).toBe('sunset');
    expect(getDayPhase(89.99)).toBe('sunset');
    expect(getDayPhase(90)).toBe('night');
    expect(getDayPhase(119.99)).toBe('night');
    expect(getDayPhase(120)).toBe('dawn');
  });

  it('computes exact daily clock boundaries without floating-point drift', () => {
    // 2400 steps per day at 0.05s timestep
    const start = computeSimulationClock(0);
    expect(start).toEqual({
      stepCount: 0,
      stepOfDay: 0,
      elapsedTime: 0,
      day: 1,
      timeOfDay: 0,
      phase: 'dawn',
    });

    const beforeDay2 = computeSimulationClock(2399);
    expect(beforeDay2.day).toBe(1);
    expect(beforeDay2.stepOfDay).toBe(2399);
    expect(beforeDay2.phase).toBe('night');

    // Exact boundary after 100 simulated days (240,000 steps)
    const day101 = computeSimulationClock(2400 * 100);
    expect(day101.day).toBe(101);
    expect(day101.stepOfDay).toBe(0);
    expect(day101.timeOfDay).toBe(0);
    expect(day101.elapsedTime).toBe(12000);
    expect(day101.phase).toBe('dawn');

    expect(() => computeSimulationClock(-1)).toThrow();
    expect(() => computeSimulationClock(1.5)).toThrow();
  });
});
