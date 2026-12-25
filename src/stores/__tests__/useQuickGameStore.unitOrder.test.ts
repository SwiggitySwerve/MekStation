/** A Quick Game asks for all its unit files at once; the battle is the same. */
import { holdCatalogReads } from '@/engine/__tests__/heldCatalogReads.test-helpers';
import { playBattle } from '@/engine/createLiveBattleEngine';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import {
  createQuickGameInstance,
  createQuickGameUnit,
  type IQuickGameUnit,
} from '@/types/quickgame';

import {
  automaticQuickGame,
  prepareQuickGameBattle,
} from '../useQuickGameStore.battle';

const unit = (sourceUnitId: string, instanceId: string): IQuickGameUnit => ({
  ...createQuickGameUnit({
    sourceUnitId,
    name: sourceUnitId,
    chassis: sourceUnitId,
    variant: '',
    bv: 1000,
    tonnage: 50,
    maxArmor: {},
    maxStructure: {},
  }),
  instanceId,
});

const force = (name: string, units: IQuickGameUnit[]) => ({
  name,
  units,
  totalBV: 0,
  totalTonnage: 0,
});

const game = (player: string[], opponent: string[]) => ({
  ...createQuickGameInstance(),
  playerForce: force(
    'Player',
    player.map((ref, i) => unit(ref, `player-${i}`)),
  ),
  opponentForce: force(
    'Opponent',
    opponent.map((ref, i) => unit(ref, `opponent-${i}`)),
  ),
});

beforeEach(() => resetCanonicalUnitService());

/** The log of the first turns, without its clock times and random ids. */
async function logOf(order: 'first' | 'last'): Promise<string> {
  resetCanonicalUnitService();
  const reads = holdCatalogReads(order);
  const setup = await prepareQuickGameBattle(
    game(
      ['atlas-as7-d', 'locust-lct-1v', 'locust-lct-1v'],
      ['marauder-mad-3r', 'hunchback-hbk-4g'],
    ),
  );
  expect(reads.mostWaiting).toBe(4);
  const battle = automaticQuickGame(setup, 42);
  const session = playBattle({
    ...battle,
    engineConfig: { ...battle.engineConfig, turnLimit: 4 },
  });
  return JSON.stringify(
    session.events.map(
      ({ id: _, gameId: __, timestamp: ___, ...event }) => event,
    ),
  );
}

it('plays the same battle whichever unit file arrives first', async () => {
  const inOrder = await logOf('first');
  const reversed = await logOf('last');
  expect(inOrder.length).toBeGreaterThan(10_000);
  expect(reversed).toBe(inOrder);
});

it('blames the units of the player before those of the opponent', async () => {
  holdCatalogReads('last');
  await expect(
    prepareQuickGameBattle(
      game(['no-such-a', 'atlas-as7-d', 'no-such-b'], ['no-such-c']),
    ),
  ).rejects.toThrow(
    "Couldn't load 2 units from your force: no-such-a, no-such-b.",
  );
});
