import { describe, expect, it } from 'vitest';
import { createSimulationConfig } from '../../src/shared/config.ts';
import {
  clamp,
  computeSimulationClock,
  distance2D,
  distanceSquared2D,
  getDarknessStartTime,
  getDayPhase,
  getFlowerRadius,
  getFlowerWidth,
  getMidnightStepOfDay,
  getMidnightTime,
  getPollenProduction,
  getTimeSinceMidnight,
  getTimeUntilDarkness,
  getWorldDetectionRadius,
  getWorldFlightSpeed,
  isDarkTime,
  isPostMidnightTime,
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

  it('resolves cosmetic day phases from timeOfDay per DESIGN.md §2.3 (15/60/15/30)', () => {
    expect(getDayPhase(0)).toBe('dawn');
    expect(getDayPhase(14.95)).toBe('dawn');
    expect(getDayPhase(15)).toBe('daylight');
    expect(getDayPhase(74.95)).toBe('daylight');
    expect(getDayPhase(75)).toBe('sunset');
    expect(getDayPhase(89.95)).toBe('sunset');
    expect(getDayPhase(90)).toBe('night');
    expect(getDayPhase(119.95)).toBe('night');
    expect(getDayPhase(120)).toBe('dawn');
  });

  it('computes darkness, midnight, post-midnight, and midnight-offset display helpers for default and custom schedules', () => {
    // Default schedule: dawn 15, daylight 60, sunset 15, night 30 -> darkness 90, midnight 105 (step 2100)
    expect(getDarknessStartTime()).toBe(90);
    expect(getMidnightTime()).toBe(105);
    expect(getMidnightStepOfDay()).toBe(2100);

    // Midnight-based display time derived from integer step offset
    expect(getTimeSinceMidnight(0)).toBeCloseTo(15, 10);
    expect(getTimeSinceMidnight(300)).toBeCloseTo(30, 10);
    expect(getTimeSinceMidnight(1500)).toBeCloseTo(90, 10);
    expect(getTimeSinceMidnight(1800)).toBeCloseTo(105, 10);
    expect(getTimeSinceMidnight(2099)).toBeCloseTo(119.95, 10);
    expect(getTimeSinceMidnight(2100)).toBe(0);
    expect(getTimeSinceMidnight(2399)).toBeCloseTo(14.95, 10);
    expect(getTimeSinceMidnight(2400)).toBeCloseTo(15, 10);
    expect(() => getTimeSinceMidnight(1.5)).toThrow();

    expect(getTimeUntilDarkness(0)).toBe(90);
    expect(getTimeUntilDarkness(80)).toBe(10);
    expect(getTimeUntilDarkness(89.95)).toBeCloseTo(0.05, 10);
    expect(getTimeUntilDarkness(90)).toBe(0);
    expect(getTimeUntilDarkness(105)).toBe(0);
    expect(getTimeUntilDarkness(119.95)).toBe(0);
    expect(getTimeUntilDarkness(120)).toBe(90);

    expect(isDarkTime(0)).toBe(false);
    expect(isDarkTime(89.95)).toBe(false);
    expect(isDarkTime(90)).toBe(true);
    expect(isDarkTime(105)).toBe(true);
    expect(isDarkTime(119.95)).toBe(true);
    expect(isDarkTime(120)).toBe(false);

    expect(isPostMidnightTime(0)).toBe(false);
    expect(isPostMidnightTime(90)).toBe(false);
    expect(isPostMidnightTime(104.95)).toBe(false);
    expect(isPostMidnightTime(105)).toBe(true);
    expect(isPostMidnightTime(119.95)).toBe(true);
    expect(isPostMidnightTime(120)).toBe(false);

    // Custom 60s day: dawn 5, daylight 35, sunset 5, night 15 -> darkness 45, midnight 52.5 (step 1050)
    const custom = createSimulationConfig({
      time: {
        dayDuration: 60,
        dawnDuration: 5,
        daylightDuration: 35,
        sunsetDuration: 5,
        nightDuration: 15,
      },
    });
    expect(getDarknessStartTime(custom)).toBe(45);
    expect(getMidnightTime(custom)).toBe(52.5);
    expect(getMidnightStepOfDay(custom)).toBe(1050);
    expect(getTimeSinceMidnight(0, custom)).toBeCloseTo(7.5, 10);
    expect(getTimeSinceMidnight(1049, custom)).toBeCloseTo(59.95, 10);
    expect(getTimeSinceMidnight(1050, custom)).toBe(0);
    expect(getTimeSinceMidnight(1200, custom)).toBeCloseTo(7.5, 10);
    expect(getTimeUntilDarkness(40, custom)).toBe(5);
    expect(isDarkTime(45, custom)).toBe(true);
    expect(isPostMidnightTime(52.5, custom)).toBe(true);

    // Zero-night schedule
    const noNight = createSimulationConfig({
      time: {
        dayDuration: 120,
        dawnDuration: 10,
        daylightDuration: 100,
        sunsetDuration: 10,
        nightDuration: 0,
      },
    });
    expect(getMidnightStepOfDay(noNight)).toBe(0);
    expect(getTimeSinceMidnight(300, noNight)).toBeCloseTo(15, 10);
    expect(isDarkTime(119.95, noNight)).toBe(false);
    expect(isPostMidnightTime(119.95, noNight)).toBe(false);
  });

  it('computes exact lighting day and midnight-based biologicalDay boundaries without drift', () => {
    // 2400 steps per day at 0.05s timestep; midnight at step 2100 (105s)
    const start = computeSimulationClock(0);
    expect(start).toEqual({
      stepCount: 0,
      stepOfDay: 0,
      elapsedTime: 0,
      day: 1,
      biologicalDay: 1,
      timeOfDay: 0,
      timeSinceMidnight: 15,
      phase: 'dawn',
      isDark: false,
      isPostMidnightNight: false,
    });

    // Night begins at step 1800 (90s), still biologicalDay 1 and pre-midnight (01:45)
    const darknessStart = computeSimulationClock(1800);
    expect(darknessStart.day).toBe(1);
    expect(darknessStart.biologicalDay).toBe(1);
    expect(darknessStart.timeSinceMidnight).toBeCloseTo(105, 10);
    expect(darknessStart.phase).toBe('night');
    expect(darknessStart.isDark).toBe(true);
    expect(darknessStart.isPostMidnightNight).toBe(false);

    // Step 2099 (104.95s): immediately before first midnight (01:59)
    const beforeMidnight1 = computeSimulationClock(2099);
    expect(beforeMidnight1.day).toBe(1);
    expect(beforeMidnight1.biologicalDay).toBe(1);
    expect(beforeMidnight1.timeSinceMidnight).toBeCloseTo(119.95, 10);
    expect(beforeMidnight1.isDark).toBe(true);
    expect(beforeMidnight1.isPostMidnightNight).toBe(false);

    // Step 2100 (105s): first midnight -> biologicalDay increments to 2, timeSinceMidnight resets to 0
    const atMidnight1 = computeSimulationClock(2100);
    expect(atMidnight1.day).toBe(1);
    expect(atMidnight1.biologicalDay).toBe(2);
    expect(atMidnight1.stepOfDay).toBe(2100);
    expect(atMidnight1.timeOfDay).toBe(105);
    expect(atMidnight1.timeSinceMidnight).toBe(0);
    expect(atMidnight1.phase).toBe('night');
    expect(atMidnight1.isDark).toBe(true);
    expect(atMidnight1.isPostMidnightNight).toBe(true);

    // Step 2399 (119.95s): end of lighting day 1, post-midnight night, biologicalDay 2 (00:14)
    const beforeDay2 = computeSimulationClock(2399);
    expect(beforeDay2.day).toBe(1);
    expect(beforeDay2.biologicalDay).toBe(2);
    expect(beforeDay2.stepOfDay).toBe(2399);
    expect(beforeDay2.timeSinceMidnight).toBeCloseTo(14.95, 10);
    expect(beforeDay2.phase).toBe('night');
    expect(beforeDay2.isDark).toBe(true);
    expect(beforeDay2.isPostMidnightNight).toBe(true);

    // Step 2400 (120s): Day 2 sunrise -> lighting day increments to 2, biologicalDay remains 2, 00:15 Dawn
    const atDay2Sunrise = computeSimulationClock(2400);
    expect(atDay2Sunrise.day).toBe(2);
    expect(atDay2Sunrise.biologicalDay).toBe(2);
    expect(atDay2Sunrise.stepOfDay).toBe(0);
    expect(atDay2Sunrise.timeSinceMidnight).toBeCloseTo(15, 10);
    expect(atDay2Sunrise.phase).toBe('dawn');
    expect(atDay2Sunrise.isDark).toBe(false);
    expect(atDay2Sunrise.isPostMidnightNight).toBe(false);

    // Step 4500 (225s): second midnight -> biologicalDay increments to 3
    const atMidnight2 = computeSimulationClock(4500);
    expect(atMidnight2.day).toBe(2);
    expect(atMidnight2.biologicalDay).toBe(3);
    expect(atMidnight2.timeSinceMidnight).toBe(0);
    expect(atMidnight2.isDark).toBe(true);
    expect(atMidnight2.isPostMidnightNight).toBe(true);

    // Exact boundary after 100 simulated days (240,000 steps)
    const day101 = computeSimulationClock(2400 * 100);
    expect(day101.day).toBe(101);
    expect(day101.biologicalDay).toBe(101);
    expect(day101.stepOfDay).toBe(0);
    expect(day101.timeOfDay).toBe(0);
    expect(day101.timeSinceMidnight).toBeCloseTo(15, 10);
    expect(day101.elapsedTime).toBe(12000);
    expect(day101.phase).toBe('dawn');
    expect(day101.isDark).toBe(false);
    expect(day101.isPostMidnightNight).toBe(false);

    expect(() => computeSimulationClock(-1)).toThrow();
    expect(() => computeSimulationClock(1.5)).toThrow();
  });
});
