/**
 * ServerMatchHost spectator integration tests — M3.
 *
 * Covers design D5 (spectator connection + intent rejection) and D6
 * (spectator fog-of-war scope): a spectator receives the replay then
 * live events, and any intent from a spectator seat is rejected. What a
 * watcher of a fogged battle may know is proven in `fogStreams.test.ts`.
 */

import type { IFogFramePayload } from '@/types/gameplay/FogView';
import type {
  IEventMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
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
import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
} from '@/types/multiplayer/Protocol';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost, type IMatchSocket } from '../ServerMatchHost';
import { raceMetaWrites } from './matchMetaRace.test-helpers';
import { recordOnHost } from './viewerHead.test-helpers';

interface IRecordedSend {
  parsed: IServerMessage;
  raw: string;
}

function makeSocket(): IMatchSocket & { sent: IRecordedSend[] } {
  const sent: IRecordedSend[] = [];
  let closed = false;
  return {
    send(data: string) {
      sent.push({ parsed: JSON.parse(data) as IServerMessage, raw: data });
    },
    close() {
      closed = true;
    },
    get readyState() {
      return closed ? 3 : 1;
    },
    sent,
  } as IMatchSocket & { sent: IRecordedSend[] };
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

function movementLockedEvent(unitId: string, sequence: number): IGameEvent {
  return {
    id: `evt-${unitId}-${sequence}`,
    gameId: 'match-spectator',
    sequence,
    timestamp: '2026-05-01T00:00:00.000Z',
    type: GameEventType.MovementLocked,
    turn: 1,
    phase: GamePhase.Movement,
    actorId: unitId,
    visibility: 'observer-visible',
    payload: { unitId },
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

/** B10 fixture knobs; the defaults reproduce the original D5/D6 match. */
interface ISpectatorFixture {
  /** Watcher brand; `gm` binds a real campaign-session gm row. */
  readonly brand?: 'player' | 'gm';
  /** Opponent seat empty; sideAssignments still names the watcher there. */
  readonly stale?: boolean;
  /** The seated host also holds a campaign-session gm row. */
  readonly gmHost?: boolean;
}

/**
 * Build an `active` host whose seat roster has a spectator appended.
 */
async function makeHostWithSpectator(
  fogOfWar: boolean,
  options: ISpectatorFixture = {},
) {
  const store = new InMemoryMatchStore({ quiet: true });
  const matchId = 'match-spectator';
  const now = '2026-05-01T00:00:00.000Z';
  const opponentId = options.stale === true ? 'pid_watcher' : 'pid_opp';
  const campaignId = 'camp-spectator';
  const gmIds = [
    ...(options.brand === 'gm' ? ['pid_watcher'] : []),
    ...(options.gmHost === true ? ['pid_host'] : []),
  ];
  let seats: IMatchSeat[] = defaultSeats('1v1');
  seats = seats.map((s, i) =>
    i === 0
      ? { ...s, occupant: { playerId: 'pid_host', displayName: 'Host' } }
      : options.stale === true
        ? s
        : { ...s, occupant: { playerId: 'pid_opp', displayName: 'Opp' } },
  );
  seats = addSpectatorSeat(seats, {
    playerId: 'pid_watcher',
    displayName: 'Watcher',
  });
  await store.createMatch({
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', opponentId],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: opponentId, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 25, turnLimit: 5, fogOfWar },
    layout: '1v1',
    seats,
    ...(gmIds.length > 0
      ? {
          coopCampaign: {
            campaignId,
            state: createEmptyCampaignState(campaignId),
          },
        }
      : {}),
  });
  for (const participantId of gmIds) {
    store.bindCampaignSessionParticipant({
      campaignId,
      sessionId: matchId,
      participantId,
      seat: 'gm',
      boundAt: now,
    });
  }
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

describe('ServerMatchHost spectator connection — design D5', () => {
  async function drainDrop(host: ServerMatchHost, matchId: string) {
    await host.handleIntent({
      kind: 'Intent',
      matchId,
      playerId: 'pid_host',
      ts: '2026-05-01T00:00:00.000Z',
      intent: { kind: 'SetReady', slotId: 'missing', ready: true },
    });
  }

  it('removes a spectator after the last detach and preserves playing membership', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const first = makeSocket();
    const second = makeSocket();
    await host.admitSocket(first, 'pid_watcher');
    await host.admitSocket(second, 'pid_watcher');
    const before = await store.getMatchMeta(matchId);
    host.detachSocket(first);
    await drainDrop(host, matchId);
    expect((await store.getMatchMeta(matchId)).seats).toEqual(before.seats);
    host.detachSocket(second);
    await drainDrop(host, matchId);
    const after = await store.getMatchMeta(matchId);
    expect(after.seats).toEqual(
      before.seats?.filter((seat) => seat.kind !== 'spectator'),
    );
    expect(after.playerIds).toEqual(before.playerIds);
    expect(after.sideAssignments).toEqual(before.sideAssignments);
    expect(host.getPendingPeersForTests()).toHaveLength(0);
    expect(await host.admitSocket(makeSocket(), 'pid_watcher')).toBeNull();
    await host.closeMatch();
  });

  it('preserves the spectator seat when a socket reattaches during the removal metadata read', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const socket = makeSocket();
    await host.admitSocket(socket, 'pid_watcher');
    const readMeta = store.getMatchMeta.bind(store);
    let release = () => {};
    let entered = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = new Promise<void>((resolve) => {
      entered = resolve;
    });
    jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (id) => {
      const meta = await readMeta(id);
      entered();
      await gate;
      return meta;
    });
    host.detachSocket(socket);
    await reading;
    try {
      expect(
        await host.admitSocket(makeSocket(), 'pid_watcher'),
      ).not.toBeNull();
    } finally {
      release();
    }
    await drainDrop(host, matchId);
    expect(
      (await store.getMatchMeta(matchId)).seats?.some(
        (seat) => seat.occupant?.playerId === 'pid_watcher',
      ),
    ).toBe(true);
    await host.closeMatch();
  });

  it('keeps a spectator who registers while another spectator detach is being persisted', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const socket = makeSocket();
    await host.admitSocket(socket, 'pid_watcher');
    // REST registration of a second viewer lands just before the detach write.
    const race = raceMetaWrites(store, matchId, (fresh) => ({
      seats: addSpectatorSeat(fresh.seats ?? [], {
        playerId: 'pid_late',
        displayName: 'Late',
      }),
    }));

    host.detachSocket(socket);
    await drainDrop(host, matchId);

    expect(race.fired()).toBe(1);
    const spectators = (await store.getMatchMeta(matchId)).seats
      ?.filter((seat) => seat.kind === 'spectator')
      .map((seat) => seat.occupant?.playerId);
    expect(spectators).toEqual(['pid_late']);
    await host.closeMatch();
  });

  it('removes an idle spectator through heartbeat detach', async () => {
    jest.useFakeTimers();
    try {
      const { host, store, matchId } = await makeHostWithSpectator(false);
      await host.admitSocket(makeSocket(), 'pid_watcher');
      jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS + HEARTBEAT_INTERVAL_MS);
      await drainDrop(host, matchId);
      expect(
        (await store.getMatchMeta(matchId)).seats?.some(
          (seat) => seat.kind === 'spectator',
        ),
      ).toBe(false);
      await host.closeMatch();
    } finally {
      jest.useRealTimers();
    }
  });

  it('queues spectator removal behind an in-flight host intent', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const socket = makeSocket();
    await host.admitSocket(socket, 'pid_watcher');
    const readMeta = store.getMatchMeta.bind(store);
    let release = () => {};
    let entered = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const reading = new Promise<void>((resolve) => {
      entered = resolve;
    });
    jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (id) => {
      const meta = await readMeta(id);
      entered();
      await gate;
      return meta;
    });
    const command = drainDrop(host, matchId);
    await reading;
    const writes = jest.spyOn(store, 'updateMatchMeta');
    host.detachSocket(socket);
    await Promise.resolve();
    await Promise.resolve();
    const parkedWrites = writes.mock.calls.length;
    release();
    await command;
    await drainDrop(host, matchId);
    expect(parkedWrites).toBe(0);
    expect(
      (await store.getMatchMeta(matchId)).seats?.some(
        (seat) => seat.kind === 'spectator',
      ),
    ).toBe(false);
    await host.closeMatch();
  });

  it('streams the replay then live events to a connecting spectator', async () => {
    // Scenario: Spectator joins and receives the stream.
    const { host } = await makeHostWithSpectator(false);
    const sock = makeSocket();
    host.attachSocket(sock, 'pid_watcher');
    await host.handleSessionJoin(
      sock,
      'pid_watcher',
      undefined,
      host.matchId,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );

    expect(sock.sent.some((s) => s.parsed.kind === 'ReplayStart')).toBe(true);
    expect(sock.sent.some((s) => s.parsed.kind === 'ReplayEnd')).toBe(true);

    await broadcast(host, publicPhaseEvent(host.highestSeq() + 1));
    expect(sock.sent.some((s) => s.parsed.kind === 'Event')).toBe(true);
  });

  it('rejects a spectator Intent with fixed wording', async () => {
    // Scenario: Spectator intent rejected.
    const { host, store, matchId } = await makeHostWithSpectator(false);
    const before = (await store.getEvents(matchId, 0)).length;

    const result = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: '2026-05-01T00:00:00.000Z',
      playerId: 'pid_watcher',
      intentId: 'intent-spec-1',
      intent: { kind: 'AdvancePhase' },
    });

    expect(result).toHaveLength(1);
    const err = result[0];
    expect(err.kind).toBe('Error');
    if (err.kind === 'Error') {
      expect(err.code).toBe('INVALID_INTENT');
      expect(err.reason).toBe('That order is not possible now.');
    }
    // No event appended.
    expect((await store.getEvents(matchId, 0)).length).toBe(before);
  });

  it('still accepts a participant intent in the same match', async () => {
    const { host, matchId } = await makeHostWithSpectator(false);
    const result = await host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: '2026-05-01T00:00:00.000Z',
      playerId: 'pid_host',
      intentId: 'intent-host-1',
      intent: { kind: 'AdvancePhase' },
    });
    // A participant intent is NOT rejected with spectator-cannot-act.
    const rejectedAsSpectator = result.some(
      (m) => m.kind === 'Error' && m.reason === 'spectator-cannot-act',
    );
    expect(rejectedAsSpectator).toBe(false);
  });
});

