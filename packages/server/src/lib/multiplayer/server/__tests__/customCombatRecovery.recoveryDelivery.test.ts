/**
 * A host that `recoverActiveMatches` rebuilt from SQLite after a cold reopen,
 * with both saved designs deleted from the library first, redacts for owner,
 * opponent and spectator as the live host did.
 * `customConstructionTransport.test.ts` covers only a reconnect to a live
 * host.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { REPLAY_FIDELITY_READER_MAX_VERSION } from '@/types/gameplay/ReplayFidelityVersion';
import { defaultSeats } from '@/types/multiplayer/Lobby';

import { DurableMatchStore } from '../DurableMatchStore';
import { recoverActiveMatches } from '../MatchRecovery';
import { buildMatchHostBootstrapFromMeta } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { snapshotIds, unitFieldIds } from './constructionScanners.test-helpers';
import { createdPayload, persistCustomUnit } from './customAtlas.test-helpers';
import { RecordingSocket } from './recordingSocket.test-helpers';

const AT = '3025-09-09T00:00:00.000Z';
const MATCH_ID = 'custom-combat-recovery-delivery';

type Viewer = 'owner' | 'opponent' | 'watcher';
const VIEWERS: readonly Viewer[] = ['owner', 'opponent', 'watcher'];

let dir = '';
let sqlitePath = '';
let matchDbPath = '';
let store: DurableMatchStore;

function matchMeta(ownerRef: string, opponentRef: string): IMatchMeta {
  const seats = addSpectatorSeat(
    defaultSeats('1v1').map((seat, index) => ({
      ...seat,
      occupant: {
        playerId: index === 0 ? 'owner' : 'opponent',
        displayName: index === 0 ? 'Owner' : 'Opponent',
      },
    })),
    { playerId: 'watcher', displayName: 'Watcher' },
  );
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'owner',
    playerIds: ['owner', 'opponent'],
    sideAssignments: [
      { playerId: 'owner', side: 'player' },
      { playerId: 'opponent', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5, fogOfWar: true },
    layout: '1v1',
    seats,
    unitBootstrap: [
      {
        unitId: 'owner-unit',
        unitRef: ownerRef,
        side: 'player',
        pilotRef: 'owner-pilot',
        startHex: { q: -2, r: 0 },
      },
      {
        unitId: 'opponent-unit',
        unitRef: opponentRef,
        side: 'opponent',
        pilotRef: 'opponent-pilot',
        startHex: { q: 2, r: 0 },
      },
    ],
  };
}

interface IPrivateConstruction {
  readonly snapshots: string[];
  readonly weaponLocations: string[];
  readonly ammoConstruction: string[];
  readonly criticalSlotManifests: string[];
}

/** What each audience actually receives on its join-replay stream. */
async function deliveredPrivateConstruction(
  host: ServerMatchHost,
): Promise<Record<Viewer, IPrivateConstruction>> {
  const delivered = {} as Record<Viewer, IPrivateConstruction>;
  for (const viewer of VIEWERS) {
    const socket = new RecordingSocket();
    expect(await host.admitSocket(socket, viewer)).not.toBeNull();
    await host.handleSessionJoin(
      socket,
      viewer,
      undefined,
      undefined,
      undefined,
      REPLAY_FIDELITY_READER_MAX_VERSION,
    );
    expect(socket.frames.some((message) => message.kind === 'ReplayEnd')).toBe(
      true,
    );
    delivered[viewer] = {
      snapshots: snapshotIds(socket.frames),
      weaponLocations: unitFieldIds(socket.frames, 'weaponLocationById'),
      ammoConstruction: unitFieldIds(socket.frames, 'ammoConstruction'),
      criticalSlotManifests: unitFieldIds(
        socket.frames,
        'criticalSlotManifest',
      ),
    };
  }
  return delivered;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'custom-combat-recovery-stream-'));
  sqlitePath = path.join(dir, 'mekstation.db');
  matchDbPath = path.join(dir, 'matches.db');
  resetUnitRepository();
  resetSQLiteService();
  getSQLiteService({ path: sqlitePath }).initialize();
  store = new DurableMatchStore({ path: matchDbPath });
});

afterEach(async () => {
  store.close();
  resetUnitRepository();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('the recovery delivery stream redacts like the live one', () => {
  it('serves owner, opponent and spectator the same redaction after recovery', async () => {
    const ownerRef = persistCustomUnit('AS7-OWNER', 30);
    const opponentRef = persistCustomUnit('AS7-OPPONENT', 24);
    const meta = matchMeta(ownerRef, opponentRef);
    await store.createMatch(meta);

    const live = ServerMatchHost.create(
      MATCH_ID,
      store,
      await buildMatchHostBootstrapFromMeta(meta),
    );
    await live.whenOpeningSaved();
    expect(
      snapshotIds(createdPayload(await store.getEvents(MATCH_ID))),
    ).toEqual([ownerRef, opponentRef]);

    // Captured, not yet asserted: the recovered delivery is compared first.
    const liveDelivery = await deliveredPrivateConstruction(live);

    // Delete both designs: a recovery stream that reached the mutable
    // library rather than the recorded history would now serve nothing.
    expect(getUnitRepository().delete(ownerRef).success).toBe(true);
    expect(getUnitRepository().delete(opponentRef).success).toBe(true);

    // Cold reopen - nothing in an open handle may answer for this.
    store.close();
    resetUnitRepository();
    resetSQLiteService();
    getSQLiteService({ path: sqlitePath }).initialize();
    store = new DurableMatchStore({ path: matchDbPath });

    const recovered = await recoverActiveMatches(store);
    expect(recovered.failed).toEqual([]);
    const host = recovered.hosts.get(MATCH_ID);
    expect(host).toBeDefined();

    // Boot recovery released the crash-leftover spectator seat; the watcher
    // registers again (REST spectate) before attaching.
    await store.updateMatchMeta(MATCH_ID, {
      seats: addSpectatorSeat(
        (await store.getMatchMeta(MATCH_ID)).seats ?? [],
        { playerId: 'watcher', displayName: 'Watcher' },
      ),
    });

    const recoveredDelivery = await deliveredPrivateConstruction(host!);
    expect(recoveredDelivery).toEqual({
      owner: {
        snapshots: [ownerRef],
        weaponLocations: ['owner-unit'],
        ammoConstruction: ['owner-unit'],
        criticalSlotManifests: ['owner-unit'],
      },
      opponent: {
        snapshots: [opponentRef],
        weaponLocations: ['opponent-unit'],
        ammoConstruction: ['opponent-unit'],
        criticalSlotManifests: ['opponent-unit'],
      },
      watcher: {
        snapshots: [],
        weaponLocations: [],
        ammoConstruction: [],
        criticalSlotManifests: [],
      },
    });
    // ... and that is exactly what the live host sent the same three.
    expect(recoveredDelivery).toEqual(liveDelivery);

    // Redaction is per-delivery, never destructive: the durable history
    // the recovered host replays from still carries both snapshots, weapon
    // locations, and ammo construction.
    const storedCreated = createdPayload(await store.getEvents(MATCH_ID));
    expect(snapshotIds(storedCreated)).toEqual([ownerRef, opponentRef]);
    expect(unitFieldIds(storedCreated, 'weaponLocationById')).toEqual([
      'owner-unit',
      'opponent-unit',
    ]);
    expect(unitFieldIds(storedCreated, 'ammoConstruction')).toEqual([
      'owner-unit',
      'opponent-unit',
    ]);
  });
});
