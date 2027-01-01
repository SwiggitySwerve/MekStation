import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
/**
 * What leaves the server in a match with hidden information, for a whole
 * recorded battle: live, after a reconnect, after a restart and at the end.
 */
import type {
  IMatchMeta,
  ISideAssignment,
  MatchStatus,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent, IGameUnit } from '@/types/gameplay';

import {
  deviceView,
  framesFor,
  hostedFogBattle,
  newFold,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  MatchSeatMembershipSource,
  MembershipSourceUnavailableError,
} from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import {
  GameEventType,
  GameSide,
  type IGameCreatedPayload,
} from '@/types/gameplay';
import { FOG_FRAME_TYPE, type FogAudience } from '@/types/gameplay/FogView';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';

import type { InMemoryMatchStore } from '../InMemoryMatchStore';
import type { ServerMatchHost } from '../ServerMatchHost';

import { fogAccess } from '../fogFrames';
import { matchMetaFor } from '../fogMatchMeta';
import { FogStreamChanges } from '../fogStreamChanges';
import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import {
  BLUE,
  delivered,
  EYES,
  frameOf,
  heldBy,
  hostOf,
  join,
  ledByWatcher,
  MASTER,
  MATCH,
  orderFrom,
  publish,
  RED,
  socket,
  storeWith,
  type IDelivered,
  type IRecordedSocket,
} from './fogStreams.test-helpers';

const AUDIENCE_OF: Readonly<Record<string, FogAudience>> = {
  [BLUE]: GameSide.Player,
  [RED]: GameSide.Opponent,
  [EYES]: 'watcher',
};
const MEMBERS = Object.keys(AUDIENCE_OF);

const RECORD = hostedFogBattle(MATCH);
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
/** The host starts from the opening; the rest arrives while it runs. */
const OPENING = 2;

/** Everybody joins at the opening and stays until `until` was published. */
async function playedLive(until = RECORD.length) {
  const store = await storeWith(RECORD.slice(0, OPENING));
  const host = await hostOf(store);
  const sockets = Object.fromEntries(
    await Promise.all(
      MEMBERS.map(async (id) => [id, await join(host, id)] as const),
    ),
  );
  /** How many messages each had after each recorded event. */
  const marks: Record<string, number>[] = [];
  const mark = () =>
    marks.push(
      Object.fromEntries(MEMBERS.map((id) => [id, sockets[id]!.sent.length])),
    );
  mark();
  for (const event of RECORD.slice(OPENING, until)) {
    await publish(host, store, event);
    mark();
    // A device confirms what it got, or the host stops sending.
    for (const id of MEMBERS)
      await host.handleDeliveryAck(id, heldBy(sockets[id]!) - 1);
  }
  return { store, host, sockets, marks };
}

/** After each event: what `playerId` may not read of units not yet found. */
function secretsOf(playerId: string): readonly (readonly string[])[] {
  const { units } = RECORD[0]!.payload as IGameCreatedPayload;
  const fold = newFold(AUDIENCE_OF[playerId]!, MATCH);
  return RECORD.slice(0, END).map((event) => {
    fold.next(event);
    const known = fold.current()?.roster ?? {};
    return units
      .filter((unit: IGameUnit) => !known[unit.id])
      .flatMap(({ id, name, unitRef, pilotRef }) => [
        id,
        name,
        unitRef,
        pilotRef,
      ]);
  });
}