describe('ServerMatchHost spectator fog-of-war scope — design D6', () => {
  it('a fog-off spectator receives every event unredacted', async () => {
    // Scenario: Spectator of a fog-off match sees everything.
    const { host } = await makeHostWithSpectator(false);
    const watcherSock = makeSocket();
    host.attachSocket(watcherSock, 'pid_watcher');

    const event = movementLockedEvent('opp-3', host.highestSeq() + 1);
    await broadcast(host, event);

    const received = watcherSock.sent.find(
      (s) => s.parsed.kind === 'Event',
    )?.parsed;
    expect(received).toBeDefined();
    if (received?.kind === 'Event') {
      expect((received.event as IGameEvent).payload).toMatchObject({
        unitId: 'opp-3',
      });
    }
  });
});

// ---------------------------------------------------------------------------
// B10 (P2CG1S): a CURRENT spectator seat never owns a sealed declaration,
// whatever its brand or a stale side assignment says. With `stale`, the
// watcher used to play the opponent side and sideAssignments still names it
// there. A gm brand is a real campaign-session `gm` row read back through
// MatchSeatMembershipSource. Ownership and the publication boundary are not
// mocked; rows read the strings handed to `socket.send`. All three types
// use real payload shapes, stored and then published through the host's own
// broadcast seam, and served again by the real replay call (real intents for
// movement are in sealedChoiceDelivery.test.ts). With fog on the events of a
// side or a watcher arrive inside frames.
// ---------------------------------------------------------------------------

