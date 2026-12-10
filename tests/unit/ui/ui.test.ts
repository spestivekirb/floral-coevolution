import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { computeStatisticsSnapshot } from '../../../src/simulation/analytics/index.ts';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { computeSimulationClock } from '../../../src/shared/math.ts';
import type {
  Bee,
  DailyEventCounters,
  Flower,
  Hive,
  SimulationSnapshot,
} from '../../../src/shared/types.ts';
import {
  EntityInspector,
  SimulationControls,
  StatisticsPanel,
} from '../../../src/ui/index.ts';

function makeFlower(
  id: string,
  overrides: Partial<Flower> = {},
  genomeOverrides: Partial<Flower['genome']> = {},
): Flower {
  return {
    id,
    birthTime: 0,
    position: { x: 15, z: 25 },
    age: 150,
    remainingNectarVisits: 3,
    offspringCount: 2,
    ...overrides,
    genome: {
      color: { r: 220, g: 40, b: 80 },
      petalSize: 6,
      corollaDepth: 5,
      corollaWidth: 5,
      nectarProduction: 2,
      reproductiveInvestment: 0.4,
      ...genomeOverrides,
    },
  };
}

function makeBee(
  id: string,
  hiveId: string,
  overrides: Partial<Bee> = {},
  genomeOverrides: Partial<Bee['genome']> = {},
): Bee {
  return {
    id,
    hiveId,
    birthTime: 0,
    exemptFromDailySurvival: false,
    age: 180,
    position: { x: 30, z: 40 },
    heading: 1.2,
    state: 'travelling_to_flower',
    targetFlowerId: 'flower-1',
    exploreTarget: null,
    handlingRemaining: 0,
    carriedNectar: 3,
    dailyNectarCollected: 6,
    lifetimeNectarCollected: 14,
    depositedNectarCredit: 2,
    pollenMemory: null,
    lastVisitedFlowerId: null,
    offspringCount: 4,
    ...overrides,
    genome: {
      preferredColor: { r: 30, g: 144, b: 255 },
      colorSelectivity: 0.65,
      proboscisLength: 6,
      bodyWidth: 4,
      flightSpeed: 5,
      detectionRadius: 5,
      ...genomeOverrides,
    },
  };
}

function makeHive(id: string, overrides: Partial<Hive> = {}): Hive {
  return {
    id,
    position: { x: 50, z: 50 },
    radius: 1.5,
    founderGenome: {
      preferredColor: { r: 30, g: 144, b: 255 },
      colorSelectivity: 0.5,
      proboscisLength: 5,
      bodyWidth: 5,
      flightSpeed: 5,
      detectionRadius: 5,
    },
    dailyBirths: 4,
    dailyDeaths: 1,
    totalDepositedNectar: 35,
    ...overrides,
  };
}

function makeEvents(overrides: Partial<DailyEventCounters> = {}): DailyEventCounters {
  return {
    flowerBirths: 5,
    flowerDeaths: 2,
    beeBirths: 4,
    beeDeaths: 1,
    beeStarvationDeaths: 1,
    totalNectarCollected: 38,
    successfulNectarExtractions: 19,
    failedNectarExtractions: 6,
    successfulPollinations: 7,
    flowerReproductionSpaceFailures: 2,
    beeReproductionLimitFailures: 1,
    ...overrides,
  };
}

function makeSnapshot(params: {
  flowers?: Flower[];
  bees?: Bee[];
  hives?: Hive[];
  events?: DailyEventCounters;
  stepCount?: number;
}): SimulationSnapshot {
  const flowers = new Map<string, Flower>();
  for (const f of params.flowers ?? []) {
    flowers.set(f.id, f);
  }
  const bees = new Map<string, Bee>();
  for (const b of params.bees ?? []) {
    bees.set(b.id, b);
  }
  const hives = new Map<string, Hive>();
  for (const h of params.hives ?? []) {
    hives.set(h.id, h);
  }

  return {
    seed: 'floral-42',
    config: DEFAULT_SIMULATION_CONFIG,
    clock: computeSimulationClock(params.stepCount ?? 500, DEFAULT_SIMULATION_CONFIG),
    hives,
    flowers,
    bees,
    dailyEvents: params.events ?? makeEvents(),
  };
}

