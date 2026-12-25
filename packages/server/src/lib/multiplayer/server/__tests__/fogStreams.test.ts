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
import type { IFogFramePayload } from '@/types/gameplay/FogView';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { InteractiveSession } from '@/engine/InteractiveSession';
import {
  deviceView,
  fogBattle,
  framesFor,
  newFold,
} from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import { buildMirrorSessionGated } from '@/lib/multiplayer/mirrorMatchSession';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  GameEventType,
  GameSide,
  type IGameCreatedPayload,
} from '@/types/gameplay';
import { FOG_FRAME_TYPE, type FogAudience } from '@/types/gameplay/FogView';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import { fogAccess } from '../fogFrames';
import { matchMetaFor } from '../fogMatchMeta';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { MAX_BUFFERED_BYTES } from '../ServerMatchBroadcaster';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';

const MATCH = 'fog-match';
const BLUE = 'blue-player';
const RED = 'red-player';
const EYES = 'watching-player';
const NOW = '2026-12-24T00:00:00.000Z';

const AUDIENCE_OF: Readonly<Record<string, FogAudience>> = {
  [BLUE]: GameSide.Player,
  [RED]: GameSide.Opponent,
  [EYES]: 'watcher',
};
const MEMBERS = Object.keys(AUDIENCE_OF);

/** The recording as a match with hidden information would hold it. */
const RECORD: readonly IGameEvent[] = fogBattle().map((event) => {
  const {
    aiDraws: _ai,
    diceDraws: _dice,
    localBatchSize: _batch,
    ...payload
  } = event.payload as unknown as Record<string, unknown>;
  if (event.type === GameEventType.GameCreated)
    payload.config = { ...(payload.config as object), fogOfWar: true };
  return {
    ...event,
    gameId: MATCH,
    payload: payload as unknown as IGameEvent['payload'],
  };
});
const END = RECORD.findIndex(({ type }) => type === GameEventType.GameEnded);
/** The host starts from the opening; the rest arrives while it runs. */
const OPENING = 2;

interface IRecordedSocket extends IMatchSocket {
  readonly sent: string[];
}

function socket(): IRecordedSocket {
  const sent: string[] = [];
  return {
    sent,
    readyState: 1,
    send: (data: string) => void sent.push(data),
    close: () => undefined,
  } as unknown as IRecordedSocket;
}

interface IDelivered {
  readonly deliverySequence: number;
  readonly event: IGameEvent;
}

/** Every event a socket got, live or replayed, with its delivery number. */
function delivered({ sent }: IRecordedSocket): readonly IDelivered[] {
  return sent.flatMap((text) => {
    const message = JSON.parse(text) as IServerMessage;
    if (message.kind === 'Event')
      return [
        {
          deliverySequence: message.deliverySequence ?? -1,
          event: message.event as IGameEvent,
        },
      ];
    if (message.kind !== 'ReplayChunk') return [];
    return message.events.map((event, index) => ({
      deliverySequence: message.deliverySequences?.[index] ?? -1,
      event: event as IGameEvent,
    }));
  });
}

async function storeWith(
  events: readonly IGameEvent[],
  status: MatchStatus = 'active',
): Promise<InMemoryMatchStore> {
  const store = new InMemoryMatchStore({ quiet: true });
  const occupants: Readonly<Record<string, string>> = {
    'alpha-1': BLUE,
    'bravo-1': RED,
  };
  await store.createMatch({
    matchId: MATCH,
    hostPlayerId: BLUE,
    playerIds: [BLUE, RED],
    sideAssignments: [
      { playerId: BLUE, side: 'player' },
      { playerId: RED, side: 'opponent' },
    ],
    status,
    createdAt: NOW,
    updatedAt: NOW,
    config: { mapRadius: 12, turnLimit: 12, fogOfWar: true },
    layout: '1v1',
    seats: addSpectatorSeat(
      defaultSeats('1v1').map((seat) => {
        const playerId = occupants[seat.slotId];
        return playerId
          ? { ...seat, occupant: { playerId, displayName: playerId } }
          : seat;
      }),
      { playerId: EYES, displayName: EYES },
    ),
  });
  for (const event of events) await store.appendEvent(MATCH, event);
  return store;
}