const SEALED_CASES = [
  {
    type: GameEventType.MovementDeclared,
    phase: GamePhase.Movement,
    marker: '"q":11,"r":-4',
    payload: (unitId: string) => ({
      unitId,
      from: { q: 0, r: 0 },
      to: { q: 11, r: -4 },
      facing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 3,
      heatGenerated: 1,
    }),
  },
  {
    type: GameEventType.AttackDeclared,
    phase: GamePhase.WeaponAttack,
    marker: 'sealed-weapon-mark',
    payload: (attackerId: string) => ({
      attackerId,
      targetId: 'player-scout',
      weapons: ['sealed-weapon-mark'],
      toHitNumber: 8,
      modifiers: [],
    }),
  },
  {
    type: GameEventType.PhysicalAttackDeclared,
    phase: GamePhase.PhysicalAttack,
    marker: '"limb":"leftLeg"',
    payload: (attackerId: string) => ({
      attackerId,
      targetId: 'player-scout',
      attackType: 'kick',
      toHitNumber: 7,
      limb: 'leftLeg',
    }),
  },
];

type SealedCase = (typeof SEALED_CASES)[number];

function sealedEvent(
  kind: SealedCase,
  unitId: string,
  sequence: number,
): IGameEvent {
  return {
    id: `evt-sealed-${kind.type}-${unitId}-${sequence}`,
    gameId: 'match-spectator',
    sequence,
    timestamp: '2026-05-01T00:00:00.000Z',
    type: kind.type,
    turn: 1,
    phase: kind.phase,
    actorId: unitId,
    visibility: 'actor-only',
    payload: kind.payload(unitId),
  } as IGameEvent;
}

