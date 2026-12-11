import { describe, expect, it } from 'vitest';
import { DEFAULT_SIMULATION_CONFIG } from '../../../src/shared/config.ts';
import { computeSimulationClock } from '../../../src/shared/math.ts';
import type { WorldState } from '../../../src/shared/types.ts';
import {
  allocateEntityId,
  cloneBeeGenome,
  cloneFlowerGenome,
  createBee,
  createEmptyDailyEventCounters,
  createEntityIdGenerator,
  createFlower,
  createHive,
} from '../../../src/simulation/entities/index.ts';
import { makeValidBeeGenome, makeValidFlowerGenome } from './fixtures.ts';

describe('entity ID generation and factories', () => {
  it('generates monotonic unique IDs across entity kinds and resets cleanly', () => {
    const gen = createEntityIdGenerator();
    expect(gen.peekNextNumericId()).toBe(1);

    const id1 = gen.next('hive');
    const id2 = gen.next('flower');
    const id3 = gen.next('bee');
    expect(new Set([id1, id2, id3]).size).toBe(3);
    expect(id1).toBe('hive-1');
    expect(id2).toBe('flower-2');
    expect(id3).toBe('bee-3');
    expect(gen.peekNextNumericId()).toBe(4);

    gen.reset();
    expect(gen.peekNextNumericId()).toBe(1);
    expect(gen.next('hive')).toBe('hive-1');

    expect(() => createEntityIdGenerator(0)).toThrow();
    expect(() => createEntityIdGenerator(-5)).toThrow();
    expect(() => createEntityIdGenerator(1.5)).toThrow();
  });

  it('allocates entity IDs directly from WorldState.nextEntityNumericId', () => {
    const world: WorldState = {
      seed: 1,
      config: DEFAULT_SIMULATION_CONFIG,
      clock: computeSimulationClock(0),
      hives: new Map(),
      flowers: new Map(),
      bees: new Map(),
      nextEntityNumericId: 1,
      dailyEvents: createEmptyDailyEventCounters(),
    };

    expect(allocateEntityId(world, 'hive')).toBe('hive-1');
    expect(allocateEntityId(world, 'bee')).toBe('bee-2');
    expect(allocateEntityId(world, 'flower')).toBe('flower-3');
    expect(world.nextEntityNumericId).toBe(4);
  });

  it('deep-clones flower and bee genomes without sharing nested color objects', () => {
    const originalFlower = makeValidFlowerGenome();
    const clonedFlower = cloneFlowerGenome(originalFlower);
    expect(clonedFlower).toEqual(originalFlower);
    expect(clonedFlower).not.toBe(originalFlower);
    expect(clonedFlower.color).not.toBe(originalFlower.color);

    const originalBee = makeValidBeeGenome();
    const clonedBee = cloneBeeGenome(originalBee);
    expect(clonedBee).toEqual(originalBee);
    expect(clonedBee).not.toBe(originalBee);
    expect(clonedBee.preferredColor).not.toBe(originalBee.preferredColor);
  });

  it('creates hives, flowers, and bees with specification-compliant defaults', () => {
    const founderGenome = makeValidBeeGenome();
    const hive = createHive({
      id: 'hive-1',
      position: { x: 25, z: 75 },
      founderGenome,
    });
    expect(hive.id).toBe('hive-1');
    expect(hive.position).toEqual({ x: 25, z: 75 });
    expect(hive.radius).toBe(DEFAULT_SIMULATION_CONFIG.environment.hiveRadius);
    expect(hive.founderGenome).toEqual(founderGenome);
    expect(hive.founderGenome).not.toBe(founderGenome);
    expect(hive.dailyBirths).toBe(0);
    expect(hive.dailyDeaths).toBe(0);
    expect(hive.totalDepositedNectar).toBe(0);

    const flowerGenome = makeValidFlowerGenome();
    const flower = createFlower({
      id: 'flower-2',
      genome: flowerGenome,
      position: { x: 50, z: 50 },
      birthTime: 12.5,
    });
    expect(flower.age).toBe(0);
    expect(flower.birthTime).toBe(12.5);
    expect(flower.remainingNectarVisits).toBe(
      DEFAULT_SIMULATION_CONFIG.nectar.dailyNectarVisitsPerFlower,
    );
    expect(flower.offspringCount).toBe(0);
    expect(flower.genome).not.toBe(flowerGenome);

    const initialBee = createBee({
      id: 'bee-3',
      hiveId: 'hive-1',
      genome: founderGenome,
      position: hive.position,
      birthTime: 0,
      exemptFromDailySurvival: false,
    });
    expect(initialBee.age).toBe(0);
    expect(initialBee.birthTime).toBe(0);
    expect(initialBee.exemptFromDailySurvival).toBe(false);
    expect(initialBee.state).toBe('searching');
    expect(initialBee.carriedNectar).toBe(0);
    expect(initialBee.dailyNectarCollected).toBe(0);
    expect(initialBee.lifetimeNectarCollected).toBe(0);
    expect(initialBee.depositedNectarCredit).toBe(0);
    expect(initialBee.pollenMemory).toBeNull();
    expect(initialBee.lastVisitedFlowerId).toBeNull();
    expect(initialBee.visitedFlowerIdsToday).toBeInstanceOf(Set);
    expect(initialBee.visitedFlowerIdsToday.size).toBe(0);
    expect(initialBee.targetFlowerId).toBeNull();
    expect(initialBee.exploreTarget).toBeNull();
    expect(initialBee.handlingRemaining).toBe(0);
    expect(initialBee.offspringCount).toBe(0);

    const newbornBee = createBee({
      id: 'bee-4',
      hiveId: 'hive-1',
      genome: founderGenome,
      position: hive.position,
      birthTime: 45,
    });
    expect(newbornBee.exemptFromDailySurvival).toBe(true);
    expect(newbornBee.state).toBe('searching');
    expect(newbornBee.visitedFlowerIdsToday.size).toBe(0);

    const seededHistory = ['flower-10', 'flower-2'];
    const beeWithHistory = createBee({
      id: 'bee-6',
      hiveId: 'hive-1',
      genome: founderGenome,
      position: hive.position,
      visitedFlowerIdsToday: seededHistory,
    });
    expect(Array.from(beeWithHistory.visitedFlowerIdsToday)).toEqual([
      'flower-10',
      'flower-2',
    ]);
    seededHistory.push('flower-99');
    expect(beeWithHistory.visitedFlowerIdsToday.has('flower-99')).toBe(false);

    const nocturnalNewborn = createBee({
      id: 'bee-5',
      hiveId: 'hive-1',
      genome: founderGenome,
      position: hive.position,
      birthTime: 95,
      state: 'resting_in_hive',
    });
    expect(nocturnalNewborn.exemptFromDailySurvival).toBe(true);
    expect(nocturnalNewborn.state).toBe('resting_in_hive');
  });

  it('creates zero-initialized daily event counters', () => {
    const counters = createEmptyDailyEventCounters();
    for (const value of Object.values(counters)) {
      expect(value).toBe(0);
    }
  });
});
