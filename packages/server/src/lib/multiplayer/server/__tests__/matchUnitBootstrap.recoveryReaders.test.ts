import type {
  IMatchCoopMission,
  IMatchMeta,
} from '@/lib/multiplayer/server/IMatchStore';
/**
 * The stored-match recovery owner takes its readers explicitly: a bound
 * built-in reads its assigned copy through the injected reader, never
 * today's catalog or the global campaign store, and a producer-3 session
 * recovered without a roller never draws on its public `config.seed`.
 * Explicit local rollers (a verifier's dice) are honored as given.
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import * as sqliteService from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';

import type { BoundCatalogDesign } from '../coopMissionAssignedDesign';

import { AssignedCatalogRecoveryError } from '../coopMissionAssignedDesign';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  recoverServerInteractiveSession,
  type RecoveredCoopAssignments,
  recoverStoredMatchSession,
} from '../matchUnitBootstrap';
import { buildHostSession } from '../ServerMatchHostBootstrap';

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});

const PLAYER_REF = 'atlas-as7-d';
const OPPONENT_REF = 'marauder-mad-3r';
const CAMPAIGN = 'campaign-copy';
const DIGEST = 'a'.repeat(64);

const catalog = getNodeCanonicalUnitService();
const lookup = catalog.getByIdSync;
const atlas = lookup(PLAYER_REF)!;
const marauder = lookup(OPPONENT_REF)!;

const bound = (
  design: BoundCatalogDesign['design'],
  digest = DIGEST,
): BoundCatalogDesign => ({
  kind: 'bound',
  unitSource: 'canonical',
  design,
  digest,
});

const entries = buildDefaultMatchUnitBootstrap('1v1', 6);
const playerId = entries.find((entry) => entry.unitRef === PLAYER_REF)!.unitId;
const opponentId = entries.find(
  (entry) => entry.unitRef === OPPONENT_REF,
)!.unitId;

const meta: IMatchMeta = {
  matchId: 'mp-recovery-readers',
  hostPlayerId: 'pid_host',
  playerIds: ['pid_host', 'pid_guest'],
  sideAssignments: [
    { playerId: 'pid_host', side: 'player' },
    { playerId: 'pid_guest', side: 'opponent' },
  ],
  status: 'active',
  createdAt: '2026-12-15T00:00:00.000Z',
  updatedAt: '2026-12-15T00:00:00.000Z',
  config: { mapRadius: 6, turnLimit: 10, fogOfWar: false, optionalRules: [] },
  unitBootstrap: entries,
};

/** The player built-in is bound; the opponent stays on the catalog path. */
const mission: RecoveredCoopAssignments = {
  campaignId: CAMPAIGN,
  assignedCatalogUnits: [
    {
      sessionUnitId: playerId,
      unit: { unitId: playerId, unitRef: PLAYER_REF, unitSource: 'canonical' },
      digest: DIGEST,
    },
  ],
};
const coopMission: IMatchCoopMission = {
  ...mission,
  sessionId: 'session-1',
  missionId: 'mission-1',
  acceptedHead: { branchId: 'root', revision: 1, effectiveGeneration: 1 },
  requestFingerprint: 'fp',
};

let written: IGameEvent[];
let launchedPlayerWeapons: number;

beforeAll(async () => {
  // Launch from the assigned copies: no catalog fetch, no library read.
  const bootstrap = await buildMatchHostBootstrapFromMeta(meta, {
    assignedDesigns: new Map([
      [playerId, bound(atlas)],
      [opponentId, bound(marauder)],
    ]),
  });
  const { session } = buildHostSession(bootstrap);
  written = JSON.parse(JSON.stringify(session.getSession().events));
  launchedPlayerWeapons = session.getUnitWeapons(playerId).length;
}, 60000);

const current = () => hydrateGameSessionFromEvents(meta.matchId, written);
const legacy = () =>
  hydrateGameSessionFromEvents(meta.matchId, historicalBattleEvents(written));

/** Today's catalog lists another design under the bound built-in's ref. */
function changedCatalog(): { readonly reads: string[]; restore(): void } {
  const reads: string[] = [];
  const spy = jest
    .spyOn(catalog, 'getByIdSync')
    .mockImplementation((id, options) => {
      reads.push(id);
      return id === PLAYER_REF ? marauder : lookup(id, options);
    });
  return { reads, restore: () => spy.mockRestore() };
}

let realFetch: typeof globalThis.fetch | undefined;
const fetchSpy = jest.fn(async () => {
  throw new Error('Recovery never fetches');
});

