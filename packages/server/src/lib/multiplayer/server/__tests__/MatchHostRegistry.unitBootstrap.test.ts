import { waitFor } from '@testing-library/react';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGameCreatedPayload } from '@/types/gameplay';

import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import {
  type IIntent,
  type IServerMessage,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const gameplay = jest.requireActual('@/types/gameplay/GameSessionInterfaces');
  const hex = jest.requireActual('@/types/gameplay/HexGridInterfaces');
  return {
    ...jest.requireActual('@/engine/adapters/CompendiumAdapter'),
    adaptUnit: jest.fn(
      async (
        unitRef: string,
        options: {
          readonly side?: typeof gameplay.GameSide.Player;
          readonly position?: { readonly q: number; readonly r: number };
          readonly facing?: typeof hex.Facing.North;
        } = {},
      ) => ({
        id: unitRef,
        side: options.side ?? gameplay.GameSide.Player,
        position: options.position ?? { q: 0, r: 0 },
        facing: options.facing ?? hex.Facing.North,
        heat: 0,
        movementThisTurn: hex.MovementType.Stationary,
        hexesMovedThisTurn: 0,
        armor: { center_torso: 30 },
        structure: { center_torso: 20 },
        startingInternalStructure: { center_torso: 20 },
        destroyedLocations: [],
        destroyedEquipment: [],
        ammo: [],
        pilotWounds: 0,
        pilotConscious: true,
        destroyed: false,
        hasRetreated: false,
        hasEjected: false,
        lockState: gameplay.LockState.Pending,
        weapons: [],
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        heatSinks: 10,
        heatSinkType: 'single',
        tonnage: unitRef === 'atlas-as7-d' ? 100 : 75,
      }),
    ),
  };
});

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { IDLE_BATTLE_MS, MatchHostRegistry } from '../MatchHostRegistry';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
} from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { quotingHead } from './viewerHead.test-helpers';

function matchMeta(overrides: Partial<IMatchMeta> = {}): IMatchMeta {
  const now = '2026-06-26T00:00:00.000Z';
  return {
    matchId: 'unit-bootstrap-match',
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 8, fogOfWar: true },
    layout: '1v1',
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 6),
    ...overrides,
  };
}

function axialDistance(coord: { readonly q: number; readonly r: number }) {
  return Math.max(
    Math.abs(coord.q),
    Math.abs(coord.r),
    Math.abs(coord.q + coord.r),
  );
}

