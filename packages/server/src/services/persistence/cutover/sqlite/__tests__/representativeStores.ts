/**
 * Builds a campaign database and a separate match database in a temporary
 * directory through the real MekStation stores: `SQLiteService` runs the
 * full migration ladder and `DurableMatchStore` creates its own schema.
 * Both handles stay open, so the newest rows are still in each `-wal`
 * file, the state a copy taken from a stopped but uncheckpointed app sees.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import { Buffer } from 'node:buffer';
import path from 'node:path';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { SQLiteService } from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

const AT = '2026-12-14T00:00:00.000Z';

export const LATEST_DESIGN_ID = 'design-latest';
export const BLOB_BYTES = Buffer.from(
  Array.from({ length: 256 }, (_, index) => index),
);

export interface IRepresentativeStores {
  readonly campaignPath: string;
  readonly matchPath: string;
  readonly campaignDb: () => Database.Database;
  readonly matchDb: () => Database.Database;
  /** Adds one more design so a test can change the source mid-copy. */
  readonly writeAnotherDesign: (id: string) => void;
  readonly close: () => void;
}

function matchMeta(matchId: string): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 8, turnLimit: 20 },
  };
}

function phaseEvent(matchId: string, sequence: number): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: AT,
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as IGameEvent;
}

function insertDesign(db: Database.Database, id: string, versions: number) {
  db.prepare(
    `INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base, era,
       rules_level, data, current_version, created_at, updated_at)
     VALUES (?, ?, ?, 20, 'Inner Sphere', 'Succession Wars', 'Standard', ?, ?, ?, ?)`,
  ).run(id, `Chassis ${id}`, 'LCT-1V', `{"id":"${id}"}`, versions, AT, AT);
  for (let version = 1; version <= versions; version += 1) {
    db.prepare(
      `INSERT INTO unit_versions (id, unit_id, version, data, saved_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(`${id}-v${version}`, id, version, `{"v":${version}}`, AT);
  }
}

export async function buildRepresentativeStores(
  dir: string,
): Promise<IRepresentativeStores> {
  const campaignPath = path.join(dir, 'campaign-source', 'mekstation.db');
  const matchPath = path.join(dir, 'match-source', 'multiplayer-matches.db');

  const campaign = new SQLiteService({ path: campaignPath });
  campaign.initialize();
  const campaignDb = campaign.getDatabase();
  insertDesign(campaignDb, 'design-versioned', 2);
  campaignDb.exec(
    `CREATE TABLE legacy_unknown_blobs (id TEXT PRIMARY KEY, payload BLOB);
     CREATE TABLE legacy_unknown_notes (note TEXT);
     INSERT INTO legacy_unknown_notes VALUES ('kept'), ('kept');`,
  );
  campaignDb
    .prepare('INSERT INTO legacy_unknown_blobs VALUES (?, ?)')
    .run('blob-1', BLOB_BYTES);
  insertDesign(campaignDb, LATEST_DESIGN_ID, 1);

  const match = new DurableMatchStore({
    path: matchPath,
    capabilityDb: () => campaignDb,
  });
  await match.createMatch(matchMeta('match-suspended'), [
    phaseEvent('match-suspended', 1),
  ]);
  await match.appendEvent('match-suspended', phaseEvent('match-suspended', 2));
  await match.appendEvent('match-suspended', phaseEvent('match-suspended', 3));

  let closed = false;
  return {
    campaignPath,
    matchPath,
    campaignDb: () => campaignDb,
    matchDb: () => match.getDatabase(),
    writeAnotherDesign: (id) => insertDesign(campaignDb, id, 1),
    close: () => {
      if (closed) return;
      closed = true;
      // Copies are taken while both handles are open. Closing the last
      // connection lets SQLite fold the WAL back into the main file.
      match.getDatabase().close();
      campaignDb.close();
    },
  };
}
