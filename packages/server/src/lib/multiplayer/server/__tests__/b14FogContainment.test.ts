/**
 * What the combat host lets out of a match with hidden information.
 *
 * Members are served their side's frames. A configuration that is unknown or
 * unreadable says nothing about what is hidden, so no byte of the record is
 * sent. The channel between two devices has no frames and stays closed.
 * Membership is verified first.
 */

import type {
  IEventMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { connect, type IClientWebSocket } from '@/lib/multiplayer/client';
import {
  hidesInformation,
  peerChannelRefusal,
  recordIsClosed,
  refuseFogSocket,
  socketRefusal,
} from '@/lib/multiplayer/server/fogMatchAdmission';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { MATCH_WIRE_PUBLICATION_BOUNDARY } from '@/lib/multiplayer/server/projection/ViewerPublicationBoundary';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  Facing,
  MovementType,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { FOG_FRAME_TYPE } from '@/types/gameplay/FogView';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats, type IMatchSeat } from '@/types/multiplayer/Lobby';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { recordOnHost } from './viewerHead.test-helpers';

function sealedDeclaration(
  type: GameEventType.MovementDeclared | GameEventType.AttackDeclared,
  unitId: string,
  sequence: number,
): IGameEvent {
  const movement = type === GameEventType.MovementDeclared;
  return {
    id: `evt-sealed-${type}-${unitId}-${sequence}`,
    gameId: 'match-spectator',
    sequence,
    timestamp: '2026-05-01T00:00:00.000Z',
    type,
    turn: 1,
    phase: movement ? GamePhase.Movement : GamePhase.WeaponAttack,
    actorId: unitId,
    visibility: 'actor-only',
    payload: movement
      ? {
          unitId,
          from: { q: 0, r: 0 },
          to: { q: 11, r: -4 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpUsed: 3,
          heatGenerated: 1,
        }
      : {
          attackerId: unitId,
          targetId: 'opp-0',
          weapons: ['sealed-weapon-mark'],
          toHitNumber: 8,
          modifiers: [],
        },
  } as IGameEvent;
}

function replayedIds(socket: { sent: IRecordedSend[] }): string[] {
  return socket.sent.flatMap((row) =>
    row.parsed.kind === 'ReplayChunk'
      ? (row.parsed.events as readonly { readonly id?: string }[]).map(
          (event) => event.id ?? '',
        )
      : [],
  );
}

/** A real multiplayer client over a scripted socket. */
function scriptedClientSocket() {
  const sockets: (IClientWebSocket & {
    inject(message: unknown): void;
    fireOpen(): void;
  })[] = [];
  const factory = (): IClientWebSocket => {
    const socket: IClientWebSocket & {
      inject(message: unknown): void;
      fireOpen(): void;
    } = {
      readyState: 1,
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send() {},
      close() {
        socket.readyState = 3;
        socket.onclose?.({});
      },
      inject(message: unknown) {
        socket.onmessage?.({ data: JSON.stringify(message) });
      },
      fireOpen() {
        socket.onopen?.({});
      },
    };
    sockets.push(socket);
    return socket;
  };
  return { factory, sockets };
}

interface IRecordedSend {
  parsed: IServerMessage;
}

function makeSocket(): IMatchSocket & {
  sent: IRecordedSend[];
  closes: unknown[][];
} {
  const sent: IRecordedSend[] = [];
  let closed = false;
  const closes: unknown[][] = [];
  return {
    send(data: string) {
      sent.push({ parsed: JSON.parse(data) as IServerMessage });
    },
    close(...args: unknown[]) {
      if (closed) return;
      closes.push(args);
      closed = true;
    },
    get readyState() {
      return closed ? 3 : 1;
    },
    sent,
    closes,
  } as IMatchSocket & { sent: IRecordedSend[]; closes: unknown[][] };
}

function makeUnit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

function publicPhaseEvent(sequence: number): IGameEvent {
  return {
    id: `evt-phase-${sequence}`,
    gameId: 'match-spectator',
    sequence,
    timestamp: '2026-05-01T00:00:00.000Z',
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Movement,
    visibility: 'public',
    payload: {
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    },
  } as IGameEvent;
}

/**
 * Build an `active` host whose seat roster has a spectator appended.
 */
async function makeHostWithSpectator(fogOfWar: boolean) {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = 'match-spectator';
  const now = '2026-05-01T00:00:00.000Z';
  let seats: IMatchSeat[] = defaultSeats('1v1');
  seats = seats.map((s, i) =>
    i === 0
      ? { ...s, occupant: { playerId: 'pid_host', displayName: 'Host' } }
      : { ...s, occupant: { playerId: 'pid_opp', displayName: 'Opp' } },
  );
  seats = addSpectatorSeat(seats, {
    playerId: 'pid_watcher',
    displayName: 'Watcher',
  });
  await store.createMatch({
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_opp'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_opp', side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 25, turnLimit: 5, fogOfWar },
    layout: '1v1',
    seats,
  });
  const host = ServerMatchHost.create(matchId, store, {
    mapRadius: 25,
    turnLimit: 5,
    random: new SeededRandom(1),
    grid: createMinimalGrid(25),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [
      makeUnit('player-scout', GameSide.Player),
      ...Array.from({ length: 4 }, (_, i) =>
        makeUnit(`opp-${i}`, GameSide.Opponent),
      ),
    ],
  });
  await Promise.resolve();
  await Promise.resolve();
  return { host, store, matchId };
}