describe('a match with hidden information', () => {
  let live: Awaited<ReturnType<typeof playedLive>>;
  beforeAll(async () => {
    live = await playedLive(END);
  });

  it.each(MEMBERS)('sends %s one frame a step, numbered without gaps', (id) => {
    const got = delivered(live.sockets[id]!);
    const expected = framesFor(AUDIENCE_OF[id]!, RECORD.slice(0, END)).flatMap(
      (frame) => frame ?? [],
    );

    expect(got.map(({ deliverySequence }) => deliverySequence)).toEqual(
      expected.map((_, index) => index),
    );
    expect(got.map((item) => frameOf(item).changes)).toEqual(
      expected.map(({ changes }) => changes),
    );
    expect(new Set(got.map(({ event }) => event.type as string))).toEqual(
      new Set([FOG_FRAME_TYPE]),
    );
  });

  it.each(MEMBERS)('never puts a unit %s has not found on the wire', (id) => {
    const { sent } = live.sockets[id]!;
    const secrets = secretsOf(id).slice(OPENING - 1);
    let from = 0;
    live.marks.forEach((mark, step) => {
      const wire = sent.slice(from, mark[id]).join('\n');
      from = mark[id]!;
      for (const secret of secrets[step]!) expect(wire).not.toContain(secret);
    });
    // The same words do arrive once the units are found.
    expect(secrets[0]!.length).toBeGreaterThan(0);
    expect(
      secrets[0]!.filter((word) => sent.join('\n').includes(word)),
    ).not.toEqual([]);
  });

  it.each(MEMBERS)('does not tell %s how much was withheld', (id) => {
    for (const { event } of delivered(live.sockets[id]!)) {
      expect(event).not.toHaveProperty('sequence');
      expect(frameOf({ deliverySequence: 0, event })).not.toHaveProperty(
        'record',
      );
    }
    expect(live.sockets[id]!.sent.join('\n')).not.toContain('"seed"');
    // An id of the record names a recorded event, or counts them.
    const recorded = new Set(RECORD.map((event) => event.id));
    const ids = delivered(live.sockets[id]!).flatMap((item) => [
      item.event.id,
      ...frameOf(item).events.map((event) => (event as IGameEvent).id),
    ]);
    expect(ids.filter((each) => recorded.has(each))).toEqual([]);
  });

  it.each(MEMBERS)(
    'replays %s the live frames after a reconnect',
    async (id) => {
      const again = delivered(await join(live.host, id));
      expect(again).toEqual(delivered(live.sockets[id]!));
    },
  );

  it.each(MEMBERS)(
    'catches %s up with the live frames after a slow connection',
    async (id) => {
      const expected = delivered(live.sockets[id]!);
      let refused = 0;
      for (const share of [0.1, 0.5, 0.8]) {
        const falls = Math.floor(END * share);
        const store = await storeWith(RECORD.slice(0, falls));
        const host = await hostOf(store);
        const slow = await join(host, id);
        const connection = slow as { bufferedAmount?: number };
        connection.bufferedAmount = MAX_BUFFERED_BYTES + 1;
        const before = slow.sent.length;
        for (const event of RECORD.slice(falls, falls + 40))
          await publish(host, store, event);
        expect(slow.sent.length).toBe(before);
        connection.bufferedAmount = 0;
        const held = delivered(slow).length;
        if (host.viewerIssued(id) > held) refused += 1;
        await host.handleDeliveryAck(id, held - 1);
        for (const event of RECORD.slice(falls + 40, END)) {
          await publish(host, store, event);
          await host.handleDeliveryAck(id, heldBy(slow) - 1);
        }
        expect(delivered(slow)).toEqual(expected);
      }
      expect(refused).toBeGreaterThan(0);
    },
  );

  it.each(MEMBERS)('replays %s the live frames after a restart', async (id) => {
    const restarted = await hostOf(live.store);
    const again = delivered(await join(restarted, id));
    expect(again).toEqual(delivered(live.sockets[id]!));
  });

  it.each(MEMBERS)('shows %s the view the server holds', (id) => {
    const events = delivered(live.sockets[id]!).map(
      ({ deliverySequence, event }) => ({
        ...event,
        sequence: deliverySequence,
      }),
    );
    const mirror = buildMirrorSessionGated(events);
    if (mirror.kind !== 'view') throw new Error(mirror.kind);
    const view = deviceView(framesFor(AUDIENCE_OF[id]!, RECORD.slice(0, END)));
    // The turn's events are not sent twice: they are among those received.
    const { turnEvents, ...state } = mirror.session.currentState;
    expect({ ...state, turnEvents: [] }).toEqual(view.state);
    expect(turnEvents.length).toBeGreaterThan(0);
    expect(turnEvents).toEqual(
      mirror.session.events.filter(({ turn }) => turn === state.turn),
    );
    expect(mirror.session.units).toEqual(Object.values(view.roster));
  });

  it('gives everybody the whole battle when it is over', async () => {
    const { sockets, host } = await playedLive();
    for (const id of MEMBERS) {
      for (const source of [sockets[id]!, await join(host, id)]) {
        const mirror = buildMirrorSessionGated(
          delivered(source).map(({ deliverySequence, event }) => ({
            ...event,
            sequence: deliverySequence,
          })),
        );
        if (mirror.kind !== 'session') throw new Error(mirror.kind);
        expect(mirror.events.map(({ type }) => type)).toEqual(
          RECORD.map(({ type }) => type),
        );
        expect(mirror.session.units).toHaveLength(4);
      }
    }
  });
});

