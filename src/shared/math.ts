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
 * Returns the timeOfDay (in simulated seconds) when darkness/night begins.
 * Formula: dawnDuration + daylightDuration + sunsetDuration (default 90s).
 */
export function getDarknessStartTime(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const { dawnDuration, daylightDuration, sunsetDuration } = config.time;
  return dawnDuration + daylightDuration + sunsetDuration;
}

/**
 * Returns the timeOfDay (in simulated seconds) of midnight (midpoint of night).
 * Formula: darknessStartTime + nightDuration / 2 (default 105s).
 */
export function getMidnightTime(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  return getDarknessStartTime(config) + config.time.nightDuration / 2;
}

/**
 * Returns the exact integer step index in [0, stepsPerDay - 1] corresponding
 * to midnight (default 2100). Wraps to 0 when `nightDuration === 0`.
 */
export function getMidnightStepOfDay(
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const stepsPerDay = Math.round(
    config.time.dayDuration / config.time.fixedTimestep,
  );
  if (config.time.nightDuration <= 0) {
    return 0;
  }
  const rawStep = Math.round(
    getMidnightTime(config) / config.time.fixedTimestep,
  );
  return ((rawStep % stepsPerDay) + stepsPerDay) % stepsPerDay;
}

/**
 * Returns elapsed simulated seconds since the previous biological midnight,
 * in `[0, dayDuration)`, derived from the exact integer step offset between
 * `stepOfDay` and `midnightStepOfDay`.
 */
export function getTimeSinceMidnight(
  stepOfDay: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  if (!Number.isSafeInteger(stepOfDay)) {
    throw new Error(`Invalid stepOfDay: ${stepOfDay}. Must be an integer.`);
  }
  const stepsPerDay = Math.round(
    config.time.dayDuration / config.time.fixedTimestep,
  );
  const normalizedStepOfDay =
    ((stepOfDay % stepsPerDay) + stepsPerDay) % stepsPerDay;
  const midnightStepOfDay = getMidnightStepOfDay(config);
  const stepSinceMidnight =
    (normalizedStepOfDay - midnightStepOfDay + stepsPerDay) % stepsPerDay;
  return stepSinceMidnight * config.time.fixedTimestep;
}

/**
 * Returns remaining simulated seconds until darkness begins for a given
 * `timeOfDay`, or `0` once darkness has begun.
 */
export function getTimeUntilDarkness(
  timeOfDay: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const { dayDuration } = config.time;
  const normalized = ((timeOfDay % dayDuration) + dayDuration) % dayDuration;
  return Math.max(0, getDarknessStartTime(config) - normalized);
}

/**
 * Returns true if `timeOfDay` falls within the night/darkness window.
 */
export function isDarkTime(
  timeOfDay: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (config.time.nightDuration <= 0) {
    return false;
  }
  const { dayDuration } = config.time;
  const normalized = ((timeOfDay % dayDuration) + dayDuration) % dayDuration;
  return normalized >= getDarknessStartTime(config);
}

/**
 * Returns true if `timeOfDay` falls within the post-midnight dark window
 * (`[midnightTime, dayDuration)`) before sunrise.
 */
export function isPostMidnightTime(
  timeOfDay: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (config.time.nightDuration <= 0) {
    return false;
  }
  const { dayDuration } = config.time;
  const normalized = ((timeOfDay % dayDuration) + dayDuration) % dayDuration;
  return normalized >= getMidnightTime(config);
}

/**
 * Determines the lighting phase for a given timeOfDay in [0, dayDuration).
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
 * Computes an exact SimulationClock from an integer stepCount so lighting
 * sunrise boundaries and biological midnight boundaries never accumulate
 * floating-point drift across fixed timesteps.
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
  const phase = getDayPhase(timeOfDay, config);

  const midnightStepOfDay = getMidnightStepOfDay(config);
  const timeSinceMidnight = getTimeSinceMidnight(stepOfDay, config);
  const completedBiologicalDays =
    midnightStepOfDay > 0
      ? stepCount >= midnightStepOfDay
        ? Math.floor((stepCount - midnightStepOfDay) / stepsPerDay) + 1
        : 0
      : completedDays;
  const isDark = phase === 'night';
  const isPostMidnightNight =
    config.time.nightDuration > 0 &&
    midnightStepOfDay > 0 &&
    stepOfDay >= midnightStepOfDay;

  return {
    stepCount,
    stepOfDay,
    elapsedTime,
    day: completedDays + 1,
    biologicalDay: completedBiologicalDays + 1,
    timeOfDay,
    timeSinceMidnight,
    phase,
    isDark,
    isPostMidnightNight,
  };
}