/** The fixture brand is the brand the real membership source derives. */
async function expectBrand(
  store: InMemoryMatchStore,
  principalId: string,
  brand: 'player' | 'gm',
): Promise<void> {
  const source = new MatchSeatMembershipSource(store);
  const membership = await source.lookupMembership(
    principalId,
    'match-spectator',
  );
  expect(membership?.role).toBe(brand);
}

async function nextSeq(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
): Promise<number> {
  const stored = await store.getEvents('match-spectator');
  return Math.max(host.highestSeq(), ...stored.map((e) => e.sequence)) + 1;
}

function wireOf(socket: { sent: IRecordedSend[] }): string {
  return socket.sent.map((row) => row.raw).join('\n');
}

/** Every event a socket was given, whether plain or inside a fog frame. */
function eventsOf(socket: { sent: IRecordedSend[] }): IGameEvent[] {
  return socket.sent
    .flatMap(({ parsed }) => {
      if (parsed.kind === 'Event') return [parsed.event as IGameEvent];
      if (parsed.kind !== 'ReplayChunk') return [];
      return parsed.events as readonly IGameEvent[];
    })
    .flatMap((event) =>
      (event.type as string) === FOG_FRAME_TYPE
        ? ((event.payload as unknown as IFogFramePayload)
            .events as readonly IGameEvent[])
        : [event],
    );
}

/**
 * Whether the socket was given this event. A shown event has another id, so
 * it is told by its kind and the unit it speaks of.
 */
function got(socket: { sent: IRecordedSend[] }, wanted: IGameEvent): boolean {
  const unitOf = (event: IGameEvent) => {
    const { unitId, attackerId } = event.payload as {
      readonly unitId?: string;
      readonly attackerId?: string;
    };
    return unitId ?? attackerId;
  };
  return eventsOf(socket).some(
    (event) => event.type === wanted.type && unitOf(event) === unitOf(wanted),
  );
}

/** Records the event, then publishes it as the running match does. */
async function publish(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
  event: IGameEvent,
): Promise<void> {
  await store.appendEvent('match-spectator', event);
  recordOnHost(host, event);
  await broadcast(host, event);
}

/** A public control then the declaration live; then a real replay. */
async function deliver(
  host: ServerMatchHost,
  store: InMemoryMatchStore,
  viewerId: string,
  kind: SealedCase,
) {
  const live = makeSocket();
  host.attachSocket(live, viewerId);
  const control = publicPhaseEvent(await nextSeq(host, store));
  const declaration = sealedEvent(kind, 'opp-0', control.sequence + 1);
  await publish(host, store, control);
  await publish(host, store, declaration);
  const replay = makeSocket();
  await host.sendReplay(replay, 0, viewerId);
  return { live, replay, control, declaration };
}

const WITHHELD = [
  ...[true, false].flatMap((fogOfWar) =>
    (['player', 'gm'] as const).map((brand) => ({
      fogOfWar,
      brand,
      stale: true,
    })),
  ),
  // No assignment at all: only the gm shortcut could leak it.
  { fogOfWar: true, brand: 'gm' as const, stale: false },
  { fogOfWar: false, brand: 'gm' as const, stale: false },
];

