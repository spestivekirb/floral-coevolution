import { DEFAULT_SIMULATION_CONFIG } from '../../shared/config.ts';
import {
  distance2D,
  getTimeUntilDarkness,
  getWorldFlightSpeed,
} from '../../shared/math.ts';
import type {
  Bee,
  Flower,
  Hive,
  SimulationClock,
  SimulationConfig,
  Vec2,
} from '../../shared/types.ts';

const TIME_EPSILON = 1e-9;

/**
 * Returns true when a bee has collected enough nectar during the current
 * biological day to satisfy the midnight survival requirement.
 */
export function hasMetDailySurvivalQuota(
  bee: Pick<Bee, 'dailyNectarCollected'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  return (
    bee.dailyNectarCollected + TIME_EPSILON >=
    config.lifespan.beeMinDailyNectar
  );
}

/**
 * Returns true when a bee has collected enough nectar during the current
 * biological day to complete its daily collection target and immediately
 * return to its hive to rest until sunrise (DESIGN.md §6.9, §7.4).
 */
export function hasMetDailyCollectionRestTarget(
  bee: Pick<Bee, 'dailyNectarCollected'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  return (
    bee.dailyNectarCollected + TIME_EPSILON >=
    config.nectar.beeDailyCollectionRestTarget
  );
}

/**
 * Estimates uninterrupted direct flight time in simulated seconds between two
 * horizontal positions using the bee's genetic flight speed and configured
 * flight speed multiplier.
 */
export function estimateReturnTime(
  position: Vec2,
  hivePosition: Vec2,
  flightSpeed: number,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): number {
  const worldFlightSpeed = getWorldFlightSpeed(flightSpeed, config);
  if (worldFlightSpeed <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return distance2D(position, hivePosition) / worldFlightSpeed;
}

/**
 * Determines whether a quota-satisfied bee during pre-darkness must depart
 * immediately for its hive to arrive by darkness onset, including a 1-step
 * precision buffer (`fixedTimestep`).
 *
 * Below-quota bees never trigger predictive night return so they can continue
 * foraging toward daily survival.
 */
export function shouldBeginPredictiveNightReturn(
  bee: Pick<Bee, 'position' | 'dailyNectarCollected' | 'genome'>,
  hive: Pick<Hive, 'position'>,
  clock: Pick<SimulationClock, 'timeOfDay' | 'isDark'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (config.time.nightDuration <= 0 || clock.isDark) {
    return false;
  }

  if (!hasMetDailySurvivalQuota(bee, config)) {
    return false;
  }

  const timeUntilDarkness = getTimeUntilDarkness(clock.timeOfDay, config);
  const returnTime = estimateReturnTime(
    bee.position,
    hive.position,
    bee.genome.flightSpeed,
    config,
  );
  return (
    returnTime + config.time.fixedTimestep + TIME_EPSILON >= timeUntilDarkness
  );
}

/**
 * Determines whether a bee can travel to `flower`, complete flower handling,
 * and fly from `flower` to `hive` before darkness begins (including a 1-step
 * precision buffer).
 */
export function canCompleteVisitBeforeDarkness(
  bee: Pick<Bee, 'position' | 'genome'>,
  flower: Pick<Flower, 'position'>,
  hive: Pick<Hive, 'position'>,
  clock: Pick<SimulationClock, 'timeOfDay' | 'isDark'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (config.time.nightDuration <= 0) {
    return true;
  }
  if (clock.isDark) {
    return false;
  }

  const timeUntilDarkness = getTimeUntilDarkness(clock.timeOfDay, config);
  const travelToFlower = estimateReturnTime(
    bee.position,
    flower.position,
    bee.genome.flightSpeed,
    config,
  );
  const travelFlowerToHive = estimateReturnTime(
    flower.position,
    hive.position,
    bee.genome.flightSpeed,
    config,
  );
  const totalNeeded =
    travelToFlower +
    config.behavior.flowerHandlingDuration +
    travelFlowerToHive +
    config.time.fixedTimestep;

  return totalNeeded <= timeUntilDarkness + TIME_EPSILON;
}

/**
 * Determines whether a bee currently handling `flower` can finish its
 * remaining handling duration and fly back to `hive` before darkness begins.
 */
export function canCompleteCurrentHandlingBeforeDarkness(
  bee: Pick<Bee, 'handlingRemaining' | 'genome'>,
  flower: Pick<Flower, 'position'>,
  hive: Pick<Hive, 'position'>,
  clock: Pick<SimulationClock, 'timeOfDay' | 'isDark'>,
  config: SimulationConfig = DEFAULT_SIMULATION_CONFIG,
): boolean {
  if (config.time.nightDuration <= 0) {
    return true;
  }
  if (clock.isDark) {
    return false;
  }

  const timeUntilDarkness = getTimeUntilDarkness(clock.timeOfDay, config);
  const travelCurrentToHive = estimateReturnTime(
    flower.position,
    hive.position,
    bee.genome.flightSpeed,
    config,
  );
  const totalNeeded =
    bee.handlingRemaining + travelCurrentToHive + config.time.fixedTimestep;

  return totalNeeded <= timeUntilDarkness + TIME_EPSILON;
}
