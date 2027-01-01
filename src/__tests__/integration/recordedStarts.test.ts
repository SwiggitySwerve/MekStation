/**
 * A battle that exists keeps its start hexes: every way back into it reads
 * them from its opening, and none asks the ground again. The same battle is
 * recorded with and without dry starts, and both keep their own.
 */
import type { IGameEvent, IUnitGameState } from '@/types/gameplay';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import {
  InteractiveSession,
  recoverInteractiveSession,
} from '@/engine/InteractiveSession';
import { deriveReplayState } from '@/hooks/replay/useSharedReplayPlayer.helpers';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { publicCatalogFetch } from '@/lib/multiplayer/server/__tests__/publicCatalogFetch.test-helpers';
import { recoverStoredMatchSession } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { GameSide } from '@/types/gameplay';
import {
  wetStarts,
  wetValley,
} from '@/utils/gameplay/battlefield/__tests__/wetStarts';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { skirmishGameUnit } from '@/utils/gameplay/preBattleSessionBuilder';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

let mockBattleExists = false;
jest.mock('@/utils/gameplay/startHexes', () => {
  const real = jest.requireActual<typeof import('@/utils/gameplay/startHexes')>(
    '@/utils/gameplay/startHexes',
  );
  return {
    ...real,
    withStartHexes: (...args: Parameters<typeof real.withStartHexes>) => {
      if (mockBattleExists) throw new Error('start hexes worked out again');
      return real.withStartHexes(...args);
    },
  };
});

const browserFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = publicCatalogFetch();
});
afterAll(() => {
  globalThis.fetch = browserFetch;
});
afterEach(() => {
  mockBattleExists = false;
});

const placesOf = (units: Readonly<Record<string, IUnitGameState>>) =>
  Object.values(units).map(({ id, position, facing }) => [
    id,
    position,
    facing,
  ]);

/** The events of a new battle on the wet valley, as a file holds them. */
async function record(preferOpenStarts: boolean) {
  const { board } = wetValley();
  const units = [GameSide.Player, GameSide.Opponent].flatMap((side) =>
    [0, 1].map((index) =>
      skirmishGameUnit(
        {
          unitId: 'marauder-mad-3r',
          designation: 'Marauder',
          tonnage: 75,
          bv: 1363,
          pilot: null,
        },
        side,
        index,
      ),
    ),
  );
  const designs = await Promise.all(
    units.map(async ({ id, side, unitRef }) => ({
      ...(await adaptUnit(unitRef, { side }))!,
      id,
    })),
  );
  const live = createLiveBattleEngine({
    seed: 5,
    mapRadius: board.radius,
    grid: createEncounterGrid({ radius: board.radius, board }),
    preferOpenStarts,
  })
    .createInteractiveSession(
      designs.filter(({ side }) => side === GameSide.Player),
      designs.filter(({ side }) => side === GameSide.Opponent),
      units,
    )
    .getSession();
  return {
    id: live.id,
    events: JSON.parse(JSON.stringify(live.events)) as IGameEvent[],
    places: placesOf(live.currentState.units),
  };
}

it('keeps the start hexes of a battle on every way back into it', async () => {
  const usual = await record(false);
  const dry = await record(true);
  expect(wetStarts(usual.events)).toHaveLength(2);
  expect(wetStarts(dry.events)).toEqual([]);

  mockBattleExists = true;
  await expect(record(true)).rejects.toThrow('worked out again');
  for (const { id, events, places } of [usual, dry]) {
    const session = hydrateGameSessionFromEvents(id, events);
    const noDice = () => {
      throw new Error('nothing rolls here');
    };
    const ways = {
      replay: deriveReplayState(id, events, events.length - 1),
      reload: (
        await recoverInteractiveSession(id, {
          getEventsForMatch: async () => events,
        } as unknown as Parameters<typeof recoverInteractiveSession>[1])
      ).getSession().currentState,
      reconnect: buildMirrorSession(events)!.currentState,
      peer: InteractiveSession.fromSession(session, noDice).getSession()
        .currentState,
      hosted: (await recoverStoredMatchSession(session)).getSession()
        .currentState,
    };
    for (const [way, { units }] of Object.entries(ways))
      expect([way, placesOf(units)]).toEqual([way, places]);
  }
});