describe.each(SEALED_CASES)('B10 sealed $type', (kind) => {
  it.each(WITHHELD)(
    'spectator, fog $fogOfWar, $brand brand, stale $stale: live and replay withhold it',
    async (row) => {
      const { host, store } = await makeHostWithSpectator(row.fogOfWar, row);
      await expectBrand(store, 'pid_watcher', row.brand);
      const sent = await deliver(host, store, 'pid_watcher', kind);
      // Public facts still flow: the row measures withholding, not silence.
      expect(got(sent.live, sent.control)).toBe(true);
      expect(got(sent.replay, sent.control)).toBe(true);
      for (const socket of [sent.live, sent.replay]) {
        expect(got(socket, sent.declaration)).toBe(false);
        expect(wireOf(socket)).not.toContain(kind.marker);
      }
    },
  );

  it.each([true, false])(
    'fog %s: the human actor keeps it; a gm who plays the other side only without fog',
    async (fogOfWar) => {
      const { host, store } = await makeHostWithSpectator(fogOfWar, {
        gmHost: true,
      });
      await expectBrand(store, 'pid_host', 'gm');
      await expectBrand(store, 'pid_opp', 'player');
      const actor = makeSocket();
      host.attachSocket(actor, 'pid_opp');
      const sent = await deliver(host, store, 'pid_host', kind);
      const actorReplay = makeSocket();
      await host.sendReplay(actorReplay, 0, 'pid_opp');
      for (const socket of [actor, actorReplay]) {
        expect(got(socket, sent.declaration)).toBe(true);
        expect(wireOf(socket)).toContain(kind.marker);
      }
      // With fog on, playing outranks the gm role: they know their side only.
      for (const socket of [sent.live, sent.replay]) {
        expect(got(socket, sent.control)).toBe(true);
        expect(got(socket, sent.declaration)).toBe(!fogOfWar);
        expect(wireOf(socket).includes(kind.marker)).toBe(!fogOfWar);
      }
    },
  );
});

describe('B10 current seats govern, not a snapshot', () => {
  it('SessionJoin replay withholds it from a stale-assignment spectator', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false, {
      stale: true,
    });
    const kind = SEALED_CASES[1]!;
    const declaration = sealedEvent(kind, 'opp-0', await nextSeq(host, store));
    await store.appendEvent(matchId, declaration);
    recordOnHost(host, declaration);
    const sock = makeSocket();
    host.attachSocket(sock, 'pid_watcher');
    await host.handleSessionJoin(
      sock,
      'pid_watcher',
      undefined,
      matchId,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(sock.sent.some((row) => row.parsed.kind === 'ReplayEnd')).toBe(true);
    expect(wireOf(sock)).not.toContain(declaration.id);
    expect(wireOf(sock)).not.toContain(kind.marker);
  });

  it.each([true, false])(
    'fog %s: a player reseated to spectator loses ownership between deliveries',
    async (fogOfWar) => {
      const { host, store, matchId } = await makeHostWithSpectator(fogOfWar, {
        stale: true,
      });
      const before = await store.getMatchMeta(matchId);
      // The watcher PLAYS the opponent seat first.
      const playing = (before.seats ?? [])
        .filter((seat) => seat.kind !== 'spectator')
        .map((seat) =>
          seat.slotId === 'bravo-1'
            ? {
                ...seat,
                occupant: { playerId: 'pid_watcher', displayName: 'W' },
              }
            : seat,
        );
      await store.updateMatchMeta(matchId, { seats: playing });
      const kind = SEALED_CASES[0]!;
      const live = makeSocket();
      host.attachSocket(live, 'pid_watcher');
      const first = sealedEvent(kind, 'opp-0', await nextSeq(host, store));
      await publish(host, store, first);
      expect(got(live, first)).toBe(true);

      // Reseat to spectator; the side assignment is left exactly as it was.
      const reseated = addSpectatorSeat(
        playing.map((seat) =>
          seat.slotId === 'bravo-1' ? { ...seat, occupant: null } : seat,
        ),
        { playerId: 'pid_watcher', displayName: 'W' },
      );
      await store.updateMatchMeta(matchId, { seats: reseated });
      expect((await store.getMatchMeta(matchId)).sideAssignments).toEqual(
        before.sideAssignments,
      );
      const second = sealedEvent(kind, 'opp-1', await nextSeq(host, store));
      await publish(host, store, second);
      expect(got(live, second)).toBe(false);

      const replay = makeSocket();
      await host.sendReplay(replay, 0, 'pid_watcher');
      expect(eventsOf(replay).length).toBeGreaterThan(0);
      expect(got(replay, first)).toBe(false);
      expect(got(replay, second)).toBe(false);
    },
  );

  it('a removed principal gets no viewer and no data', async () => {
    const { host, store, matchId } = await makeHostWithSpectator(false, {
      stale: true,
    });
    const meta = await store.getMatchMeta(matchId);
    await store.updateMatchMeta(matchId, {
      seats: (meta.seats ?? []).filter((seat) => seat.kind !== 'spectator'),
    });
    const sent = await deliver(host, store, 'pid_watcher', SEALED_CASES[2]!);
    expect(sent.live.sent.some((row) => row.parsed.kind === 'Event')).toBe(
      false,
    );
    expect(eventsOf(sent.replay)).toEqual([]);
  });
});
