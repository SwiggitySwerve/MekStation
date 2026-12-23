/**
 * W2.3-initsave: a match whose opening events cannot be stored never
 * serves. The opening save used to run fire-and-forget from the host
 * constructor, so a refused GameCreated left a serving host with an empty
 * log and an unhandled rejection.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { EventEmitter } from 'node:events';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import handler from '@/pages/api/multiplayer/matches';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GameSide } from '@/types/gameplay';
import { type IServerMessage } from '@/types/multiplayer/Protocol';
import { UnreadableStoredEventError } from '@/utils/gameplay/gameEvents/serialization';

jest.mock('@/lib/multiplayer/server/auth', () => ({
  authenticateRequest: jest.fn().mockResolvedValue({
    ok: true,
    playerId: 'pid_host',
    publicKey: 'host-public-key',
    token: {
      playerId: 'pid_host',
      issuedAt: '2026-04-30T00:00:00.000Z',
      expiresAt: '2026-04-30T01:00:00.000Z',
      publicKey: 'host-public-key',
      signature: 'host-signature',
    },
  }),
}));

// Catalog adaptation is the only double on the registry path; the same
// stand-in MatchHostRegistry.unitBootstrap.test.ts uses.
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
        tonnage: 75,
      }),
    ),
  };
});

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { MatchHostRegistry } from '../MatchHostRegistry';
import { buildDefaultMatchUnitBootstrap } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';

/** A lone high surrogate: the create schema accepts it, the serializer refuses it. */
const LONE_SURROGATE_NAME = 'Atlas \uD800';

class WireSocket extends EventEmitter {
  readonly sent: IServerMessage[] = [];
  readyState = 1;
  closeCode: number | undefined;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(code?: number): void {
    this.closeCode = code;
    this.readyState = 3;
    this.emit('close');
  }
}

function meta(matchId: string, unitName?: string): IMatchMeta {
  const now = '2026-12-09T00:00:00.000Z';
  const units = buildDefaultMatchUnitBootstrap('1v1', 6);
  return {
    matchId,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host', 'pid_guest'],
    sideAssignments: [
      { playerId: 'pid_host', side: 'player' },
      { playerId: 'pid_guest', side: 'opponent' },
    ],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 6, turnLimit: 8, fogOfWar: false },
    layout: '1v1',
    unitBootstrap:
      unitName === undefined
        ? units
        : units.map((unit, index) =>
            index === 0 ? { ...unit, name: unitName } : unit,
          ),
  };
}

function createDirect(
  store: InMemoryMatchStore,
  matchId: string,
  unitName: string,
): ServerMatchHost {
  return ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [
      {
        id: 'own',
        name: unitName,
        side: GameSide.Player,
        unitRef: 'own',
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
      },
    ],
  });
}

