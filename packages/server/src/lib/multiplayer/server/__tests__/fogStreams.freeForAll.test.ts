/** Hidden information between several sides, from the server to each device. */
import type { FogDetail } from '@/types/gameplay/FogView';

import { framesFor } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IMinefieldChangedPayload,
} from '@/types/gameplay';
import { createMinefieldChangedEvent } from '@/utils/gameplay/gameEvents/status';

import {
  BLUE,
  delivered,
  EYES,
  MASTER,
  frameOf,
  GREEN,
  heldBy,
  hostOf,
  join,
  ledByWatcher,
  MATCH,
  ordered,
  publish,
  RED,
  storeWith,
  type IRecordedSocket,
  battleOf,
} from './fogStreams.test-helpers';

const OPENING = 2;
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

describe('a hidden minefield between three sides', () => {
  const { record, seating, audiences } = battleOf(3);
  const HEX = { q: 2, r: 9 };
  const KEY = '2,9';
  const FIELD = {
    type: 'conventional',
    damagePerLeg: 0,
    density: 15,
    hidden: true,
  } as const;
  const LAID = record.slice(0, OPENING).map((event) =>
    event.type === GameEventType.GameCreated
      ? {
          ...event,
          payload: { ...event.payload, minefields: { [KEY]: FIELD } },
        }
      : event,
  );

  /** A match with the field, and what each socket is sent after joining. */
  async function mined() {
    const store = await storeWith(LAID, 'active', seating);
    const host = await hostOf(store);
    const sockets = new Map<string, IRecordedSocket>();
    for (const [id] of audiences) sockets.set(id, await join(host, id));
    const change = async (payload: IMinefieldChangedPayload) => {
      const before = audiences.map(([id]) => sockets.get(id)!.sent.length);
      const { length } = await store.getEvents(MATCH, 0);
      const event = createMinefieldChangedEvent(
        MATCH,
        length,
        1,
        GamePhase.Movement,
        payload,
      );
      await publish(host, store, event);
      return Object.fromEntries(
        audiences.map(([id], index) => [
          id,
          sockets.get(id)!.sent.slice(before[index]).join('\n'),
        ]),
      );
    };
    const find = (detectingSide: GameSide, finders: readonly GameSide[]) =>
      change({
        operation: 'detect',
        hex: HEX,
        minefield: finders.length
          ? { ...FIELD, detectedBySides: finders }
          : FIELD,
        detectingSide,
        reason: 'detection',
      });
    return { store, sockets, change, find };
  }

  it('opens without a word of it', async () => {
    const { sockets } = await mined();
    for (const { sent } of sockets.values())
      expect(sent.join('\n')).not.toMatch(/"density"|2,9/);
  });

  it('reaches each side when that side finds it, watchers after the last', async () => {
    const { find, store } = await mined();
    const { Player, Opponent, Third } = GameSide;
    const first = await find(Third, []);
    expect(first[GREEN]).toContain('"density":15');
    for (const id of [BLUE, RED, EYES]) expect(first[id]).toBe('');

    const second = await find(Player, [Third]);
    expect(second[BLUE]).toContain('"density":15');
    expect(second[BLUE]).not.toContain(Third);
    for (const id of [RED, GREEN, EYES]) expect(second[id]).toBe('');

    const third = await find(Opponent, [Third, Player]);
    for (const id of [RED, EYES]) expect(third[id]).toContain('"density":15');
    for (const id of [BLUE, GREEN]) expect(third[id]).toBe('');

    // The same after a restart: nobody is told who else found it.
    const again = await hostOf(store);
    for (const [id, audience] of audiences) {
      const text = JSON.stringify(changesOf(await join(again, id)));
      expect(text).toContain('"density":15');
      expect(text.match(/"detectedBySides":\[[^\]]*\]/g) ?? []).toEqual(
        audience === 'watcher' ? [] : [`"detectedBySides":["${audience}"]`],
      );
    }
  });

  it('is shown to everybody when it goes off', async () => {
    const { change, find } = await mined();
    await find(GameSide.Third, []);
    const news = await change({
      operation: 'set',
      hex: HEX,
      minefield: {
        ...FIELD,
        hidden: false,
        revealed: true,
        detectedBySides: [GameSide.Third],
      },
      reason: 'movement_detonation',
      sourceUnitId: 'green-1',
    });
    for (const [id] of audiences) expect(news[id]).toContain('"density":15');
    for (const id of [BLUE, RED, EYES])
      expect(news[id]).not.toContain('detectedBySides');
  });
});

describe('what the game master tells one side of three', () => {
  const { storeOf } = battleOf(3);
  const UNSEEN = 'red-1';

  async function told(toSide?: string, detail: FogDetail = 'identified') {
    const store = await storeOf(OPENING);
    await ledByWatcher(store);
    const { answer, news } = await ordered(
      store,
      [BLUE, RED, GREEN, EYES, MASTER],
      {
        kind: 'RevealUnit',
        unitId: UNSEEN,
        detail,
        toSide,
      } as never,
    );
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