describe('somebody who is given another stream', () => {
  const framesOf = (audience: FogAudience, until: number) =>
    framesFor(audience, RECORD.slice(0, until)).flatMap((frame) =>
      frame ? [frame.changes] : [],
    );
  /** What a device keeps: a marked replay replaces all it had. */
  const kept = ({ sent }: IRecordedSocket) => {
    const restart = sent.findLastIndex((text) =>
      text.includes('"replacesStream":true'),
    );
    return delivered({ sent: sent.slice(Math.max(0, restart)) } as never);
  };
  const changesOf = (items: readonly IDelivered[]) =>
    items.map((item) => frameOf(item).changes);

  it('gets their side whole at the launch, not on top of the lobby', async () => {
    const store = await storeWith(RECORD.slice(0, OPENING), 'lobby');
    const host = await hostOf(store);
    const blue = await join(host, BLUE);
    const alphaIds = (RECORD[0]!.payload as IGameCreatedPayload).units.map(
      ({ id }) => id,
    );
    for (const id of alphaIds) expect(blue.sent.join('\n')).not.toContain(id);

    await store.updateMatchMeta(MATCH, { status: 'active' });
    await publish(host, store, RECORD[OPENING]!);
    await publish(host, store, RECORD[OPENING + 1]!);

    const got = kept(blue);
    expect(changesOf(got)).toEqual(framesOf(GameSide.Player, OPENING + 2));
    expect(got.map(({ deliverySequence }) => deliverySequence)).toEqual(
      got.map((_, index) => index),
    );
  });

  it('gets the side they take over in the running battle', async () => {
    const store = await storeWith(RECORD.slice(0, 20));
    const host = await hostOf(store);
    const eyes = await join(host, EYES);
    const { seats, sideAssignments } = await store.getMatchMeta(MATCH);
    await store.updateMatchMeta(MATCH, {
      seats: seats!.map((seat) =>
        seat.occupant?.playerId === BLUE
          ? { ...seat, occupant: { playerId: EYES, displayName: EYES } }
          : seat.occupant?.playerId === EYES
            ? { ...seat, occupant: null }
            : seat,
      ),
      sideAssignments: sideAssignments.map((each) =>
        each.playerId === BLUE ? { ...each, playerId: EYES } : each,
      ),
    });
    await publish(host, store, RECORD[20]!);
    expect(changesOf(kept(eyes))).toEqual(framesOf(GameSide.Player, 21));

    // The same after they come back, by the number they last held.
    const back = delivered(await join(host, EYES));
    expect(changesOf(back)).toEqual(framesOf(GameSide.Player, 21));
  });

  /** RED's seat goes to the watcher, and RED watches instead. */
  const swapSeats = async (store: InMemoryMatchStore) => {
    const { seats, sideAssignments } = await store.getMatchMeta(MATCH);
    const other = (id: string) => (id === RED ? EYES : id === EYES ? RED : id);
    await store.updateMatchMeta(MATCH, {
      seats: seats!.map((seat) =>
        seat.occupant
          ? {
              ...seat,
              occupant: {
                playerId: other(seat.occupant.playerId),
                displayName: other(seat.occupant.playerId),
              },
            }
          : seat,
      ),
      sideAssignments: sideAssignments.map((each) => ({
        ...each,
        playerId: other(each.playerId),
      })),
    });
  };
  const generationOf = ({ sent }: IRecordedSocket) =>
    sent
      .map((text) => JSON.parse(text) as { streamGeneration?: string })
      .findLast(({ streamGeneration }) => streamGeneration)?.streamGeneration;

  it('leaves no tab of the old holder on their stream', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const tabs = [await join(host, RED), await join(host, RED)];
    const eyes = await join(host, EYES);
    await swapSeats(store);
    await publish(host, store, RECORD[60]!);
    for (const tab of tabs)
      expect(changesOf(kept(tab))).toEqual(framesOf('watcher', 61));
    expect(changesOf(kept(eyes))).toEqual(framesOf(GameSide.Opponent, 61));
  });

  it('sends nothing more to an old holder who left the match', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const tabs = [await join(host, RED), await join(host, RED)];
    const { seats, sideAssignments } = await store.getMatchMeta(MATCH);
    await store.updateMatchMeta(MATCH, {
      playerIds: [BLUE],
      seats: seats!.map((seat) =>
        seat.occupant?.playerId === RED
          ? { ...seat, kind: 'ai', occupant: null }
          : seat,
      ),
      sideAssignments: sideAssignments.filter((each) => each.playerId !== RED),
    });
    const before = tabs.map((tab) => tab.sent.length);
    for (const event of RECORD.slice(60, 70)) await publish(host, store, event);
    expect(tabs.map((tab) => tab.sent.length)).toEqual(before);
  });

  it('restarts the other tabs when one of them joins first', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const old = await join(host, RED);
    await swapSeats(store);
    await join(host, RED);
    expect(changesOf(kept(old))).toEqual(framesOf('watcher', 60));
    await publish(host, store, RECORD[60]!);
    expect(changesOf(kept(old))).toEqual(framesOf('watcher', 61));
  });

  /** The next check of `playerId`'s stream cannot read the match. */
  function failNextCheck(
    store: InMemoryMatchStore,
    host: ServerMatchHost,
    playerId: string,
  ): jest.SpyInstance {
    const { fogStreamChanges: checks } = host as unknown as {
      fogStreamChanges: FogStreamChanges;
    };
    const check = checks.changed.bind(checks);
    const read = jest.spyOn(store, 'getMatchMeta');
    const spy = jest.spyOn(checks, 'changed').mockImplementation((id) => {
      if (id === playerId) {
        spy.mockImplementation(check);
        read.mockRejectedValueOnce(new Error('disk busy'));
      }
      return check(id);
    });
    return spy;
  }

  it('restarts a tab when the read that would notice the new seat fails', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const tabs = [await join(host, RED), await join(host, RED)];
    await swapSeats(store);
    failNextCheck(store, host, RED);
    await publish(host, store, RECORD[60]!);
    for (const tab of tabs)
      expect(changesOf(kept(tab))).toEqual(framesOf('watcher', 61));
    await publish(host, store, RECORD[61]!);
    for (const tab of tabs)
      expect(changesOf(kept(tab))).toEqual(framesOf('watcher', 62));
  });

  it('restarts all tabs when the read at the return of one fails', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const old = await join(host, RED);
    await swapSeats(store);
    failNextCheck(store, host, RED);
    const back = await join(host, RED);
    for (const tab of [old, back])
      expect(changesOf(kept(tab))).toEqual(framesOf('watcher', 60));
  });

  it('keeps a watcher and their seat when the read of their stream fails', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const eyes = await join(host, EYES);
    const { seats } = await store.getMatchMeta(MATCH);
    failNextCheck(store, host, EYES);
    await publish(host, store, RECORD[60]!);
    await publish(host, store, RECORD[61]!);
    await host.whenIdle();
    expect(changesOf(kept(eyes))).toEqual(framesOf('watcher', 62));
    expect((await store.getMatchMeta(MATCH)).seats).toEqual(seats);
  });

  it('gives a host without a side the whole record when the read at the launch fails', async () => {
    const store = await storeWith(RECORD.slice(0, OPENING), 'lobby');
    await ledByWatcher(store);
    const host = await hostOf(store);
    const master = await join(host, MASTER);
    await store.updateMatchMeta(MATCH, { status: 'active' });
    failNextCheck(store, host, MASTER);
    const { session } = host as unknown as { session: InteractiveSession };
    session.appendEvent(RECORD[OPENING]!);
    await publish(host, store, RECORD[OPENING]!);
    expect(kept(master).map(({ event }) => event.id)).toEqual(
      RECORD.slice(0, OPENING + 1).map(({ id }) => id),
    );
  });

  it('closes a connection once, and drops its player once, when their first read fails', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const dropped = jest.spyOn(
      host as unknown as { handleSocketDropped(id: string): Promise<void> },
      'handleSocketDropped',
    );
    const closes: unknown[] = [];
    const joining = {
      ...socket(),
      readyState: 1,
      close(...reason: unknown[]) {
        // Like the real connection, which closes once and then says so.
        if (this.readyState !== 1) return;
        this.readyState = 2;
        closes.push(reason);
        host.detachSocket(this as never);
      },
    };
    host.attachSocket(joining as never, RED);
    failNextCheck(store, host, RED);
    await host.handleSessionJoin(joining as never, RED, undefined, MATCH);
    await host.whenIdle();
    expect(closes).toEqual([[1011, 'membership verification unavailable']]);
    expect(dropped.mock.calls).toEqual([[RED]]);
    expect(delivered(joining as never)).toEqual([]);
  });

  it.each([
    ['refuses to answer', new MembershipSourceUnavailableError('busy')],
    ['sees no change for a stranger', undefined],
  ])('%s before anything was sent', async (_, failure) => {
    const store = await storeWith(RECORD.slice(0, OPENING));
    const viewers = new AuthorizedViewerResolver(
      failure
        ? { lookupMembership: () => Promise.reject(failure) }
        : new MatchSeatMembershipSource(store),
    );
    const checks = new FogStreamChanges(MATCH, store, viewers);
    const asked = checks.changed('stranger');
    if (failure) await expect(asked).rejects.toBe(failure);
    else await expect(asked).resolves.toBe(false);
    expect(checks.last('stranger')).toBeUndefined();
  });

  it('restarts a tab that was away while the seat changed hands', async () => {
    const store = await storeWith(RECORD.slice(0, 60));
    const host = await hostOf(store);
    const inside = host as unknown as {
      journalAuthorityEnabled: boolean;
      session: InteractiveSession;
    };
    // As in the running app: only then does a tab name the stream it holds.
    inside.journalAuthorityEnabled = true;
    await join(host, RED);
    const away = await join(host, RED);
    host.detachSocket(away);
    await swapSeats(store);
    inside.session.appendEvent(RECORD[60]!);
    await publish(host, store, RECORD[60]!);

    // It asks to go on from the last thing it holds: frames of the old side.
    const back = socket();
    await host.handleSessionJoin(
      back,
      RED,
      undefined,
      MATCH,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      generationOf(away),
    );
    expect(back.sent.join('\n')).toContain('"replacesStream":true');
    expect(changesOf(delivered(back))).toEqual(framesOf('watcher', 61));

    // One fresh start, not one at every return: it now names the new stream.
    host.detachSocket(back);
    const again = socket();
    await host.handleSessionJoin(
      again,
      RED,
      undefined,
      MATCH,
      delivered(back).at(-1)!.deliverySequence,
      REPLAY_FIDELITY_READER_MAX_VERSION,
      generationOf(back),
    );
    expect(again.sent.join('\n')).not.toContain('"replacesStream":true');
    expect(delivered(again)).toEqual([]);
  });
});