describe('SimulationControls (UI-01 through UI-10)', () => {
  it('renders play/pause state, all supported speeds, clock, populations, and seed controls', () => {
    const clock = computeSimulationClock(500, DEFAULT_SIMULATION_CONFIG); // 25s -> daylight
    const html = renderToStaticMarkup(
      createElement(SimulationControls, {
        isRunning: false,
        speed: 10,
        seed: 'floral-42',
        clock,
        flowerPopulation: 60,
        beePopulation: 45,
        onTogglePlay: vi.fn(),
        onSpeedChange: vi.fn(),
        onRestartSameSeed: vi.fn(),
        onRestartNewSeed: vi.fn(),
      }),
    );

    expect(html).toContain('Play');
    for (const s of DEFAULT_SIMULATION_CONFIG.time.supportedSpeeds) {
      expect(html).toContain(`${s}×`);
    }
    expect(html).toContain('Day 1');
    expect(html).toContain('00:25 / 02:00');
    expect(html).toContain('Daylight');
    expect(html).toContain('Flowers: <strong>60</strong>');
    expect(html).toContain('Bees: <strong>45</strong>');
    expect(html).toContain('floral-42');
    expect(html).toContain('Restart (Same Seed)');
    expect(html).toContain('Restart (New Seed)');
  });

  it('shows Pause when running and Night phase during night timeOfDay', () => {
    // 100s into day (dawn 10 + daylight 70 + sunset 10 = 90 -> night)
    const clock = computeSimulationClock(2000, DEFAULT_SIMULATION_CONFIG);
    const html = renderToStaticMarkup(
      createElement(SimulationControls, {
        isRunning: true,
        speed: 1,
        seed: 12345,
        clock,
        flowerPopulation: 12,
        beePopulation: 8,
        onTogglePlay: vi.fn(),
        onSpeedChange: vi.fn(),
        onRestartSameSeed: vi.fn(),
        onRestartNewSeed: vi.fn(),
      }),
    );

    expect(html).toContain('Pause');
    expect(html).toContain('Day 1');
    expect(html).toContain('Bio Day 1');
    expect(html).toContain('Night');
    expect(html).not.toContain('Post-Midnight');
    expect(html).toContain('12345');
  });

  it('distinguishes lighting Day from Biological Day and indicates Post-Midnight after midnight', () => {
    // 110s into lighting day 1 (midnight is at 105s -> step 2100): Day 1, Bio Day 2, Post-Midnight
    const clock = computeSimulationClock(2200, DEFAULT_SIMULATION_CONFIG);
    const html = renderToStaticMarkup(
      createElement(SimulationControls, {
        isRunning: true,
        speed: 5,
        seed: 77,
        clock,
        flowerPopulation: 40,
        beePopulation: 30,
        onTogglePlay: vi.fn(),
        onSpeedChange: vi.fn(),
        onRestartSameSeed: vi.fn(),
        onRestartNewSeed: vi.fn(),
      }),
    );

    expect(html).toContain('Day 1');
    expect(html).toContain('Bio Day 2');
    expect(html).toContain('01:50 / 02:00');
    expect(html).toContain('Night (Post-Midnight)');
  });
});