async function hostOf(store: InMemoryMatchStore): Promise<ServerMatchHost> {
  const events = await store.getEvents(MATCH, 0);
  return ServerMatchHost.recover(
    MATCH,
    store,
    InteractiveSession.fromSession(
      hydrateGameSessionFromEvents(MATCH, events),
      () => 1,
    ),
  );
}

async function join(
  host: ServerMatchHost,
  playerId: string,
): Promise<IRecordedSocket> {
  const joining = socket();
  host.attachSocket(joining, playerId);
  await host.handleSessionJoin(
    joining,
    playerId,
    undefined,
    MATCH,
    undefined,
    REPLAY_FIDELITY_READER_MAX_VERSION,
  );
  return joining;
}

/** Records `event` and publishes it as the running match does. */
async function publish(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
  event: IGameEvent,
): Promise<void> {
  await store.appendEvent(MATCH, event);
  await (
    host as unknown as {
      broadcastEvent(message: IServerMessage): Promise<void>;
    }
  ).broadcastEvent({ kind: 'Event', matchId: MATCH, ts: NOW, event });
}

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
      await host.handleDeliveryAck(id, delivered(sockets[id]!).length - 1);
  }
  return { store, host, sockets, marks };
}

const frameOf = ({ event }: IDelivered): IFogFramePayload =>
  event.payload as unknown as IFogFramePayload;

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
      for (const share of [0.2, 0.5, 0.8]) {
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
          await host.handleDeliveryAck(id, delivered(slow).length - 1);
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
    expect(mirror.session.currentState).toEqual(view.state);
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
  const blueFrames = (until: number) =>
    framesFor(GameSide.Player, RECORD.slice(0, until)).flatMap((frame) =>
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
    expect(changesOf(got)).toEqual(blueFrames(OPENING + 2));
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
    expect(changesOf(kept(eyes))).toEqual(blueFrames(21));

    // The same after they come back, by the number they last held.
    const back = delivered(await join(host, EYES));
    expect(changesOf(back)).toEqual(blueFrames(21));
  });
});

describe('a host who runs the battle without a side', () => {
  const MASTER = 'game-master';
  const UNSEEN = 'red-1';

  /** The match as it is right after `steps` recorded events. */
  async function led(steps: number) {
    const store = await storeWith(RECORD.slice(0, steps));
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
        [...MEMBERS, MASTER].map(
          async (id) => [id, await join(host, id)] as const,
        ),
      ),
    );
    const reveal = (playerId: string, unitId = UNSEEN) =>
      host.handleIntent(
        {
          kind: 'Intent',
          matchId: MATCH,
          ts: NOW,
          playerId,
          intentId: `reveal-by-${playerId}-${unitId}`,
          intent: { kind: 'RevealUnit', unitId, detail: 'identified' },
        },
        playerId,
        playerId,
      );
    return { store, host, sockets, reveal };
  }

  it('is sent the whole record, orders at their reveal', async () => {
    const { store, host, sockets } = await led(OPENING);
    const { session } = host as unknown as { session: InteractiveSession };
    for (const event of RECORD.slice(OPENING, END)) {
      session.appendEvent(event);
      await publish(host, store, event);
      for (const [id, { sent }] of Object.entries(sockets))
        await host.handleDeliveryAck(
          id,
          delivered({ sent } as never).length - 1,
        );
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
    const refused = await host.handleIntent(
      {
        kind: 'Intent',
        matchId: MATCH,
        ts: NOW,
        playerId: BLUE,
        intentId: 'reveal-by-a-player',
        intent: { kind: 'RevealUnit', unitId: UNSEEN, detail: 'exact' },
      },
      BLUE,
      BLUE,
    );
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
