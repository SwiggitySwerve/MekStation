/** Three sides with hidden information: who learns where one is to arrive. */
import type {
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
} from '@/types/gameplay';

import {
  hostedFogBattle,
  severalSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { arrivalHexes, chooseArrivalHex } from '@/utils/gameplay/arrivalHex';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { bringReinforcements } from '@/utils/gameplay/reinforcements';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import {
  BLUE,
  EYES,
  GREEN,
  hostOf,
  join,
  MATCH,
  publish,
  RED,
  storeWith,
  type IFogSeating,
} from './fogStreams.test-helpers';

const EARLY = 'red-1';
const LATE = 'red-2';
const HEX = { q: 2, r: -11 };
const SEATING: IFogSeating = {
  layout: 'ffa-3',
  players: [
    { playerId: BLUE, side: GameSide.Player, slotId: 'alpha-1' },
    { playerId: RED, side: GameSide.Opponent, slotId: 'bravo-1' },
    { playerId: GREEN, side: GameSide.Third, slotId: 'charlie-1' },
  ],
};
const OTHERS = [BLUE, GREEN, EYES];

/** The opening of a recorded battle, with both units of one side still on their way. */
const opening = hostedFogBattle(MATCH, severalSidedBattle(3))
  .slice(0, 2)
  .map((event): IGameEvent => {
    if (event.type !== GameEventType.GameCreated) return event;
    const payload = event.payload as IGameCreatedPayload;
    return {
      ...event,
      payload: {
        ...payload,
        units: payload.units.map((unit) =>
          unit.id === EARLY
            ? { ...unit, arrivesOnTurn: 2 }
            : unit.id === LATE
              ? { ...unit, arrivesOnTurn: 3 }
              : unit,
        ),
      },
    };
  });
const start = hydrateGameSessionFromEvents(MATCH, opening);
const board = createRecoveredGridFromSession(start);
const chosen = chooseArrivalHex(start, board, LATE, HEX);

/** The next turn comes, and with it whoever is due. */
function nextTurn(session: IGameSession): IGameSession {
  const turn = session.currentState.turn + 1;
  return bringReinforcements(
    appendEvent(session, {
      ...createEventBase(
        session.id,
        session.events.length,
        GameEventType.TurnStarted,
        turn,
        GamePhase.Initiative,
      ),
      payload: { _type: 'turn_started' },
    }),
    board,
  );
}

/** The battle goes on with `events`: who is sent what, now and later. */
async function run(events: readonly IGameEvent[]) {
  const store = await storeWith(opening, 'active', SEATING);
  const host = await hostOf(store);
  const ids = [BLUE, RED, GREEN, EYES];
  const live = Object.fromEntries(
    await Promise.all(
      ids.map(async (id) => [id, await join(host, id)] as const),
    ),
  );
  const before = Object.fromEntries(
    ids.map((id) => [id, live[id]!.sent.length]),
  );
  for (const event of events) await publish(host, store, event);
  return {
    news: (id: string) => live[id]!.sent.slice(before[id]).join('\n'),
    reconnect: async (id: string) => (await join(host, id)).sent.join('\n'),
    restart: async (id: string) =>
      (await join(await hostOf(store), id)).sent.join('\n'),
  };
}

it('gives nobody but its own side a frame of the order', async () => {
  const events = chosen.events.slice(opening.length);
  expect(events.map(({ type }) => type)).toEqual([
    GameEventType.ArrivalHexChosen,
  ]);
  const { news, reconnect, restart } = await run(events);
  for (const id of OTHERS) expect(news(id)).toBe('');
  for (const read of [news, reconnect, restart])
    expect(await read(RED)).toContain(GameEventType.ArrivalHexChosen);
  for (const read of [reconnect, restart])
    for (const id of OTHERS) {
      const text = await read(id);
      expect(text).not.toContain(GameEventType.ArrivalHexChosen);
      expect(text).not.toContain(LATE);
      expect(text).not.toContain(JSON.stringify(HEX));
    }
});

it('tells only its own side that the hex was not free', async () => {
  const first = nextTurn(start);
  const hex = first.currentState.units[EARLY]!.position;
  const events = nextTurn(
    chooseArrivalHex(first, board, LATE, hex),
  ).events.slice(first.events.length);
  expect(events.map(({ type }) => type)).toEqual([
    GameEventType.ArrivalHexChosen,
    GameEventType.TurnStarted,
    GameEventType.ArrivalHexChosen,
    GameEventType.UnitArrived,
  ]);
  const { news, reconnect } = await run([
    ...first.events.slice(opening.length),
    ...events,
  ]);
  expect(news(RED)).toContain('"taken":true');
  for (const id of OTHERS)
    for (const text of [news(id), await reconnect(id)]) {
      expect(text).not.toContain(GameEventType.ArrivalHexChosen);
      expect(text).not.toContain('taken');
    }
});

it('offers the player of a hidden battle the same hexes', () => {
  const fold = new FogViewFold({ gameId: MATCH, audience: GameSide.Opponent });
  opening.forEach((event) => fold.next(event));
  const view = fold.current()!;
  expect(Object.keys(view.roster)).toContain(LATE);
  const own = {
    ...start,
    units: Object.values(view.roster),
    currentState: { ...start.currentState, ...view.state },
  };
  expect(arrivalHexes(own, board, LATE)).toEqual(
    arrivalHexes(start, board, LATE),
  );
  expect(arrivalHexes(start, board, LATE).length).toBeGreaterThan(0);
});