beforeEach(() => {
  jest.mocked(sqliteService.getSQLiteService).mockClear();
  fetchSpy.mockClear();
  realFetch = globalThis.fetch;
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch as typeof fetch;
});

describe('recoverStoredMatchSession readers', () => {
  it('recovers a bound built-in from the injected reader, never a changed catalog or the global store', async () => {
    expect(launchedPlayerWeapons).toBeGreaterThan(0);
    expect(lookup(OPPONENT_REF)!.id).not.toBe(atlas.id);
    const readAssigned = jest.fn(() => bound(atlas));
    const changed = changedCatalog();
    try {
      // Control: an unlisted unit really reads the changed catalog.
      const unbound = await recoverStoredMatchSession(current(), {});
      expect(unbound.getUnitWeapons(playerId).length).not.toBe(
        launchedPlayerWeapons,
      );
      changed.reads.length = 0;

      const recovered = await recoverStoredMatchSession(
        current(),
        { coopMission },
        { readAssigned },
      );
      expect(recovered.getUnitWeapons(playerId)).toHaveLength(
        launchedPlayerWeapons,
      );
      expect(readAssigned).toHaveBeenCalledWith(
        CAMPAIGN,
        expect.objectContaining({ unitId: playerId, unitRef: PLAYER_REF }),
      );
      expect(changed.reads).not.toContain(PLAYER_REF);
      // The unlisted opponent keeps the catalog path.
      expect(changed.reads).toContain(OPPONENT_REF);
    } finally {
      changed.restore();
    }
    expect(sqliteService.getSQLiteService).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses a changed copy without falling back to the catalog or the global store', async () => {
    const changed = changedCatalog();
    try {
      await expect(
        recoverStoredMatchSession(
          current(),
          { coopMission },
          { readAssigned: () => bound(atlas, 'b'.repeat(64)) },
        ),
      ).rejects.toBeInstanceOf(AssignedCatalogRecoveryError);
      await expect(
        recoverServerInteractiveSession(
          current(),
          undefined,
          undefined,
          mission,
          {
            readAssigned: () => ({ kind: 'unbound' }),
          },
        ),
      ).rejects.toBeInstanceOf(AssignedCatalogRecoveryError);
      expect(changed.reads).not.toContain(PLAYER_REF);
    } finally {
      changed.restore();
    }
    expect(sqliteService.getSQLiteService).not.toHaveBeenCalled();
  });

  it('refuses to recover a battle whose unit left the catalog, and names the seat', async () => {
    const spy = jest
      .spyOn(catalog, 'getByIdSync')
      .mockImplementation((id, options) =>
        id === PLAYER_REF ? null : lookup(id, options),
      );
    try {
      await expect(recoverStoredMatchSession(current(), meta)).rejects.toThrow(
        playerId,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('keeps the server campaign store as the default reader', async () => {
    await expect(
      recoverStoredMatchSession(current(), { coopMission }),
    ).rejects.toBeInstanceOf(AssignedCatalogRecoveryError);
    expect(sqliteService.getSQLiteService).toHaveBeenCalled();
  });
});

describe('recovery dice', () => {
  it('never rolls a producer-3 session on its public seed when no roller is given', async () => {
    const direct = await recoverServerInteractiveSession(current());
    expect(direct.getSession().config.seed).toEqual(expect.any(Number));
    expect(() => direct.advancePhase()).toThrow(
      'A recovered match rolls only on its trusted host dice',
    );
    const stored = await recoverStoredMatchSession(current(), {});
    expect(() => stored.advancePhase()).toThrow(
      'A recovered match rolls only on its trusted host dice',
    );
  });

  it('honors an explicit local roller, and older producers keep their reseed rule', async () => {
    const local = jest.fn(() => 4);
    const direct = await recoverServerInteractiveSession(
      current(),
      undefined,
      local,
    );
    expect(() => direct.advancePhase()).not.toThrow();
    expect(local).toHaveBeenCalled();

    const owned = jest.fn(() => 3);
    const stored = await recoverStoredMatchSession(
      current(),
      {},
      { d6Roller: owned },
    );
    expect(() => stored.advancePhase()).not.toThrow();
    expect(owned).toHaveBeenCalled();

    const historical = await recoverServerInteractiveSession(legacy());
    expect(() => historical.advancePhase()).not.toThrow();
    const historicalStored = await recoverStoredMatchSession(legacy(), {});
    expect(() => historicalStored.advancePhase()).not.toThrow();
  });
});