describe('a host who runs the battle without a side', () => {
  const UNSEEN = 'red-1';

  /** The match as it is right after `steps` recorded events. */
  async function led(steps: number) {
    const store = await storeWith(RECORD.slice(0, steps));
    await ledByWatcher(store);
    const host = await hostOf(store);
    const sockets = Object.fromEntries(
      await Promise.all(
        [...MEMBERS, MASTER].map(
          async (id) => [id, await join(host, id)] as const,
        ),
      ),
    );
    const reveal = (playerId: string, unitId = UNSEEN) =>
      orderFrom(host, playerId, `reveal-by-${playerId}-${unitId}`, {
        kind: 'RevealUnit',
        unitId,
        detail: 'identified',
      });
    return { store, host, sockets, reveal };
  }

  it('is sent the whole record, orders at their reveal', async () => {
    const { store, host, sockets } = await led(OPENING);
    const { session } = host as unknown as { session: InteractiveSession };
    for (const event of RECORD.slice(OPENING, END)) {
      session.appendEvent(event);
      await publish(host, store, event);
      for (const [id, each] of Object.entries(sockets))
        await host.handleDeliveryAck(id, heldBy(each) - 1);
    }
    const ids = (from: IRecordedSocket) =>
      new Set(delivered(from).map(({ event }) => event.id));
    const recorded = new Set(RECORD.slice(0, END).map(({ id }) => id));
    expect(ids(sockets[MASTER]!)).toEqual(recorded);
    expect(ids(await join(host, MASTER))).toEqual(recorded);
  });

  it('reveals a unit to the other side, and to nobody else', async () => {
    const { store, sockets, reveal } = await led(OPENING);
    const before = Object.fromEntries(
      Object.entries(sockets).map(([id, { sent }]) => [id, sent.length]),
    );
    const news = (id: string) => sockets[id]!.sent.slice(before[id]).join('\n');

    expect(await reveal(MASTER)).not.toContainEqual(
      expect.objectContaining({ kind: 'Error' }),
    );

    const recorded = (await store.getEvents(MATCH, 0)).at(-1)!;
    expect(recorded).toMatchObject({
      type: GameEventType.UnitRevealed,
      payload: { unitId: UNSEEN, detail: 'identified' },
    });
    expect(news(MASTER)).toContain(recorded.id);
    expect(news(BLUE)).toContain(UNSEEN);
    expect(news(BLUE)).toContain('Design of red-1');
    expect(news(BLUE)).toContain('"told":true');
    // How exact its condition is stays hidden, and so does its pilot.
    expect(news(BLUE)).not.toContain('Pilot of red-1');
    expect(news(RED)).toBe('');
    // Or its owner could learn of it from somebody who watches.
    expect(news(EYES)).toBe('');
  });

  it('is the only one who may reveal, and only a unit on the map', async () => {
    const { store, reveal } = await led(OPENING);
    const before = (await store.getEvents(MATCH, 0)).length;
    for (const refused of [
      await reveal(BLUE),
      await reveal(RED),
      await reveal(EYES),
      await reveal(MASTER, 'no-such-unit'),
    ])
      expect(refused).toEqual([expect.objectContaining({ kind: 'Error' })]);
    expect((await store.getEvents(MATCH, 0)).length).toBe(before);
  });

  it('may not reveal while playing on a side', async () => {
    const store = await storeWith(RECORD.slice(0, OPENING));
    const host = await hostOf(store);
    await join(host, BLUE);
    const refused = await orderFrom(host, BLUE, 'reveal-by-a-player', {
      kind: 'RevealUnit',
      unitId: UNSEEN,
      detail: 'exact',
    });
    expect(refused).toEqual([expect.objectContaining({ kind: 'Error' })]);
  });

  it('stays the host when the connection is lost', async () => {
    const { store, host, sockets } = await led(OPENING);
    host.detachSocket(sockets[MASTER]!);
    await new Promise((done) => setTimeout(done, 50));
    const meta = await store.getMatchMeta(MATCH);
    expect(meta.hostPlayerId).toBe(MASTER);
    expect(fogAccess(meta, { principalId: MASTER, role: 'player' })).toBe(
      'all',
    );
  });
});