async function flushInitialEventPersist(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('MatchHostRegistry unit bootstrap', () => {
  it('does not bootstrap a completed match', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta({ status: 'active' });
    await store.createMatch(meta);
    await store.closeMatch(meta.matchId);
    const registry = new MatchHostRegistry({ store });
    const create = jest.spyOn(ServerMatchHost, 'create');
    try {
      expect(await registry.getOrCreate(meta.matchId)).toBeNull();
      expect(create).not.toHaveBeenCalled();
      expect(registry.size()).toBe(0);
    } finally {
      registry._reset();
      create.mockRestore();
    }
  });

  it('keeps default start hexes inside the generated map radius', () => {
    const bootstrap = buildDefaultMatchUnitBootstrap('4v4', 1);

    expect(bootstrap).toHaveLength(8);
    expect(
      bootstrap.every(
        (entry) => entry.startHex && axialDistance(entry.startHex) <= 1,
      ),
    ).toBe(true);
  });

  it('boots REST-created matches with real catalog units instead of placeholders', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta();
    await store.createMatch(meta);

    const registry = new MatchHostRegistry({ store });
    const host = await registry.getOrCreate(meta.matchId);

    expect(host).not.toBeNull();
    await flushInitialEventPersist();
    const events = await store.getEvents(meta.matchId, 0);
    const created = events.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    expect(created).toBeDefined();

    const payload = created!.payload as IGameCreatedPayload;
    expect(payload.units).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'player-1-atlas-as7-d',
          unitRef: 'atlas-as7-d',
          side: GameSide.Player,
        }),
        expect.objectContaining({
          id: 'opponent-1-marauder-mad-3r',
          unitRef: 'marauder-mad-3r',
          side: GameSide.Opponent,
        }),
      ]),
    );
    expect(payload.units).toHaveLength(2);
  });

  it('keeps the victory conditions a battle opened with after a restart', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta({ status: 'active' });
    const { config } = meta;
    await store.createMatch({
      ...meta,
      config: { ...config, crippleThreshold: 40, forceRetreat: true },
    });
    // An older server opened the battle with the last of its conditions only.
    const opened = ServerMatchHost.create(
      meta.matchId,
      store,
      await buildMatchHostBootstrapFromMeta({
        ...meta,
        config: { ...config, forceRetreat: true },
      }),
    );
    await opened.whenOpeningSaved();

    const restarted = new MatchHostRegistry({ store });
    const host = await restarted.getOrCreate(meta.matchId);

    const { currentState } = host!.getSessionForTests();
    expect(currentState.retreatVictory).toBe(true);
    expect(currentState.crippleVictory).toBeUndefined();
  });

  it('lets go of a battle nobody returns to, and opens it again unchanged', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta({ status: 'active' });
    await store.createMatch(meta);
    const registry = new MatchHostRegistry({ store });
    const host = (await registry.getOrCreate(meta.matchId))!;
    await host.whenOpeningSaved();
    const { events, currentState } = host.getSessionForTests();
    const socket = new DedupeSocket();
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    try {
      host.attachSocket(socket, 'pid_host');
      clock.mockReturnValue(start + 10 * IDLE_BATTLE_MS);
      await registry.releaseIdle();
      expect(registry.isAttended(meta.matchId)).toBe(true);
      expect(registry.size()).toBe(1);

      host.detachSocket(socket);
      expect(registry.isAttended(meta.matchId)).toBe(false);
      await registry.releaseIdle();
      expect(registry.size()).toBe(1);

      clock.mockReturnValue(start + 11 * IDLE_BATTLE_MS);
      await registry.releaseIdle();
      expect(registry.size()).toBe(0);
      expect((await store.getMatchMeta(meta.matchId)).status).toBe('active');

      const again = (await registry.getOrCreate(meta.matchId))!;
      expect(again).not.toBe(host);
      const reopened = again.getSessionForTests();
      expect(reopened.events).toEqual(events);
      expect(reopened.currentState).toEqual(currentState);
    } finally {
      clock.mockRestore();
      registry._reset();
    }
  });

  it('honors explicit stored unit bootstrap entries', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta({
      matchId: 'custom-unit-bootstrap-match',
      unitBootstrap: [
        {
          unitId: 'host-custom-atlas',
          unitRef: 'atlas-as7-d',
          side: 'player',
          pilotRef: 'pilot-host-custom',
          gunnery: 3,
          piloting: 4,
          startHex: { q: -3, r: 0 },
        },
        {
          unitId: 'guest-custom-marauder',
          unitRef: 'marauder-mad-3r',
          side: 'opponent',
          pilotRef: 'pilot-guest-custom',
          gunnery: 4,
          piloting: 5,
          startHex: { q: 3, r: 0 },
        },
      ],
    });
    await store.createMatch(meta);

    const registry = new MatchHostRegistry({ store });
    const host = await registry.getOrCreate(meta.matchId);

    expect(host).not.toBeNull();
    await flushInitialEventPersist();
    const events = await store.getEvents(meta.matchId, 0);
    const created = events.find(
      (event) => event.type === GameEventType.GameCreated,
    );
    const payload = created!.payload as IGameCreatedPayload;
    expect(payload.units).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'host-custom-atlas',
          pilotRef: 'pilot-host-custom',
          gunnery: 3,
          piloting: 4,
        }),
        expect.objectContaining({
          id: 'guest-custom-marauder',
          pilotRef: 'pilot-guest-custom',
          gunnery: 4,
          piloting: 5,
        }),
      ]),
    );
  });
});

// MP-HOST-DEDUPE-1: the socket boundary and authority/store are real; only
// catalog adaptation (above) and the wire endpoint are test doubles.
class DedupeSocket extends EventEmitter {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    this.readyState = 3;
    this.emit('close');
  }
}