describe('EntityInspector (UI-11 through UI-20)', () => {
  const flower = makeFlower('flower-1');
  const bee = makeBee('bee-1', 'hive-1');
  const hive1 = makeHive('hive-1');
  const hive2 = makeHive('hive-2', { dailyBirths: 0, dailyDeaths: 0, totalDepositedNectar: 0 });
  const snapshot = makeSnapshot({
    flowers: [flower],
    bees: [bee],
    hives: [hive1, hive2],
  });

  it('displays all required Flower fields including derived pollen production and budget (UI-11, UI-15, UI-16, UI-17)', () => {
    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'flower', id: 'flower-1' },
        snapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('flower-1');
    expect(html).toContain('1.25 / 3 days');
    expect(html).toContain('RGB(220, 40, 80)');
    expect(html).toContain('background-color:rgb(220, 40, 80)');
    expect(html).toContain('Petal Size');
    expect(html).toContain('Corolla Depth');
    expect(html).toContain('Corolla Width');
    expect(html).toContain('Nectar Production');
    expect(html).toContain('3 / 4');
    expect(html).toContain('20 / 20');
    expect(html).toContain('Pollen Production (Derived)');
    expect(html).toContain('0.60');
    expect(html).toContain('Reproductive Investment');
    expect(html).toContain('0.40');
    expect(html).toContain('Offspring Count');
  });

  it('displays all required Bee fields including hive link, target link, and budget (UI-12, UI-15, UI-17)', () => {
    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'bee', id: 'bee-1' },
        snapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('bee-1');
    expect(html).toContain('hive-1');
    expect(html).toContain('1.50 / 5 days');
    expect(html).toContain('RGB(30, 144, 255)');
    expect(html).toContain('background-color:rgb(30, 144, 255)');
    expect(html).toContain('0.65');
    expect(html).toContain('Proboscis Length');
    expect(html).toContain('Body Width');
    expect(html).toContain('Flight Speed');
    expect(html).toContain('Detection Radius');
    expect(html).toContain('20 / 20');
    expect(html).toContain('Carried Nectar');
    expect(html).toContain('Daily Nectar Collected');
    expect(html).toContain('Travelling to flower');
    expect(html).toContain('flower-1');
    expect(html).toContain('Offspring Count');
  });

  it('displays Hive statistics, average traits, and living member list (UI-13, UI-14)', () => {
    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'hive', id: 'hive-1' },
        snapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('hive-1');
    expect(html).toContain('1 / 50');
    expect(html).toContain('4 / 20');
    expect(html).toContain('Total Deposited Nectar');
    expect(html).toContain('35');
    expect(html).toContain('Average Genetic Traits');
    expect(html).toContain('Living Member Bees (1)');
    expect(html).toContain('bee-1');
  });

  it('handles extinct hive gracefully without NaN', () => {
    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'hive', id: 'hive-2' },
        snapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('hive-2');
    expect(html).toContain('0 / 50');
    expect(html).toContain('Colony extinct');
    expect(html).not.toContain('NaN');
  });

  it('gracefully indicates when a selected organism is no longer living (UI-19)', () => {
    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'bee', id: 'bee-dead-99' },
        snapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('bee-dead-99');
    expect(html).toContain('no longer living');
    expect(html).toContain('Clear Selection');
  });

  it('displays nocturnal returning bee state with clickable hive target', () => {
    const nightReturningBee = makeBee('bee-night-1', 'hive-1', {
      state: 'returning_to_hive_for_night',
      targetFlowerId: null,
      exploreTarget: null,
    });
    const nightSnapshot = makeSnapshot({
      flowers: [flower],
      bees: [nightReturningBee],
      hives: [hive1],
      stepCount: 2000,
    });

    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'bee', id: 'bee-night-1' },
        snapshot: nightSnapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('Returning to hive (night)');
    expect(html).toContain('hive-1');
    expect(html).not.toContain('Alive and resting inside');
  });

  it('displays resting bee state with graceful inside-hive notice and hive link', () => {
    const restingBee = makeBee('bee-rest-1', 'hive-1', {
      state: 'resting_in_hive',
      targetFlowerId: null,
      exploreTarget: null,
      position: { x: 50, z: 50 },
    });
    const nightSnapshot = makeSnapshot({
      flowers: [flower],
      bees: [restingBee],
      hives: [hive1],
      stepCount: 2200,
    });

    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'bee', id: 'bee-rest-1' },
        snapshot: nightSnapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('Resting in hive');
    expect(html).toContain('Alive and resting inside');
    expect(html).toContain('until sunrise');
    expect(html).toContain('hive-1');
  });

  it('retains resting member bees in Hive inspector with clear nocturnal status labels', () => {
    const restingBee = makeBee('bee-rest-1', 'hive-1', {
      state: 'resting_in_hive',
      targetFlowerId: null,
      carriedNectar: 0,
    });
    const nightReturningBee = makeBee('bee-night-2', 'hive-1', {
      state: 'returning_to_hive_for_night',
      targetFlowerId: null,
      carriedNectar: 3,
    });
    const nightSnapshot = makeSnapshot({
      flowers: [flower],
      bees: [restingBee, nightReturningBee],
      hives: [hive1],
      stepCount: 2150,
    });

    const html = renderToStaticMarkup(
      createElement(EntityInspector, {
        selection: { kind: 'hive', id: 'hive-1' },
        snapshot: nightSnapshot,
        onSelectEntity: vi.fn(),
      }),
    );

    expect(html).toContain('Living Member Bees (2 · 1 resting)');
    expect(html).toContain('bee-rest-1');
    expect(html).toContain('Resting in hive');
    expect(html).toContain('bee-night-2');
    expect(html).toContain('Returning to hive (night)');
  });
});

