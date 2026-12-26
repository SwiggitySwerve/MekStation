/**
 * Production binder for per-session quarantine (umbrella 15.4 errata).
 *
 * recoverActiveMatches only quarantines when handed a registry. The
 * host registry now owns that ledger, passes it at boot, keeps the
 * blocked list, and refuses getOrCreate for a quarantined match so the
 * socket path cannot mint an empty host.
 */

jest.mock('@/engine/adapters/CompendiumAdapter', () => {
  const gameplay = jest.requireActual('@/types/gameplay/GameSessionInterfaces');
  const hex = jest.requireActual('@/types/gameplay/HexGridInterfaces');
  return {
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

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { bindMultiplayerSocketConnection } from '../bindMultiplayerSocketConnection';
import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { MatchHostRegistry } from '../MatchHostRegistry';
import { buildDefaultMatchUnitBootstrap } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import {
  isolationLiveHost,
  isolationMatchMeta,
  punchSequenceGap,
} from './matchIsolationFixtures';

/**
 * WHAT: one store with a healthy active match and a gapped twin.
 * WHY: the binder suite has to recover both in the same sweep.
 */
async function seedHealthyAndGapped(): Promise<InMemoryMatchStore> {
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch(isolationMatchMeta('match-healthy'));
  await isolationLiveHost('match-healthy', store);
  const healthyLog = await store.getEvents('match-healthy', 0);
  await store.createMatch(isolationMatchMeta('match-gapped'));
  await punchSequenceGap(store, 'match-gapped', healthyLog);
  return store;
}

/** What a page that connects to the match is told, up to the socket's end. */
async function answerTo(
  registry: MatchHostRegistry,
  matchId: string,
): Promise<{ readonly bound: boolean; readonly frames: IServerMessage[] }> {
  const frames: IServerMessage[] = [];
  const bound = await bindMultiplayerSocketConnection({
    socket: {
      readyState: 1,
      send: (data: string) => void frames.push(JSON.parse(data)),
      close: () => undefined,
      on: () => undefined,
    } as never,
    registry,
    matchId,
    verifiedPlayerId: 'pA',
    logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
  });
  return { bound: bound !== null, frames };
}

const LOAD_FAILED = [
  expect.objectContaining({
    kind: 'Close',
    code: 'INTERNAL_ERROR',
    reason: 'match-load-failed',
  }),
];

describe('a running match that is not in memory', () => {
  /** A stored battle and a registry that has not read it yet. */
  async function storedBattle() {
    const store = await seedHealthyAndGapped();
    return { store, registry: new MatchHostRegistry({ store }) };
  }

  it.each(['getMatchMeta', 'getEvents', 'listActiveMatches'] as const)(
    'can be tried again after one failed %s',
    async (read) => {
      const { store, registry } = await storedBattle();
      jest.spyOn(store, read).mockRejectedValueOnce(new Error('disk busy'));

      const first = await answerTo(registry, 'match-healthy');
      expect(first).toEqual({ bound: false, frames: LOAD_FAILED });

      expect((await answerTo(registry, 'match-healthy')).bound).toBe(true);
    },
  );

  it('is unknown only when the store does not have it', async () => {
    const { store, registry } = await storedBattle();
    const unknown = expect.objectContaining({ code: 'UNKNOWN_MATCH' });
    expect((await answerTo(registry, 'no-such-match')).frames).toEqual([
      unknown,
      unknown,
    ]);
    await store.closeMatch('match-healthy');
    expect((await answerTo(registry, 'match-healthy')).frames).toEqual([
      unknown,
      unknown,
    ]);
  });

  it('is called damaged, not unknown, when its record is', async () => {
    const { registry } = await storedBattle();
    const damaged = expect.objectContaining({ code: 'MATCH_QUARANTINED' });
    expect((await answerTo(registry, 'match-gapped')).frames).toEqual([
      damaged,
      damaged,
    ]);
  });
});

describe('a stored event that is not JSON', () => {
  let directory: string;
  let store: DurableMatchStore;

  beforeEach(async () => {
    directory = await mkdtemp(path.join(tmpdir(), 'unreadable-event-'));
    store = new DurableMatchStore({ path: path.join(directory, 'matches.db') });
    await store.createMatch(isolationMatchMeta('match-healthy'));
    const host = await isolationLiveHost('match-healthy', store);
    await host.whenOpeningSaved();
  });

  afterEach(async () => {
    store.close();
    await rm(directory, { recursive: true, force: true });
  });

  /** Replaces the text of the first event; answers what stood there. */
  function writeFirstEvent(text: string): string {
    const db = new Database(path.join(directory, 'matches.db'));
    try {
      const where = "WHERE match_id = 'match-healthy' AND sequence = 0";
      const before = db
        .prepare(`SELECT event_json FROM mp_match_events ${where}`)
        .pluck()
        .get() as string;
      db.prepare(`UPDATE mp_match_events SET event_json = ? ${where}`).run(
        text,
      );
      return before;
    } finally {
      db.close();
    }
  }

  it.each([false, true])(
    'does not bar the match, which opens once it is repaired (server restarted: %s)',
    async (restarted) => {
      const registry = new MatchHostRegistry({ store });
      const good = writeFirstEvent('{"id": ');
      if (restarted) await registry.recoverActiveMatches();

      for (let tries = 0; tries < 4; tries += 1) {
        expect(await answerTo(registry, 'match-healthy')).toEqual({
          bound: false,
          frames: [
            expect.objectContaining({
              kind: 'Close',
              code: 'INTERNAL_ERROR',
              reason: 'match-record-unreadable',
            }),
          ],
        });
      }

      writeFirstEvent(good);
      expect((await answerTo(registry, 'match-healthy')).bound).toBe(true);
    },
  );
});

describe('MatchHostRegistry quarantine binder', () => {
  it('records a refused match as quarantined and will not mint a fresh host for it', async () => {
    const store = await seedHealthyAndGapped();
    const registry = new MatchHostRegistry({ store });
    const createSpy = jest.spyOn(ServerMatchHost, 'create');

    const boot = await registry.recoverActiveMatches();
    expect(boot.blocked.map((entry) => entry.matchId)).toEqual([
      'match-gapped',
    ]);
    expect(registry.isQuarantined('match-gapped')).toBe(true);

    createSpy.mockClear();
    const refused = await registry.getOrCreate('match-gapped');
    expect(refused).toBeNull();
    expect(createSpy).not.toHaveBeenCalled();

    const served = await registry.getOrCreate('match-healthy');
    expect(served).not.toBeNull();
    expect(served).toBe(registry.get('match-healthy'));
    expect(createSpy).not.toHaveBeenCalled();

    createSpy.mockRestore();
  });

  it('still mints a fresh host for a match that was never recovered and is not quarantined', async () => {
    const store = await seedHealthyAndGapped();
    const lobby = isolationMatchMeta('match-lobby', 'lobby');
    await store.createMatch({
      ...lobby,
      unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 6),
    });
    const registry = new MatchHostRegistry({ store });
    await registry.recoverActiveMatches();

    expect(registry.isQuarantined('match-lobby')).toBe(false);
    expect(registry.get('match-lobby')).toBeNull();

    const createSpy = jest.spyOn(ServerMatchHost, 'create');
    const minted = await registry.getOrCreate('match-lobby');
    expect(minted).not.toBeNull();
    expect(createSpy).toHaveBeenCalled();
    createSpy.mockRestore();
  });

  it('keeps the blocked list visible after boot', async () => {
    const store = await seedHealthyAndGapped();
    const registry = new MatchHostRegistry({ store });
    const boot = await registry.recoverActiveMatches();

    expect(boot.blocked).toHaveLength(1);
    expect(boot.blocked[0]?.matchId).toBe('match-gapped');
    expect(boot.blocked[0]?.reason).toBe('sequence-gap');
  });

  it('an empty store and empty quarantine still mint a host from meta', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    const lobby = isolationMatchMeta('match-fresh', 'lobby');
    await store.createMatch({
      ...lobby,
      unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 6),
    });
    const registry = new MatchHostRegistry({ store });
    const boot = await registry.recoverActiveMatches();

    expect(boot.recovered).toBe(0);
    expect(boot.failed).toBe(0);
    expect(boot.blocked).toEqual([]);

    const minted = await registry.getOrCreate('match-fresh');
    expect(minted).not.toBeNull();
  });
});
