import { DEFAULT_SIMULATION_CONFIG } from './config.ts';
import type { DayPhase, SimulationClock, SimulationConfig, Vec2 } from './types.ts';

/** Clamps a number into the closed interval [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  if (min > max) {
    throw new Error(`Invalid clamp bounds: min (${min}) > max (${max}).`);
  }
  if (value < min) {
    return min;
  }
  if (value > max) {
    return max;
  }
  return value;
}

/** Linearly interpolates between a and b by t. */
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** Squared Euclidean distance between two points on the horizontal XZ plane. */
export function distanceSquared2D(a: Vec2, b: Vec2): number {
  const dx = a.x - b.x;
  const dz = a.z - b.z;
  return dx * dx + dz * dz;
}

/** Euclidean distance between two points on the horizontal XZ plane. */
export function distance2D(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Checks whether a circle of the given radius centred at `position` fits
 * completely within the field bounds [0, fieldWidth] x [0, fieldLength].
 */
export function isWithinField(
  position: Vec2,
  radius: number,
  fieldWidth: number,
  fieldLength: number,
): boolean {
  return (
    position.x - radius >= 0 &&
    position.x + radius <= fieldWidth &&
    position.z - radius >= 0 &&
    position.z + radius <= fieldLength
  );
}

/**
 * Derives flower pollen production from reproductive investment.
 * Constraint: pollenProduction + reproductiveInvestment = 1.
 */
export function getPollenProduction(
  reproductiveInvestment: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const budget = config.genetics.flower.reproductiveBudget;
  return clamp(budget - reproductiveInvestment, 0, budget);
}

/**
 * Calculates full horizontal diameter (world units) of a flower from petalSize.
 * Formula: flowerWidth = petalSizeToWidthFactor * petalSize (0.4 * petalSize).
 */
export function getFlowerWidth(
  petalSize: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  return config.environment.petalSizeToWidthFactor * petalSize;
}

/**
 * Calculates horizontal bounding radius (world units) of a flower from petalSize.
 * Formula: flowerRadius = flowerWidth / 2 (0.2 * petalSize).
 */
export function getFlowerRadius(
  petalSize: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  return getFlowerWidth(petalSize, config) / 2;
}

/**
 * Calculates a bee's movement speed in world units per simulated second.
 * Formula:
 *   ((dailyTravelDistanceBase + dailyTravelDistancePerSpeedLevel * flightSpeed) * flightSpeedMultiplier) / dayDuration
 */
export function getWorldFlightSpeed(
  flightSpeed: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const dailyDistance =
    (config.behavior.dailyTravelDistanceBase +
      config.behavior.dailyTravelDistancePerSpeedLevel * flightSpeed) *
    config.behavior.flightSpeedMultiplier;
  return dailyDistance / config.time.dayDuration;
}

/**
 * Scales a bee's detectionRadius gene linearly to world units.
 * Default formula: 5 + 25 * (detectionRadius - 1) / 9.
 */
export function getWorldDetectionRadius(
  detectionRadius: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const { detectionRadiusMin, detectionRadiusMax } = config.genetics.bee;
  const { minWorldDetectionRadius, maxWorldDetectionRadius } = config.behavior;
  const span = detectionRadiusMax - detectionRadiusMin;
  if (span === 0) {
    return minWorldDetectionRadius;
  }
  const t = (detectionRadius - detectionRadiusMin) / span;
  return lerp(minWorldDetectionRadius, maxWorldDetectionRadius, t);
}

/**
 * Determines the cosmetic lighting phase for a given timeOfDay in [0, dayDuration).
 */
export function getDayPhase(
  timeOfDay: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): DayPhase {
  const { dayDuration, dawnDuration, daylightDuration, sunsetDuration } =
    config.time;
  const normalized = ((timeOfDay % dayDuration) + dayDuration) % dayDuration;

  if (normalized < dawnDuration) {
    return 'dawn';
  }
  if (normalized < dawnDuration + daylightDuration) {
    return 'daylight';
  }
  if (normalized < dawnDuration + daylightDuration + sunsetDuration) {
    return 'sunset';
  }
  return 'night';
}

/**
 * Computes an exact SimulationClock from an integer stepCount so daily
 * boundaries never accumulate floating-point drift across fixed timesteps.
 */
export function computeSimulationClock(
  stepCount: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): SimulationClock {
  if (!Number.isSafeInteger(stepCount) || stepCount < 0) {
    throw new Error(`Invalid stepCount: ${stepCount}. Must be a non-negative integer.`);
  }
  const stepsPerDay = Math.round(config.time.dayDuration / config.time.fixedTimestep);
  const completedDays = Math.floor(stepCount / stepsPerDay);
  const stepOfDay = stepCount % stepsPerDay;
  const elapsedTime = stepCount * config.time.fixedTimestep;
  const timeOfDay = stepOfDay * config.time.fixedTimestep;

  return {
    stepCount,
    stepOfDay,
    elapsedTime,
    day: completedDays + 1,
    timeOfDay,
    phase: getDayPhase(timeOfDay, config),
  };
}