describe('MP-HOST-DEDUPE-1 concurrent first socket connections', () => {
  it('shares one authority and accepts later intents without a durable store conflict', async () => {
    const directory = await mkdtemp(path.join(tmpdir(), 'mp-host-dedupe-'));
    // The battle is journaled, and its journal lives in the SQLite service.
    resetSQLiteService();
    getSQLiteService({
      path: path.join(directory, 'journal.db'),
    }).initialize();
    const store = new DurableMatchStore({
      path: path.join(directory, 'matches.db'),
    });
    const registry = new MatchHostRegistry({ store });
    const createdHosts: ServerMatchHost[] = [];
    const create = ServerMatchHost.create;
    const createSpy = jest
      .spyOn(ServerMatchHost, 'create')
      .mockImplementation((...args) => {
        const host = create(...args);
        createdHosts.push(host);
        return host;
      });
    const sockets = [new DedupeSocket(), new DedupeSocket()];
    const meta = matchMeta({
      matchId: 'concurrent-first-sockets',
      config: { mapRadius: 6, turnLimit: 8, fogOfWar: false },
    });

    try {
      await store.createMatch(meta);
      jest.mocked(adaptUnit).mockClear();
      const readMeta = store.getMatchMeta.bind(store);
      let releaseFirst!: () => void;
      const gate = new Promise<void>((resolve) => {
        releaseFirst = resolve;
      });
      // Hold the first read after its empty registry lookup. Both bindings
      // start before release. A correct dedupe joins this pending creation;
      // it never needs a second store read to release the test barrier.
      jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (id) => {
        await gate;
        return readMeta(id);
      });
      const connections = sockets.map((socket, index) =>
        bindMultiplayerSocketConnection({
          socket,
          matchId: meta.matchId,
          verifiedPlayerId: index === 0 ? 'pid_host' : 'pid_guest',
          connectionKey: `dedupe-${index}`,
          registry,
          diceSeed: 42,
        }),
      );
      releaseFirst();
      const [first, second] = await Promise.all(connections);
      expect(first).not.toBeNull();
      expect(second).not.toBeNull();
      const unitsAdapted = jest.mocked(adaptUnit).mock.calls.length;
      // Observe durable opening events before commands, without changing
      // connection concurrency or relying on a fixed microtask count.
      await waitFor(async () => {
        expect(await store.getEvents(meta.matchId, 0)).toHaveLength(2);
      });

      // Each client joins, so it holds the head its orders have to quote.
      for (const [index, connection] of [first!, second!].entries()) {
        await connection.host.handleSessionJoin(
          sockets[index],
          index === 0 ? 'pid_host' : 'pid_guest',
          undefined,
          meta.matchId,
          undefined,
          REPLAY_FIDELITY_READER_MAX_VERSION,
        );
      }

      const seats = {
        pid_host: first!,
        pid_guest: second!,
      } as const;
      const command = (
        playerId: keyof typeof seats,
        intentId: string,
        intent: IIntent['intent'],
      ) =>
        seats[playerId].host.handleIntent(
          quotingHead(
            {
              kind: 'Intent',
              matchId: meta.matchId,
              ts: nowIso(),
              playerId,
              intentId,
              intent,
            },
            sockets[playerId === 'pid_host' ? 0 : 1].sent,
          ),
          seats[playerId].connectionKey,
          playerId,
        );
      const errorsOf = (messages: readonly IServerMessage[]) =>
        messages.filter((message) => message.kind === 'Error');
      // Await real command completion, so the first durable commit precedes
      // the second command. Client *connections* above remain concurrent.
      const firstResult = await command('pid_host', 'dedupe-first', {
        kind: 'AdvancePhase',
      });
      // The v4 launch rolls initiative; the seeded winner is not pinned
      // here, so the winner's own seat orders the guest side first.
      const [host] = createdHosts;
      expect(host).toBe(first!.host);
      const winner = pendingInitiativeWinner(host.getSessionForTests());
      expect(winner).not.toBeNull();
      expect(
        errorsOf(
          await command(
            winner === GameSide.Opponent ? 'pid_guest' : 'pid_host',
            'dedupe-order',
            { kind: 'AdvancePhase', firstMover: GameSide.Opponent },
          ),
        ),
      ).toEqual([]);
      const opened = host.getSessionForTests();
      expect(opened.currentState.phase).toBe(GamePhase.Movement);
      const guestUnit = getActivePhaseUnitId(opened);
      expect(guestUnit).not.toBeNull();
      expect(opened.currentState.units[guestUnit!]?.side).toBe(
        GameSide.Opponent,
      );
      // The second connected seat acts on its own active unit through the
      // same authority after the first seat's committed command.
      const secondResult = await command('pid_guest', 'dedupe-second', {
        kind: 'Pass',
        unitId: guestUnit!,
      });
      const events = await store.getEvents(meta.matchId, 0);
      expect({
        hostsCreated: createdHosts.length,
        unitsAdapted,
        sameHost: first!.host === second!.host,
        registryHost: registry.get(meta.matchId) === first!.host,
        firstErrors: firstResult.filter((message) => message.kind === 'Error'),
        secondErrors: secondResult.filter(
          (message) => message.kind === 'Error',
        ),
        firstAccepted: firstResult.some((message) => message.kind === 'Event'),
        secondAccepted: secondResult.some(
          (message) => message.kind === 'Event',
        ),
      }).toEqual({
        hostsCreated: 1,
        unitsAdapted: 2,
        sameHost: true,
        registryHost: true,
        firstErrors: [],
        secondErrors: [],
        firstAccepted: true,
        secondAccepted: true,
      });
      expect(events.map((event) => event.sequence)).toEqual(
        events.map((_, index) => index),
      );
      expect(
        events.filter((event) => event.type === GameEventType.GameCreated),
      ).toHaveLength(1);
    } finally {
      // Close every constructed host, including the orphan exposed by RED.
      await Promise.all(createdHosts.map((host) => host.closeMatch()));
      sockets.forEach((socket) => socket.close());
      createSpy.mockRestore();
      store.close();
      resetSQLiteService();
      await rm(directory, { recursive: true, force: true });
    }
  });

  it('shares missing metadata, retries later, and reuses an existing host', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const registry = new MatchHostRegistry({ store });
    const read = jest.spyOn(store, 'getMatchMeta');
    const meta = matchMeta();
    expect(
      await Promise.all([
        registry.getOrCreate(meta.matchId),
        registry.getOrCreate(meta.matchId),
      ]),
    ).toEqual([null, null]);
    expect(read).toHaveBeenCalledTimes(1);
    await store.createMatch(meta);
    const host = await registry.getOrCreate(meta.matchId, { diceSeed: 1 });
    try {
      expect(host).not.toBeNull();
      expect(await registry.getOrCreate(meta.matchId, { diceSeed: 2 })).toBe(
        host,
      );
    } finally {
      await host?.closeMatch();
    }
  });

  it('evicts a failed bootstrap so the next attempt can succeed', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta();
    await store.createMatch(meta);
    const registry = new MatchHostRegistry({ store });
    const warning = jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest
      .mocked(adaptUnit)
      .mockRejectedValueOnce(new Error('catalog unavailable'));
    let results: Awaited<ReturnType<typeof registry.getOrCreate>>[] = [];
    let retry: ServerMatchHost | null = null;
    try {
      results = await Promise.all([
        registry.getOrCreate(meta.matchId),
        registry.getOrCreate(meta.matchId),
      ]);
      expect(results).toEqual([null, null]);
      retry = await registry.getOrCreate(meta.matchId);
      expect(retry).not.toBeNull();
    } finally {
      await Promise.all(
        [...new Set([...results, retry])].map((host) => host?.closeMatch()),
      );
      warning.mockRestore();
    }
  });

  it('does not block another match behind a pending creation', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(matchMeta({ matchId: 'slow' }));
    await store.createMatch(matchMeta({ matchId: 'fast' }));
    const read = store.getMatchMeta.bind(store);
    const gate = deferred();
    jest.spyOn(store, 'getMatchMeta').mockImplementation(async (id) => {
      if (id === 'slow') await gate.promise;
      return read(id);
    });
    const registry = new MatchHostRegistry({ store });
    const slow = registry.getOrCreate('slow');
    let fast: ServerMatchHost | null = null;
    try {
      fast = await registry.getOrCreate('fast');
      expect(fast).not.toBeNull();
      expect(registry.get('slow')).toBeNull();
    } finally {
      gate.resolve();
      await (await slow)?.closeMatch();
      await fast?.closeMatch();
    }
  });

  it.each(['null', 'reject'] as const)(
    'shares co-op recovery and retries after %s',
    async (failure) => {
      const store = new InMemoryMatchStore({ quiet: true });
      const meta = matchMeta({
        coopMission: {
          campaignId: 'campaign',
          sessionId: 'session',
          missionId: 'mission',
          acceptedHead: {
            branchId: 'main',
            revision: 1,
            effectiveGeneration: 1,
          },
          requestFingerprint: 'dedupe',
          deployingPlayerIds: ['pid_host', 'pid_guest'],
        },
      });
      await store.createMatch(meta);
      const registry = new MatchHostRegistry({ store });
      const gate = deferred();
      const recover = jest
        .spyOn(registry, 'recoverActiveMatches')
        .mockImplementation(async () => {
          await gate.promise;
          if (failure === 'reject') throw new Error('recovery unavailable');
          return { recovered: 0, failed: 1, blocked: [] };
        });
      const pending = Promise.allSettled([
        registry.getOrCreate(meta.matchId),
        registry.getOrCreate(meta.matchId),
      ]);
      gate.resolve();
      const outcomes = await pending;
      expect(recover).toHaveBeenCalledTimes(1);
      expect(outcomes.map((outcome) => outcome.status)).toEqual([
        failure === 'reject' ? 'rejected' : 'fulfilled',
        failure === 'reject' ? 'rejected' : 'fulfilled',
      ]);
      recover.mockResolvedValue({ recovered: 0, failed: 1, blocked: [] });
      expect(await registry.getOrCreate(meta.matchId)).toBeNull();
      expect(recover).toHaveBeenCalledTimes(2);
      recover.mockRestore();
    },
  );

  it('does not resurrect a creation that was pending during reset', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta();
    await store.createMatch(meta);
    const gate = deferred();
    const read = store.getMatchMeta.bind(store);
    jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (id) => {
      await gate.promise;
      return read(id);
    });
    const registry = new MatchHostRegistry({ store });
    const stale = registry.getOrCreate(meta.matchId);
    registry._reset();
    const current = await registry.getOrCreate(meta.matchId);
    gate.resolve();
    const old = await stale;
    try {
      expect(old).toBeNull();
      expect(registry.get(meta.matchId)).toBe(current);
    } finally {
      await Promise.all(
        [...new Set([old, current])].map((host) => host?.closeMatch()),
      );
    }
  });

  it('closeMatch waits for a pending host and closes it', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta();
    await store.createMatch(meta);
    const gate = deferred();
    const read = store.getMatchMeta.bind(store);
    jest.spyOn(store, 'getMatchMeta').mockImplementationOnce(async (id) => {
      await gate.promise;
      return read(id);
    });
    const registry = new MatchHostRegistry({ store });
    const pending = registry.getOrCreate(meta.matchId);
    const closing = registry.closeMatch(meta.matchId);
    gate.resolve();
    const host = await pending;
    await closing;
    try {
      expect(host?.isClosed()).toBe(true);
      expect(registry.get(meta.matchId)).toBeNull();
    } finally {
      await host?.closeMatch();
    }
  });
});