describe('StatisticsPanel (UI-21 through UI-28)', () => {
  const redFlowers = Array.from({ length: 5 }, (_, i) =>
    makeFlower(`flower-r-${i}`, {}, { color: { r: 255, g: 0, b: 0 } }),
  );
  const blueFlowers = Array.from({ length: 3 }, (_, i) =>
    makeFlower(`flower-b-${i}`, {}, { color: { r: 0, g: 0, b: 255 } }),
  );
  const greenFlowers = Array.from({ length: 2 }, (_, i) =>
    makeFlower(`flower-g-${i}`, {}, { color: { r: 0, g: 255, b: 0 } }),
  );

  const day1Snap = computeStatisticsSnapshot(
    makeSnapshot({
      flowers: [...redFlowers, ...blueFlowers, ...greenFlowers],
      bees: [
        makeBee('bee-1', 'hive-1', {}, { preferredColor: { r: 255, g: 0, b: 0 } }),
        makeBee('bee-2', 'hive-1', {}, { preferredColor: { r: 0, g: 0, b: 255 } }),
      ],
      hives: [makeHive('hive-1'), makeHive('hive-2')],
      stepCount: 2400,
    }),
    1,
  );

  const extinctSnap = computeStatisticsSnapshot(
    makeSnapshot({
      flowers: [],
      bees: [],
      hives: [makeHive('hive-1', { dailyBirths: 0, dailyDeaths: 0, totalDepositedNectar: 0 })],
      events: makeEvents({
        flowerBirths: 0,
        flowerDeaths: 0,
        beeBirths: 0,
        beeDeaths: 0,
        beeStarvationDeaths: 0,
        totalNectarCollected: 0,
        successfulNectarExtractions: 0,
        failedNectarExtractions: 0,
        successfulPollinations: 0,
        flowerReproductionSpaceFailures: 0,
        beeReproductionLimitFailures: 0,
      }),
      stepCount: 4800,
    }),
    2,
  );

  it('handles empty history gracefully', () => {
    const html = renderToStaticMarkup(
      createElement(StatisticsPanel, { history: [] }),
    );
    expect(html).toContain('No historical statistics recorded yet');
    expect(html).not.toContain('NaN');
  });

  it('renders population, flower traits, bee traits with hive filter, multi-modal colours, and events', () => {
    const popHtml = renderToStaticMarkup(
      createElement(StatisticsPanel, {
        history: [day1Snap],
        initialTab: 'populations',
      }),
    );
    expect(popHtml).toContain('Population History');
    expect(popHtml).toContain('hive-1');
    expect(popHtml).toContain('hive-2');

    const flowerHtml = renderToStaticMarkup(
      createElement(StatisticsPanel, {
        history: [day1Snap],
        initialTab: 'flowers',
      }),
    );
    expect(flowerHtml).toContain('Reproductive Investment');
    expect(flowerHtml).toContain('Pollen Production (Derived)');
    expect(flowerHtml).toContain('0.40 ± 0.00');
    expect(flowerHtml).toContain('0.60 ± 0.00');

    const beeHiveHtml = renderToStaticMarkup(
      createElement(StatisticsPanel, {
        history: [day1Snap],
        initialTab: 'bees',
        initialHiveFilter: 'hive-1',
      }),
    );
    expect(beeHiveHtml).toContain('Bee Trait (hive-1)');
    expect(beeHiveHtml).toContain('Proboscis Length');

    const colorsHtml = renderToStaticMarkup(
      createElement(StatisticsPanel, {
        history: [day1Snap],
        initialTab: 'colors',
      }),
    );
    expect(colorsHtml).toContain('RGB(255, 0, 0)');
    expect(colorsHtml).toContain('5 (50.0%)');
    expect(colorsHtml).toContain('RGB(0, 0, 255)');
    expect(colorsHtml).toContain('3 (30.0%)');
    expect(colorsHtml).toContain('RGB(0, 255, 0)');
    expect(colorsHtml).toContain('2 (20.0%)');
    expect(colorsHtml).toContain('hive-1 Preferred Colour Distribution');

    const eventsHtml = renderToStaticMarkup(
      createElement(StatisticsPanel, {
        history: [day1Snap],
        initialTab: 'events',
      }),
    );
    expect(eventsHtml).toContain('Bee Starvation Deaths');
    expect(eventsHtml).toContain('Flower Reproduction Space Failures');
    expect(eventsHtml).toContain('Bee Reproduction Limit Failures');
    expect(eventsHtml).toContain('Successful Pollinations');
  });

  it('handles extinct populations across all tabs without NaN or Infinity (UI-26)', () => {
    const tabs = ['populations', 'flowers', 'bees', 'colors', 'events'] as const;
    for (const tab of tabs) {
      const html = renderToStaticMarkup(
        createElement(StatisticsPanel, {
          history: [day1Snap, extinctSnap],
          initialTab: tab,
        }),
      );
      expect(html).not.toContain('NaN');
      expect(html).not.toContain('Infinity');
    }
  });
});
