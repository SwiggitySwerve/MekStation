/** Hidden information between three sides, from the server to each device. */
import type { FogDetail } from '@/types/gameplay/FogView';

import {
  framesFor,
  threeSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { GameEventType, GameSide } from '@/types/gameplay';

import {
  BLUE,
  delivered,
  EYES,
  frameOf,
  GREEN,
  hiddenRecord,
  hostOf,
  join,
  MATCH,
  NOW,
  publish,
  RED,
  storeWith,
  type IFogSeating,
  type IRecordedSocket,
} from './fogStreams.test-helpers';

const RECORD = hiddenRecord(threeSidedBattle());
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
const OPENING = 2;
const THREE_SIDES: IFogSeating = {
  layout: 'ffa-3',
  players: [
    { playerId: BLUE, side: 'player', slotId: 'alpha-1' },
    { playerId: RED, side: 'opponent', slotId: 'bravo-1' },
    { playerId: GREEN, side: 'side-3', slotId: 'charlie-1' },
  ],
};
const AUDIENCES = [
  [BLUE, GameSide.Player],
  [RED, GameSide.Opponent],
  [GREEN, GameSide.Third],
  [EYES, 'watcher'],
] as const;

const storeOf = (steps: number) =>
  storeWith(RECORD.slice(0, steps), 'active', THREE_SIDES);

const changesOf = (socket: IRecordedSocket) =>
  delivered(socket).map((item) => frameOf(item).changes);

it.each(AUDIENCES)(
  'sends %s the view of %s: live, after a reconnect and after a restart',
  async (id, audience) => {
    const expected = framesFor(audience, RECORD.slice(0, END)).flatMap(
      (frame) => (frame ? [frame.changes] : []),
    );
    const store = await storeOf(OPENING);
    const host = await hostOf(store);
    const live = await join(host, id);
    for (const event of RECORD.slice(OPENING, END)) {
      await publish(host, store, event);
      await host.handleDeliveryAck(id, delivered(live).length - 1);
    }
    expect(changesOf(live)).toEqual(expected);
    expect(changesOf(await join(host, id))).toEqual(expected);
    expect(changesOf(await join(await hostOf(store), id))).toEqual(expected);
  },
);

describe('what the game master tells one side of three', () => {
  const MASTER = 'game-master';
  const UNSEEN = 'red-1';

  async function told(toSide?: string, detail: FogDetail = 'identified') {
    const store = await storeOf(OPENING);
    const { seats } = await store.getMatchMeta(MATCH);
    await store.updateMatchMeta(MATCH, {
      hostPlayerId: MASTER,
      seats: addSpectatorSeat(seats!, {
        playerId: MASTER,
        displayName: MASTER,
      }),
    });
    const host = await hostOf(store);
    const sockets = Object.fromEntries(
      await Promise.all(
        [BLUE, RED, GREEN, EYES].map(
          async (id) => [id, await join(host, id)] as const,
        ),
      ),
    );
    const before = Object.fromEntries(
      Object.entries(sockets).map(([id, { sent }]) => [id, sent.length]),
    );
    const answer = await host.handleIntent(
      {
        kind: 'Intent',
        matchId: MATCH,
        ts: NOW,
        playerId: MASTER,
        intentId: `reveal-to-${toSide}`,
        intent: { kind: 'RevealUnit', unitId: UNSEEN, detail, toSide } as never,
      },
      MASTER,
      MASTER,
    );
    const news = (id: string) => sockets[id]!.sent.slice(before[id]).join('\n');
    return { store, answer, news };
  }

  it('reaches that side and nobody else', async () => {
    const { store, news } = await told('side-3');
    expect((await store.getEvents(MATCH, 0)).at(-1)).toMatchObject({
      type: GameEventType.UnitRevealed,
      payload: { unitId: UNSEEN, detail: 'identified', toSide: 'side-3' },
    });
    expect(news(GREEN)).toContain('Design of red-1');
    for (const id of [BLUE, RED, EYES]) expect(news(id)).toBe('');
  });

  it('is refused for the side of the unit or one that does not play', async () => {
    for (const side of ['opponent', 'side-4']) {
      const { store, answer } = await told(side);
      expect(answer).toEqual([expect.objectContaining({ kind: 'Error' })]);
      expect(await store.getEvents(MATCH, 0)).toHaveLength(OPENING);
    }
  });
});