function broadcast(host: ServerMatchHost, event: IGameEvent): Promise<void> {
  const fn = (
    host as unknown as {
      broadcastEvent(message: IEventMessage): Promise<void>;
    }
  ).broadcastEvent.bind(host);
  return fn({
    kind: 'Event',
    matchId: 'match-spectator',
    ts: '2026-05-01T00:00:00.000Z',
    event,
  });
}

/** The events a socket was sent, live or replayed. */
function eventsSent(socket: { sent: IRecordedSend[] }): IGameEvent[] {
  return socket.sent.flatMap(({ parsed }) =>
    parsed.kind === 'ReplayChunk'
      ? (parsed.events as readonly IGameEvent[])
      : parsed.kind === 'Event'
        ? [parsed.event as IGameEvent]
        : [],
  );
}

/** The stored match loses its configuration, so nobody knows what it hides. */
function loseConfig(store: InMemoryMatchStore): void {
  const original = store.getMatchMeta.bind(store);
  jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => ({
    ...(await original(id)),
    config: undefined as never,
  }));
}

/**
 * Design and pilot of the side a member does not play. The units start in
 * sight of each other, so their ids travel as unidentified contacts.
 */
const HOST_UNITS = /player-scout-pilot|"(name|unitRef)":"player-scout"/;
const OPP_UNITS = /opp-\d-pilot|"(name|unitRef)":"opp-/;
const OTHER_SIDE: Readonly<Record<string, readonly RegExp[]>> = {
  pid_host: [OPP_UNITS],
  pid_opp: [HOST_UNITS],
  pid_watcher: [HOST_UNITS, OPP_UNITS],
};

/** Frames only, and nothing of a unit the member has not found. */
function expectOwnFrames(
  socket: { sent: IRecordedSend[]; closes: unknown[][] },
  player: string,
): void {
  const events = eventsSent(socket);
  expect(events.length).toBeGreaterThan(0);
  expect(new Set(events.map((event) => event.type as string))).toEqual(
    new Set([FOG_FRAME_TYPE]),
  );
  const wire = JSON.stringify(socket.sent);
  for (const secret of OTHER_SIDE[player]!) expect(wire).not.toMatch(secret);
  // The same words do arrive for the side that owns them.
  if (player === 'pid_host') expect(wire).toMatch(HOST_UNITS);
  if (player === 'pid_opp') expect(wire).toMatch(OPP_UNITS);
  expect(socket.closes).toEqual([]);
}

