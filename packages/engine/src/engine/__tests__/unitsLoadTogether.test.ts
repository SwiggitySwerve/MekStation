/**
 * A battle asks for all its unit files at once. What it gets must not depend
 * on which file arrives first.
 */
import type { IGameUnit } from '@/types/gameplay/GameSessionInterfaces';

import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSession';

import { deriveCombatSeededGameUnits } from '../combatSeedDerivation';
import { deriveAdaptedUnitsFromSession } from '../InteractiveSession.recovery';
import { readCatalogUnit } from './catalogBattle';
import { holdCatalogReads } from './heldCatalogReads.test-helpers';

const REFS = ['atlas-as7-d', 'locust-lct-1v', 'atlas-as7-d', 'marauder-mad-3r'];
const FILES = ['Atlas AS7-D', 'Locust LCT-1V', 'Marauder MAD-3R'];

const gameUnits = (refs: readonly string[]): IGameUnit[] =>
  refs.map((unitRef, index) => ({
    id: `unit-${index}`,
    name: `Unit ${index}`,
    side: index % 2 ? GameSide.Opponent : GameSide.Player,
    unitRef,
    pilotRef: 'pilot',
    gunnery: 4,
    piloting: 5,
  }));

const session = (refs: readonly string[]) =>
  createGameSession(
    {
      mapRadius: 8,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    gameUnits(refs),
  );

const loaders = {
  'a reopened battle': (refs: readonly string[]) =>
    deriveAdaptedUnitsFromSession(session(refs)),
  'a new battle': (refs: readonly string[]) =>
    deriveCombatSeededGameUnits(gameUnits(refs)),
};

const unhandled = jest.fn();
beforeAll(() => process.on('unhandledRejection', unhandled));
afterAll(() => process.off('unhandledRejection', unhandled));
beforeEach(() => {
  resetCanonicalUnitService();
  unhandled.mockClear();
});
afterEach(() => jest.restoreAllMocks());

describe.each(Object.entries(loaders))('%s', (_, load) => {
  it('asks for every unit file at once, each file once', async () => {
    const reads = holdCatalogReads('last');
    await load(REFS);
    expect(reads.asked).toEqual(FILES);
    expect(reads.mostWaiting).toBe(3);
  });

  it('gets the same units in the same order whichever file arrives first', async () => {
    holdCatalogReads('first');
    const inOrder = await load(REFS);
    resetCanonicalUnitService();
    holdCatalogReads('last');
    const reversed = await load(REFS);

    expect(reversed.map((unit) => unit.id)).toEqual([
      'unit-0',
      'unit-1',
      'unit-2',
      'unit-3',
    ]);
    expect(JSON.stringify(reversed)).toBe(JSON.stringify(inOrder));
  });

  it('names the first unit that cannot be read, not the first to fail', async () => {
    holdCatalogReads('last', ['Locust LCT-1V', 'Marauder MAD-3R']);
    await expect(load(REFS)).rejects.toThrow(
      "Can't read the unit data (Locust LCT-1V is unreadable). Try again.",
    );
    await new Promise((done) => setTimeout(done, 20));
    expect(unhandled).not.toHaveBeenCalled();
  });

  it('reads a saved design shared by several units once', async () => {
    const { id: _, ...atlas } = readCatalogUnit(
      'battlemechs/2-star-league/standard/Atlas AS7-D',
    );
    const read = jest
      .spyOn(customUnitApiService, 'getById')
      .mockImplementation(async (id) => ({ ...atlas, id }));

    const units = await load(['custom-a', 'custom-b', 'custom-a']);

    expect(units).toHaveLength(3);
    expect(read.mock.calls).toEqual([['custom-a'], ['custom-b']]);
    // A later battle sees a design saved in between.
    await load(['custom-a']);
    expect(read).toHaveBeenCalledTimes(3);
  });
});