describe('a battle let go while somebody uses it', () => {
  /** A stored battle whose last player left half an hour ago, and its clock. */
  async function idleBattle(store = new InMemoryMatchStore({ quiet: true })) {
    const meta = matchMeta({
      status: 'active',
      config: { mapRadius: 6, turnLimit: 8, fogOfWar: false },
    });
    await store.createMatch(meta);
    const registry = new MatchHostRegistry({ store });
    const host = (await registry.getOrCreate(meta.matchId))!;
    await host.whenOpeningSaved();
    const start = Date.now();
    const clock = jest.spyOn(Date, 'now').mockReturnValue(start);
    const halfAnHourLater = () =>
      clock.mockReturnValue(Date.now() + IDLE_BATTLE_MS);
    return { store, registry, host, matchId: meta.matchId, halfAnHourLater };
  }

  afterEach(() => jest.restoreAllMocks());

  it('never leaves a returning player on a stopped battle, whenever they come', async () => {
    const outcomes = new Set<string>();
    for (let ticks = 0; ticks < 40; ticks += 1) {
      const { registry, host, matchId, halfAnHourLater } = await idleBattle();
      halfAnHourLater();
      const releasing = registry.releaseIdle();
      for (let tick = 0; tick < ticks; tick += 1) await Promise.resolve();
      const socket = new DedupeSocket();
      const bound = (await bindMultiplayerSocketConnection({
        socket,
        matchId,
        verifiedPlayerId: 'pid_host',
        registry,
      }))!;
      await releasing;
      await registry.releaseIdle();
      await bound.host.handleSessionJoin(
        socket,
        'pid_host',
        undefined,
        matchId,
        undefined,
        REPLAY_FIDELITY_READER_MAX_VERSION,
      );
      expect(registry.get(matchId)).toBe(bound.host);
      expect(registry.isAttended(matchId)).toBe(true);
      expect(socket.sent.map(({ kind }) => kind)).toContain('ReplayEnd');
      expect(socket.sent.map(({ kind }) => kind)).not.toContain('Close');
      outcomes.add(bound.host === host ? 'kept' : 'read back');
      registry._reset();
      jest.restoreAllMocks();
    }
    expect([...outcomes].sort()).toEqual(['kept', 'read back']);
  });

  it('stores an order that is still being saved before it lets go', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const { registry, host, matchId, halfAnHourLater } =
      await idleBattle(store);
    const before = (await store.getEvents(matchId, 0)).length;
    const socket = new DedupeSocket();
    host.attachSocket(socket, 'pid_host');
    const gate = deferred();
    const append = store.appendCommandBatch.bind(store);
    const saving = deferred();
    jest
      .spyOn(store, 'appendCommandBatch')
      .mockImplementation(async (...args) => {
        saving.resolve();
        await gate.promise;
        return append(...args);
      });
    const order = host.handleIntent({
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: 'pid_host',
      intentId: 'last-order',
      intent: { kind: 'AdvancePhase' },
    });
    await saving.promise;
    host.detachSocket(socket);
    halfAnHourLater();

    let released = false;
    const releasing = registry.releaseIdle().then(() => {
      released = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(released).toBe(false);
    expect(host.isClosed()).toBe(false);

    gate.resolve();
    expect((await order).some(({ kind }) => kind === 'Error')).toBe(false);
    await releasing;
    expect(host.isClosed()).toBe(true);
    const stored = await store.getEvents(matchId, 0);
    expect(stored.length).toBeGreaterThan(before);
    const again = (await registry.getOrCreate(matchId))!;
    expect(again).not.toBe(host);
    expect(again.getSessionForTests().events).toEqual(stored);
    expect(stored).toEqual(host.getSessionForTests().events);
    registry._reset();
  });
});

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('a hosted match with the Few Minefields setting', () => {
  /** What the guest is sent when it joins the match hosted by `registry`. */
  async function guestJoins(registry: MatchHostRegistry, matchId: string) {
    const host = (await registry.getOrCreate(matchId))!;
    await flushInitialEventPersist();
    const socket = new DedupeSocket();
    host.attachSocket(socket, 'pid_guest');
    await host.handleSessionJoin(
      socket,
      'pid_guest',
      undefined,
      matchId,
      0,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    return JSON.stringify(socket.sent);
  }

  it('lays eight fields, tells the guest of none, and keeps them over a restart', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const meta = matchMeta({
      matchId: 'mined-match',
      status: 'active',
      config: {
        mapRadius: 6,
        turnLimit: 8,
        fogOfWar: false,
        minefields: { count: 8, density: 10 },
      },
    });
    await store.createMatch(meta);
    const laid = async () => {
      const [opening] = await store.getEvents(meta.matchId, 0);
      return (opening?.payload as IGameCreatedPayload).minefields ?? {};
    };

    const sent = await guestJoins(
      new MatchHostRegistry({ store }),
      meta.matchId,
    );
    const fields = await laid();
    const hexes = Object.keys(fields);
    expect(hexes).toHaveLength(8);
    expect(sent).toContain(GameEventType.GameCreated);
    expect(hexes.filter((hex) => sent.includes(`"${hex}"`))).toEqual([]);

    const restarted = new MatchHostRegistry({ store });
    const resent = await guestJoins(restarted, meta.matchId);
    const host = (await restarted.getOrCreate(meta.matchId))!;
    expect(host['session'].getSession().currentState.minefields).toEqual(
      fields,
    );
    expect(resent).toContain(GameEventType.GameCreated);
    expect(hexes.filter((hex) => resent.includes(`"${hex}"`))).toEqual([]);
  });
});
