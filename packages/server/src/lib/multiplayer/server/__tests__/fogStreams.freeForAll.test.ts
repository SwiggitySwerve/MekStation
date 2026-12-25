/** Hidden information between several sides, from the server to each device. */
import type { FogDetail } from '@/types/gameplay/FogView';

import {
  framesFor,
  hostedFogBattle,
  severalSidedBattle,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { GameEventType, GameSide } from '@/types/gameplay';

import {
  BLUE,
  delivered,
  EYES,
  frameOf,
  GREEN,
  heldBy,
  hostOf,
  join,
  ledByWatcher,
  MASTER,
  MATCH,
  ordered,
  publish,
  RED,
  storeWith,
  type IFogSeating,
  type IRecordedSocket,
} from './fogStreams.test-helpers';

const OPENING = 2;
const GOLD = 'gold-player';
const SEATS = [
  [BLUE, GameSide.Player, 'alpha-1'],
  [RED, GameSide.Opponent, 'bravo-1'],
  [GREEN, GameSide.Third, 'charlie-1'],
  [GOLD, GameSide.Fourth, 'delta-1'],
] as const;

function battleOf(sides: 3 | 4) {
  const seats = SEATS.slice(0, sides);
  const record = hostedFogBattle(MATCH, severalSidedBattle(sides));
  const seating: IFogSeating = {
    layout: `ffa-${sides}`,
    players: seats.map(([playerId, side, slotId]) => ({
      playerId,
      side,
      slotId,
    })),
  };
  return {
    record,
    storeOf: (steps: number) =>
      storeWith(record.slice(0, steps), 'active', seating),
    audiences: [
      ...seats.map(([id, side]) => [id, side] as const),
      [EYES, 'watcher'] as const,
    ],
  };
}

const changesOf = (socket: IRecordedSocket) =>
  delivered(socket).map((item) => frameOf(item).changes);

describe.each([3, 4] as const)('a battle of %s sides', (sides) => {
  const { record, storeOf, audiences } = battleOf(sides);
  const end = record.findIndex(({ type }) => type === GameEventType.GameEnded);

  it.each(audiences)(
    'sends %s the view of %s: live, after a reconnect and after a restart',
    async (id, audience) => {
      const expected = framesFor(audience, record.slice(0, end)).flatMap(
        (frame) => (frame ? [frame.changes] : []),
      );
      const store = await storeOf(OPENING);
      const host = await hostOf(store);
      const live = await join(host, id);
      for (const event of record.slice(OPENING, end)) {
        await publish(host, store, event);
        await host.handleDeliveryAck(id, heldBy(live) - 1);
      }
      expect(changesOf(live)).toEqual(expected);
      expect(changesOf(await join(host, id))).toEqual(expected);
      expect(changesOf(await join(await hostOf(store), id))).toEqual(expected);

      // The end tells everybody everything.
      await publish(host, store, record[end]!);
      const ended = buildMirrorSessionGated(
        delivered(live).map(({ event, deliverySequence }) => ({
          ...event,
          sequence: deliverySequence,
        })),
      );
      if (ended.kind !== 'session') throw new Error(ended.kind);
      expect(ended.session.events.map((event) => event.id)).toEqual(
        record.slice(0, end + 1).map((event) => event.id),
      );
      expect(record[end]!.payload).toMatchObject(
        ended.session.currentState.result!,
      );
    },
  );
});

describe('what the game master tells one side of three', () => {
  const { storeOf } = battleOf(3);
  const UNSEEN = 'red-1';

  async function told(toSide?: string, detail: FogDetail = 'identified') {
    const store = await storeOf(OPENING);
    await ledByWatcher(store);
    const { answer, news } = await ordered(store, [BLUE, RED, GREEN, EYES], {
      kind: 'RevealUnit',
      unitId: UNSEEN,
      detail,
      toSide,
    } as never);
    return { store, answer, news };
  }

  it('reaches that side and nobody else', async () => {
    const { store, news } = await told('side-3');
    expect((await store.getEvents(MATCH, 0)).at(-1)).toMatchObject({
      type: GameEventType.UnitRevealed,
      payload: { unitId: UNSEEN, detail: 'identified', toSide: 'side-3' },
    });
    expect(news(GREEN).sent.join()).toContain('Design of red-1');
    for (const id of [BLUE, RED, EYES]) expect(news(id).sent).toEqual([]);
  });

  it('is refused for the side of the unit or one that does not play', async () => {
    for (const side of ['opponent', 'side-4']) {
      const { store, answer } = await told(side);
      expect(answer).toEqual([expect.objectContaining({ kind: 'Error' })]);
      expect(await store.getEvents(MATCH, 0)).toHaveLength(OPENING);
    }
  });
});