describe('who gets which stream', () => {
  const access = (
    sideAssignments: readonly ISideAssignment[],
    role: IAuthorizedViewer['role'] = 'player',
    fogOfWar = true,
    { hostPlayerId = 'somebody', status = 'active' as MatchStatus } = {},
  ) =>
    fogAccess(
      {
        config: { mapRadius: 12, turnLimit: 12, fogOfWar },
        hostPlayerId,
        playerIds: [BLUE],
        status,
        seats: [],
        sideAssignments: [...sideAssignments],
      },
      { principalId: BLUE, role } as Pick<
        IAuthorizedViewer,
        'principalId' | 'role'
      >,
    );
  const plays = (side: ISideAssignment['side']): ISideAssignment => ({
    playerId: BLUE,
    side,
  });

  it.each([
    ['a player: their side', [plays('player')], 'player', GameSide.Player],
    ['the other side', [plays('opponent')], 'player', GameSide.Opponent],
    ['a third side', [plays('side-3')], 'player', GameSide.Third],
    [
      'a game master who plays: their side',
      [plays('player')],
      'gm',
      GameSide.Player,
    ],
    ['a game master who does not play: everything', [], 'gm', 'all'],
    ['somebody without a side: what watchers see', [], 'player', 'watcher'],
    [
      'somebody on both sides: everything',
      [plays('player'), plays('opponent')],
      'player',
      'all',
    ],
  ] as const)('%s', (_name, sides, role, expected) => {
    expect(access(sides, role)).toBe(expected);
    expect(access(sides, role, false)).toBe('all');
  });

  it('never shows a third side to somebody who holds two', () => {
    const seen = fogAccess(
      {
        config: { mapRadius: 12, turnLimit: 12, fogOfWar: true },
        hostPlayerId: 'somebody',
        playerIds: [BLUE],
        status: 'active',
        seats: [],
        sideAssignments: [plays('player'), plays('opponent')],
        unitBootstrap: (['player', 'opponent', 'side-3'] as const).map(
          (side) => ({ unitId: side, unitRef: side, side }),
        ),
      },
      { principalId: BLUE, role: 'player' },
    );
    expect(seen).toBe('watcher');
  });

  it('shows no side to anybody in the lobby, where seats change hands', () => {
    expect(access([plays('player')], 'player', true, { status: 'lobby' })).toBe(
      'watcher',
    );
  });

  it('shows a host without a seat nothing before the launch either', () => {
    expect(
      access([], 'player', true, { hostPlayerId: BLUE, status: 'lobby' }),
    ).toBe('watcher');
  });

  it('takes a host who does not play for the game master', () => {
    const host = { hostPlayerId: BLUE };
    expect(access([], 'player', true, host)).toBe('all');
    expect(access([plays('player')], 'player', true, host)).toBe(
      GameSide.Player,
    );
  });
});

it('lists for each of three players the units of their own side', () => {
  const players = { player: BLUE, opponent: RED, 'side-3': EYES } as const;
  const sides = ['player', 'opponent', 'side-3'] as const;
  const meta = {
    matchId: MATCH,
    hostPlayerId: 'somebody',
    status: 'active',
    config: { mapRadius: 12, turnLimit: 12, fogOfWar: true },
    seats: [],
    sideAssignments: sides.map((side) => ({ playerId: players[side], side })),
    unitBootstrap: sides.map((side) => ({ unitId: `unit of ${side}`, side })),
  } as unknown as IMatchMeta;
  const listed = (playerId: string) =>
    matchMetaFor(meta, playerId).unitBootstrap?.map(({ unitId }) => unitId);
  for (const side of sides)
    expect(listed(players[side])).toEqual([`unit of ${side}`]);
  expect(listed('a stranger')).toEqual([]);
});