/** Let every queued microtask and the next macrotask turn run. */
async function settle(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

let unhandled: unknown[] = [];
const recordUnhandled = (reason: unknown): void => {
  unhandled.push(reason);
};

beforeEach(() => {
  unhandled = [];
  process.on('unhandledRejection', recordUnhandled);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  process.off('unhandledRejection', recordUnhandled);
  jest.restoreAllMocks();
  _resetDefaultMatchStore();
});

describe('opening-event save fails closed', () => {
  it('a refused GameCreated closes a directly created host without an unhandled rejection', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('direct-refused'));

    const host = createDirect(store, 'direct-refused', LONE_SURROGATE_NAME);
    await settle();

    expect(unhandled).toEqual([]);
    expect(await store.getEvents('direct-refused', 0)).toEqual([]);
    expect(host.isClosed()).toBe(true);
    await expect(host.whenOpeningSaved()).rejects.toBeInstanceOf(
      UnreadableStoredEventError,
    );
  });

  it('a failed GameCreated append stops the opening save before GameStarted', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('direct-append-failed'));
    const append = store.appendEvent;
    jest
      .spyOn(store, 'appendEvent')
      .mockImplementationOnce(async () => {
        throw new Error('disk full');
      })
      .mockImplementation(append);

    const host = createDirect(store, 'direct-append-failed', 'Atlas');
    await settle();

    expect(unhandled).toEqual([]);
    // No gap: GameStarted must not land behind a missing GameCreated.
    expect(await store.getEvents('direct-append-failed', 0)).toEqual([]);
    expect(host.isClosed()).toBe(true);
    await expect(host.whenOpeningSaved()).rejects.toThrow('disk full');
  });

  it('the registry registers no host when the opening save is refused', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('registry-refused', LONE_SURROGATE_NAME));
    const registry = new MatchHostRegistry({ store });
    try {
      expect(await registry.getOrCreate('registry-refused')).toBeNull();
      await settle();
      expect(unhandled).toEqual([]);
      expect(registry.size()).toBe(0);
      expect(await store.getEvents('registry-refused', 0)).toEqual([]);
    } finally {
      registry._reset();
    }
  });

  it('a stored GameCreated with a failed GameStarted is refused for good', async () => {
    const matchId = 'registry-second-append-failed';
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta(matchId));
    const append = store.appendEvent;
    jest
      .spyOn(store, 'appendEvent')
      .mockImplementationOnce(append)
      .mockImplementationOnce(async () => {
        throw new Error('disk full');
      })
      .mockImplementation(append);
    const create = ServerMatchHost.create;
    const created: ServerMatchHost[] = [];
    jest.spyOn(ServerMatchHost, 'create').mockImplementation((...args) => {
      const host = create(...args);
      created.push(host);
      return host;
    });
    const registry = new MatchHostRegistry({ store });
    try {
      expect(await registry.getOrCreate(matchId)).toBeNull();
      expect(created).toHaveLength(1);
      expect(created[0].isClosed()).toBe(true);
      expect(registry.size()).toBe(0);
      expect((await store.getMatchMeta(matchId)).status).toBe('lobby');
      const stored = await store.getEvents(matchId, 0);
      expect(stored.map((event) => [event.sequence, event.type])).toEqual([
        [0, GameEventType.GameCreated],
      ]);

      // The retry builds a fresh host whose GameCreated collides at
      // sequence 0, so it is refused too and the log does not move.
      expect(await registry.getOrCreate(matchId)).toBeNull();
      expect(created).toHaveLength(2);
      expect(created[1].isClosed()).toBe(true);
      expect(registry.size()).toBe(0);
      expect(await store.getEvents(matchId, 0)).toEqual(stored);
      await settle();
      expect(unhandled).toEqual([]);
    } finally {
      registry._reset();
    }
  });

  it('the registry still serves a match whose opening save lands', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(meta('registry-ok'));
    const registry = new MatchHostRegistry({ store });
    try {
      const host = await registry.getOrCreate('registry-ok');
      expect(host).not.toBeNull();
      // Registered only after both opening events are durable.
      expect(await store.getEvents('registry-ok', 0)).toHaveLength(2);
      expect(registry.size()).toBe(1);
    } finally {
      registry._reset();
    }
  });

  it('POST create with a lone-surrogate unit name never serves the match over the socket', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    _setDefaultMatchStoreForTests(store);
    const units = buildDefaultMatchUnitBootstrap('1v1', 6).map((unit, index) =>
      index === 0 ? { ...unit, name: LONE_SURROGATE_NAME } : unit,
    );
    let status = 0;
    let body: { matchId?: string } | undefined;
    const req = {
      method: 'POST',
      headers: { host: 'test.local' },
      query: {},
      body: {
        config: { mapRadius: 6, turnLimit: 8 },
        layout: '1v1',
        displayName: 'Host',
        unitBootstrap: units,
      },
    } as unknown as NextApiRequest;
    const res = {
      status(code: number) {
        status = code;
        return this;
      },
      json(payload: { matchId?: string }) {
        body = payload;
        return this;
      },
      setHeader() {
        return this;
      },
    } as unknown as NextApiResponse;

    await handler(req, res);
    // The POST only records the lobby; the host is built on first socket.
    expect(status).toBe(201);
    const matchId = body?.matchId;
    if (matchId === undefined) throw new Error('create returned no matchId');

    const registry = new MatchHostRegistry({ store });
    const socket = new WireSocket();
    try {
      const bound = await bindMultiplayerSocketConnection({
        socket,
        matchId,
        verifiedPlayerId: 'pid_host',
        connectionKey: 'opening-refused',
        registry,
      });
      await settle();

      expect(unhandled).toEqual([]);
      expect(bound).toBeNull();
      expect(socket.closeCode).toBe(1008);
      expect(socket.sent.map((frame) => frame.kind)).toEqual([
        'Error',
        'Close',
      ]);
      expect(await store.getEvents(matchId, 0)).toEqual([]);
      expect(registry.size()).toBe(0);
    } finally {
      registry._reset();
    }
  });
});