describe('fog containment at the combat host', () => {
  it('legacy stale peer metadata cannot reveal fog policy to a non-member', async () => {
    const { host } = await makeHostWithSpectator(true);
    const channel = {
      broadcastReplayStream: jest.fn(),
      broadcastRejection: jest.fn(),
      broadcastReconnectReject: jest.fn(),
    };
    await host.handleReconnectRequest(
      {
        matchId: 'match-spectator',
        lastLocalSeq: -1,
        authorPeerId: 'stranger',
      } as never,
      channel as never,
      {
        getMatchMetadata: async () => ({
          hostPeerId: 'pid_host',
          guestPeerId: 'stranger',
        }),
      } as never,
    );
    expect(
      JSON.stringify(channel.broadcastReconnectReject.mock.calls),
    ).not.toContain('fog-projection');
    expect(channel.broadcastReplayStream).not.toHaveBeenCalled();
  });
  it('detaches and closes even if terminal refusal send fails', async () => {
    const { host, store } = await makeHostWithSpectator(true);
    loseConfig(store);
    const sock = makeSocket();
    host.attachSocket(sock, 'pid_host');
    const send = jest.spyOn(sock, 'send').mockImplementation(() => {
      throw Error('closed write');
    });
    await expect(
      broadcast(host, publicPhaseEvent(55)),
    ).resolves.toBeUndefined();
    expect(sock.closes).toEqual([[1008, 'fog-projection-unavailable']]);
    await broadcast(host, publicPhaseEvent(56));
    expect(send).toHaveBeenCalledTimes(1);
  });
  afterEach(() => jest.restoreAllMocks());
  it.each(['pid_host', 'pid_opp', 'pid_watcher'])(
    'admits %s to a fog match and sends only what that member may know',
    async (player) => {
      const { host } = await makeHostWithSpectator(true);
      const sock = makeSocket();
      expect(await host.admitSocket(sock, player)).not.toBeNull();
      await host.handleSessionJoin(
        sock,
        player,
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expectOwnFrames(sock, player);
    },
  );
  it('sends two players of one side the same frames', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(true);
    await store.updateMatchMeta(matchId, {
      sideAssignments: [
        { playerId: 'pid_host', side: 'player' },
        { playerId: 'pid_opp', side: 'player' },
      ],
    } as never);
    const seen: IGameEvent[][] = [];
    for (const id of ['pid_host', 'pid_opp']) {
      const sock = makeSocket();
      expect(await host.admitSocket(sock, id)).not.toBeNull();
      await host.sendReplay(sock, 0, id);
      expectOwnFrames(sock, 'pid_host');
      seen.push(eventsSent(sock));
    }
    expect(seen[1]).toEqual(seen[0]);
  });
  it('classifies an unreadable live config as infrastructure: 1011, no delivery', async () => {
    const { host, store } = await makeHostWithSpectator(false);
    const sock = makeSocket();
    host.attachSocket(sock, 'pid_host');
    const original = store.getMatchMeta.bind(store);
    let calls = 0;
    jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => {
      calls += 1;
      // The publication config read fails; membership reads still succeed.
      if (calls === 1) throw new Error('private-config-secret');
      return original(id);
    });
    await broadcast(host, publicPhaseEvent(55));
    expect(sock.sent.map((s) => s.parsed)).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INTERNAL_ERROR',
        reason: 'match configuration unavailable',
      }),
    ]);
    expect(JSON.stringify(sock.sent)).not.toMatch(/private-config|fog/);
    expect(sock.closes).toEqual([[1011, 'match configuration unavailable']]);
  });
  it('refuses a readable but unknown config with the fog policy (1008)', async () => {
    const { host, store } = await makeHostWithSpectator(false);
    const original = store.getMatchMeta.bind(store);
    jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => ({
      ...(await original(id)),
      config: undefined as never,
    }));
    const admitted = makeSocket();
    expect(await host.admitSocket(admitted, 'pid_host')).toBeNull();
    expect(admitted.closes).toEqual([[1008, 'fog-projection-unavailable']]);
    const live = makeSocket();
    host.attachSocket(live, 'pid_opp');
    await broadcast(host, publicPhaseEvent(58));
    expect(live.closes).toEqual([[1008, 'fog-projection-unavailable']]);
  });
  it('classifies an unreadable config after membership at admission as 1011', async () => {
    // Count the reads of a successful admission; its last read is the config.
    const probe = await makeHostWithSpectator(false);
    const probeRead = probe.store.getMatchMeta.bind(probe.store);
    let reads = 0;
    jest.spyOn(probe.store, 'getMatchMeta').mockImplementation(async (id) => {
      reads += 1;
      return probeRead(id);
    });
    expect(
      await probe.host.admitSocket(makeSocket(), 'pid_host'),
    ).not.toBeNull();
    const { host, store } = await makeHostWithSpectator(true);
    const original = store.getMatchMeta.bind(store);
    let calls = 0;
    jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => {
      calls += 1;
      if (calls >= reads) throw new Error('private-config-secret');
      return original(id);
    });
    const sock = makeSocket();
    expect(await host.admitSocket(sock, 'pid_host')).toBeNull();
    expect(sock.sent.map((s) => s.parsed.kind)).toEqual(['Error']);
    expect(sock.closes).toEqual([[1011, 'match configuration unavailable']]);
    expect(JSON.stringify(sock.sent)).not.toMatch(/private-config|fog/);
  });
  it('answers an unreadable legacy reconnect config generically without replay', async () => {
    const { host, store } = await makeHostWithSpectator(true);
    // Only the config read fails; the member's durable seat still resolves.
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValueOnce(new Error('private-config-secret'));
    const channel = {
      broadcastReplayStream: jest.fn(),
      broadcastRejection: jest.fn(),
      broadcastReconnectReject: jest.fn(),
    };
    await host.handleReconnectRequest(
      {
        matchId: 'match-spectator',
        lastLocalSeq: -1,
        authorPeerId: 'pid_opp',
      } as never,
      channel as never,
      {
        getMatchMetadata: async () => ({
          hostPeerId: 'pid_host',
          guestPeerId: 'pid_opp',
        }),
      } as never,
    );
    expect(channel.broadcastReplayStream).not.toHaveBeenCalled();
    expect(channel.broadcastReconnectReject.mock.calls).toEqual([
      [{ matchId: 'match-spectator', reason: 'Match in progress' }],
    ]);
  });
  it('says which matches hide information, and who is refused for it', async () => {
    const meta = (config: unknown) => ({
      getMatchMeta: async () => ({ config }) as never,
    });
    const down = {
      getMatchMeta: async () => {
        throw new Error('down');
      },
    };
    const rows = [
      [{ fogOfWar: false }, false, false, false],
      [{}, false, false, false],
      [{ fogOfWar: true }, true, false, 'policy'],
      [undefined, true, 'policy', 'policy'],
    ] as const;
    for (const [config, hides, socket, peer] of rows) {
      expect(hidesInformation(config as never)).toBe(hides);
      await expect(socketRefusal(meta(config), 'm')).resolves.toBe(socket);
      await expect(peerChannelRefusal(meta(config), 'm')).resolves.toBe(peer);
    }
    await expect(socketRefusal(down, 'm')).resolves.toBe('unavailable');
    await expect(peerChannelRefusal(down, 'm')).resolves.toBe('unavailable');
    // The full record opens only when the battle is over.
    const fog = { mapRadius: 4, turnLimit: 5, fogOfWar: true };
    expect(recordIsClosed({ config: fog, status: 'lobby' })).toBe(true);
    expect(recordIsClosed({ config: fog, status: 'active' })).toBe(true);
    expect(recordIsClosed({ config: fog, status: 'completed' })).toBe(false);
    expect(
      recordIsClosed({ config: undefined as never, status: 'completed' }),
    ).toBe(true);
    expect(recordIsClosed(undefined)).toBe(true);
  });
  it('lets the client retry an unreadable config but not a policy refusal', () => {
    jest.useFakeTimers();
    try {
      const outcome = (['unavailable', 'policy'] as const).map((refusal) => {
        const server = makeSocket();
        refuseFogSocket(server, 'm1', refusal);
        const scripted = scriptedClientSocket();
        const reconnects: unknown[] = [];
        const client = connect(
          'ws://localhost/x',
          'm1',
          { playerId: 'pid_opp', token: 'tok' },
          { socketFactory: scripted.factory, reconnect: true },
        );
        client.on('reconnect', (info) => reconnects.push(info));
        scripted.sockets[0].fireOpen();
        for (const row of server.sent) scripted.sockets[0].inject(row.parsed);
        if (server.closes.length > 0) scripted.sockets[0].close();
        const result = {
          refusal,
          kinds: server.sent.map((row) => row.parsed.kind),
          close: server.closes,
          reconnects: reconnects.length,
        };
        client.close();
        return result;
      });
      expect(outcome).toEqual([
        {
          refusal: 'unavailable',
          kinds: ['Error'],
          close: [[1011, 'match configuration unavailable']],
          reconnects: 1,
        },
        {
          refusal: 'policy',
          kinds: ['Close'],
          close: [[1008, 'fog-projection-unavailable']],
          reconnects: 0,
        },
      ]);
    } finally {
      jest.useRealTimers();
    }
  });
  it('CF-S-2: an unreadable live config withholds nothing the actor gets back on resume', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const actor = makeSocket();
    const other = makeSocket();
    host.attachSocket(actor, 'pid_opp');
    host.attachSocket(other, 'pid_host');
    const declaration = sealedDeclaration(
      GameEventType.MovementDeclared,
      'opp-0',
      60,
    );
    await store.appendEvent(matchId, declaration);
    recordOnHost(host, declaration);
    const original = store.getMatchMeta.bind(store);
    let calls = 0;
    const read = jest
      .spyOn(store, 'getMatchMeta')
      .mockImplementation(async (id) => {
        calls += 1;
        // The publication config read fails; membership reads succeed.
        if (calls === 1) throw new Error('private-config-secret');
        return original(id);
      });
    await broadcast(host, declaration);
    for (const socket of [actor, other]) {
      expect(socket.sent.map((row) => row.parsed.kind)).toEqual(['Error']);
      expect(socket.closes).toEqual([
        [1011, 'match configuration unavailable'],
      ]);
      expect(JSON.stringify(socket.sent)).not.toMatch(
        /evt-sealed|private-config|fog/,
      );
    }
    read.mockRestore();
    // The client reconnects; nothing was numbered, so the resume replays it.
    const resumed = makeSocket();
    await host.sendReplay(resumed, 0, 'pid_opp');
    expect(replayedIds(resumed)).toContain(declaration.id);
    const opponent = makeSocket();
    await host.sendReplay(opponent, 0, 'pid_host');
    expect(replayedIds(opponent)).not.toContain(declaration.id);
    expect(opponent.sent.map((row) => row.parsed.kind)).toContain('ReplayEnd');
  });
  it('CF-S-3: nobody but its owner is told of a sealed declaration', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(true);
    const declaration = sealedDeclaration(
      GameEventType.AttackDeclared,
      'player-scout',
      host.highestSeq() + 1,
    );
    await store.appendEvent(matchId, declaration);
    recordOnHost(host, declaration);
    for (const viewer of ['pid_host', 'pid_opp', 'pid_watcher']) {
      const live = makeSocket();
      host.attachSocket(live, viewer);
      await broadcast(host, declaration);
      const replay = makeSocket();
      await host.sendReplay(replay, 0, viewer);
      for (const socket of [live, replay]) {
        const wire = JSON.stringify(socket.sent);
        expect(wire).not.toContain('evt-sealed');
        // The owner is told: the same words would show a leak to the others.
        if (viewer === 'pid_host') expect(wire).toContain('sealed-weapon-mark');
        else expect(wire).not.toMatch(/sealed-weapon-mark|player-scout-pilot/);
      }
    }
  });
  const unknownOrUnreadable = [
    ['join', 'unknown'],
    ['replay', 'unknown'],
    ['raw', 'unknown'],
    ['raw', 'unreadable'],
  ] as const;
  it.each(unknownOrUnreadable)(
    'refuses %s on an %s config before any event read',
    async (mode, config) => {
      // 'raw' is sendReplay without a player (CF-S-9).
      const { host, store } = await makeHostWithSpectator(true);
      if (config === 'unknown') loseConfig(store);
      else
        jest
          .spyOn(store, 'getMatchMeta')
          .mockRejectedValue(new Error('private-config-secret'));
      const reads = jest.spyOn(store, 'getEvents');
      const socket = makeSocket();
      host.attachSocket(socket, 'pid_host');
      if (mode === 'join')
        await host.handleSessionJoin(
          socket,
          'pid_host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      else
        await host.sendReplay(
          socket,
          0,
          mode === 'raw' ? undefined : 'pid_host',
        );
      expect(socket.closes).toEqual([
        config === 'unknown'
          ? [1008, 'fog-projection-unavailable']
          : [1011, 'match configuration unavailable'],
      ]);
      expect(socket.sent).toHaveLength(1);
      expect(eventsSent(socket)).toEqual([]);
      expect(reads).not.toHaveBeenCalled();
    },
  );
  it('gives a non-member generic auth, physically closes 1008', async () => {
    const { host } = await makeHostWithSpectator(true);
    const sock = makeSocket();
    await host.admitSocket(sock, 'stranger');
    expect(JSON.stringify(sock.sent)).not.toContain(
      'fog-projection-unavailable',
    );
    expect(sock.closes[0][0]).toBe(1008);
    expect(
      sock.sent.every(
        (s) => s.parsed.kind === 'Close' || s.parsed.kind === 'Error',
      ),
    ).toBe(true);
  });
  it.each(['join', 'replay'])(
    '%s refuses a non-member generically before fog policy',
    async (mode) => {
      // Membership precedes policy on the join/replay entrance (review F1/R10).
      const { host } = await makeHostWithSpectator(true);
      const sock = makeSocket();
      if (mode === 'join')
        await host.handleSessionJoin(
          sock,
          'stranger',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      else await host.sendReplay(sock, 0, 'stranger');
      expect(sock.sent.map((s) => s.parsed.kind)).toEqual(['Close']);
      expect(
        (sock.sent[0].parsed as unknown as { reason: string }).reason,
      ).toBe('not an active member of this match');
      expect(sock.closes).toEqual([
        [1008, 'not an active member of this match'],
      ]);
      expect(JSON.stringify(sock.sent)).not.toMatch(/fog-projection/);
    },
  );
  it('closes a join publication-guard failure terminally: one Close, 1011, detached', async () => {
    // sendJoinGuardError: typed Close INTERNAL_ERROR + WS 1011 (review F2/R2).
    const { host } = await makeHostWithSpectator(false);
    const guard = jest
      .spyOn(MATCH_WIRE_PUBLICATION_BOUNDARY, 'guardReplayFrames')
      .mockReturnValue({
        kind: 'failure',
        error: { message: 'guard-internal-detail' },
      } as never);
    try {
      const sock = makeSocket();
      host.attachSocket(sock, 'pid_host');
      await host.handleSessionJoin(
        sock,
        'pid_host',
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expect(sock.sent.map((s) => s.parsed.kind)).toEqual(['Close']);
      expect(sock.sent[0].parsed).toMatchObject({
        code: 'INTERNAL_ERROR',
        reason: 'viewer projection unavailable',
      });
      expect(sock.closes).toEqual([[1011, 'viewer projection unavailable']]);
      expect(JSON.stringify(sock.sent)).not.toContain('guard-internal-detail');
      await broadcast(host, publicPhaseEvent(58));
      expect(sock.sent).toHaveLength(1);
    } finally {
      guard.mockRestore();
    }
  });
  it('closes a viewer whose copy of a live event cannot be made, and only that one', async () => {
    const { host } = await makeHostWithSpectator(false);
    const real = MATCH_WIRE_PUBLICATION_BOUNDARY.guardLiveEvent.bind(
      MATCH_WIRE_PUBLICATION_BOUNDARY,
    );
    const guard = jest
      .spyOn(MATCH_WIRE_PUBLICATION_BOUNDARY, 'guardLiveEvent')
      .mockImplementation((viewer, message, context) =>
        guard.mock.calls.length === 1
          ? ({
              kind: 'failure',
              error: { message: 'guard-internal-detail' },
            } as never)
          : real(viewer, message, context),
      );
    try {
      const broken = makeSocket();
      const healthy = makeSocket();
      host.attachSocket(broken, 'pid_host');
      host.attachSocket(healthy, 'pid_opp');
      await broadcast(host, publicPhaseEvent(58));
      expect(broken.sent.map((s) => s.parsed.kind)).toEqual(['Close']);
      expect(broken.closes).toEqual([[1011, 'viewer projection unavailable']]);
      expect(JSON.stringify(broken.sent)).not.toContain(
        'guard-internal-detail',
      );
      await broadcast(host, publicPhaseEvent(59));
      expect(broken.sent).toHaveLength(1);
      expect(healthy.closes).toEqual([]);
      const got = healthy.sent.filter((s) => s.parsed.kind === 'Event');
      expect(got).toHaveLength(2);
    } finally {
      guard.mockRestore();
    }
  });
  it.each(['join', 'replay'])(
    'serves fog %s frames to an attached socket',
    async (mode) => {
      const { host } = await makeHostWithSpectator(true);
      const sock = makeSocket();
      host.attachSocket(sock, 'pid_host');
      if (mode === 'join')
        await host.handleSessionJoin(
          sock,
          'pid_host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      else await host.sendReplay(sock, 0, 'pid_host');
      expectOwnFrames(sock, 'pid_host');
    },
  );
  it.each(['join', 'replay'])(
    'detaches a refused %s socket server-side even before transport close',
    async (mode) => {
      const { host, store } = await makeHostWithSpectator(true);
      loseConfig(store);
      const sock = makeSocket();
      // A transport whose close has not completed still reports OPEN.
      Object.defineProperty(sock, 'readyState', { get: () => 1 });
      host.attachSocket(sock, 'pid_host');
      if (mode === 'join')
        await host.handleSessionJoin(
          sock,
          'pid_host',
          undefined,
          undefined,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      else await host.sendReplay(sock, 0, 'pid_host');
      expect(sock.sent.map((s) => s.parsed.kind)).toEqual(['Close']);
      await broadcast(host, publicPhaseEvent(57));
      expect(sock.sent).toHaveLength(1);
    },
  );
  it('stops a pre-existing live socket and detaches it', async () => {
    const { host, store } = await makeHostWithSpectator(true);
    loseConfig(store);
    const sock = makeSocket();
    host.attachSocket(sock, 'pid_host');
    await broadcast(host, publicPhaseEvent(55));
    expect(sock.sent.map((s) => s.parsed.kind)).toEqual(['Close']);
    expect(sock.closes).toEqual([[1008, 'fog-projection-unavailable']]);
    await broadcast(host, publicPhaseEvent(56));
    expect(sock.sent).toHaveLength(1);
  });
  it('keeps the peer-to-peer reconnect channel closed before replay', async () => {
    const { host } = await makeHostWithSpectator(true);
    const channel = {
      broadcastReplayStream: jest.fn(),
      broadcastRejection: jest.fn(),
      broadcastReconnectReject: jest.fn(),
    };
    await host.handleReconnectRequest(
      {
        matchId: 'match-spectator',
        lastLocalSeq: -1,
        authorPeerId: 'pid_opp',
      } as never,
      channel as never,
      {
        getMatchMetadata: async () => ({
          hostPeerId: 'pid_host',
          guestPeerId: 'pid_opp',
        }),
      } as never,
    );
    expect(channel.broadcastReplayStream).not.toHaveBeenCalled();
    // A durable current member gets the fixed fog reason (review F3/R1).
    expect(channel.broadcastReconnectReject.mock.calls).toEqual([
      [{ matchId: 'match-spectator', reason: 'fog-projection-unavailable' }],
    ]);
  });
  it('closes join membership infrastructure failure with 1011 and no fog details', async () => {
    const { host, store } = await makeHostWithSpectator(true);
    const sock = makeSocket();
    jest
      .spyOn(store, 'getMatchMeta')
      .mockRejectedValue(new Error('private-config-secret'));
    await host.handleSessionJoin(
      sock,
      'pid_host',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(sock.closes).toEqual([
      [1011, 'membership verification unavailable'],
    ]);
    expect(JSON.stringify(sock.sent)).not.toMatch(
      /private-config|fog-projection/,
    );
  });
  it('fog-off projection metadata absent does not become a policy refusal', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    await store.updateMatchMeta(matchId, { seats: undefined });
    const sock = makeSocket();
    expect(await host.admitSocket(sock, 'pid_host')).not.toBeNull();
    await host.handleSessionJoin(
      sock,
      'pid_host',
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(JSON.stringify(sock.sent)).not.toContain(
      'fog-projection-unavailable',
    );
    // Otherwise-authorized reads stay functional (review F9).
    expect(sock.sent.some((s) => s.parsed.kind === 'ReplayEnd')).toBe(true);
    expect(sock.closes).toEqual([]);
  });
  it('preserves fog-off admission/replay for players and non-playing GM', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    await store.updateMatchMeta(matchId, {
      hostPlayerId: 'pid_gm',
      playerIds: ['pid_host', 'pid_opp', 'pid_gm'],
      sideAssignments: [
        { playerId: 'pid_host', side: 'player' },
        { playerId: 'pid_opp', side: 'player' },
      ],
      seats: addSpectatorSeat((await store.getMatchMeta(matchId)).seats!, {
        playerId: 'pid_gm',
        displayName: 'GM',
      }),
    } as never);
    for (const id of ['pid_host', 'pid_opp', 'pid_gm']) {
      const sock = makeSocket();
      expect(await host.admitSocket(sock, id)).not.toBeNull();
      await host.handleSessionJoin(
        sock,
        id,
        undefined,
        undefined,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expect(sock.sent.some((s) => s.parsed.kind === 'ReplayChunk')).toBe(true);
      expect(sock.closes).toEqual([]);
    }
  });
});
