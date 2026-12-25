/**
 * The rewind owner reads an activated branch path from an explicit campaign
 * read handle, and its defaults still read the global service. Stores are
 * rewound by the production transaction (`rewoundHistoryStores`).
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import Database from 'better-sqlite3';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay';

import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import * as activatedPath from '@/lib/multiplayer/server/history/activatedRewindPath';
import * as rewind from '@/lib/multiplayer/server/ServerMatchHostRewindRebuild';
import * as sqliteService from '@/services/persistence/SQLiteService';
import { GameEventType } from '@/types/gameplay';

import { SqliteLinkReader } from '../../links/sqliteLinkReader';
import { SqliteLinkStore } from '../../links/sqliteLinkTypes';
import {
  buildHistoryStores,
  HOSTED_LIVE,
  type IHistoryStorePaths,
} from './historyStores';
import {
  buildRewoundStores,
  type IRewoundStores,
} from './rewoundHistoryStores';

jest.mock('@/services/persistence/SQLiteService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/persistence/SQLiteService')
  >('@/services/persistence/SQLiteService');
  return { ...actual, getSQLiteService: jest.fn(actual.getSQLiteService) };
});

let dir: string;
let paths: IHistoryStorePaths;
let continued: IRewoundStores;
let live: IGameEvent[];
let scratch = 0;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), 'rewind-copy-reader-'));
  paths = await buildHistoryStores(dir);
  const db = new Database(paths.matchPath, { readonly: true });
  try {
    live = (
      db
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
        )
        .all(HOSTED_LIVE) as { event_json: string }[]
    ).map((row) => JSON.parse(row.event_json) as IGameEvent);
  } finally {
    db.close();
  }
  const target = path.join(dir, 'continued');
  mkdirSync(target);
  continued = await buildRewoundStores(paths, live, HOSTED_LIVE, target, {
    stage: 'continued',
    targetRevision: 2,
  });
}, 240000);

afterAll(() => {
  sqliteService.resetSQLiteService();
  rmSync(dir, { recursive: true, force: true });
});

/** A read-only copy of the rewound campaign store. */
function openCampaignCopy(): Database.Database {
  const target = path.join(dir, `campaign-${(scratch += 1)}.db`);
  copyFileSync(continued.campaignPath, target);
  return new Database(target, { readonly: true, fileMustExist: true });
}

/** Statements the copy reports read-only, nothing else (the link guard). */
const guarded = (db: Database.Database) =>
  new SqliteLinkReader(SqliteLinkStore.Campaign, db).ownerReadHandle();

const ids = (events: readonly IGameEvent[]) => events.map((event) => event.id);

describe('ServerMatchHostRewindRebuild copy reads', () => {
  it('reads the activated path from an explicit handle without the global service', async () => {
    const global = jest.mocked(sqliteService.getSQLiteService);
    global.mockClear();
    global.mockImplementation(() => {
      throw new Error('the global service is not read');
    });
    const db = openCampaignCopy();
    try {
      const activated = await activatedPath.readActivatedRewindPath(
        guarded(db),
        continued.matchId,
      );
      expect(activated).toMatchObject({
        branchId: continued.branchId,
        effectiveGeneration: continued.effectiveGeneration,
        // Version 4 rolls initiative separately from choosing the order.
        throughRevision: 3,
      });
      expect(activated!.events.map((event) => event.sequence)).toEqual([
        0, 1, 2,
      ]);
      // The kept opening is the played opening; the rest is the candidate's.
      expect(ids(activated!.events.slice(0, 2))).toEqual(
        ids(continued.played.slice(0, 2)),
      );
      expect(activated!.events[2]).toMatchObject({
        type: GameEventType.InitiativeRolled,
        payload: { playerRoll: 2, opponentRoll: 12 },
      });
      expect(continued.played[2]).toMatchObject({
        type: GameEventType.InitiativeRolled,
        payload: live[2].payload,
      });
      expect(activated!.events[2].payload).not.toEqual(
        continued.played[2].payload,
      );

      const explicit = await activatedPath.readActivatedBranchGameEvents(
        continued.matchId,
        continued.branchId,
        3,
        guarded(db),
      );
      expect(explicit).toEqual(activated!.events);
      expect(global).not.toHaveBeenCalled();
    } finally {
      db.close();
      global.mockReset();
      global.mockImplementation(
        jest.requireActual<
          typeof import('@/services/persistence/SQLiteService')
        >('@/services/persistence/SQLiteService').getSQLiteService,
      );
    }
  }, 60000);

  it('answers null on a stream without a rewound head', async () => {
    const db = new Database(paths.campaignPath, {
      readonly: true,
      fileMustExist: true,
    });
    try {
      await expect(
        activatedPath.readActivatedRewindPath(guarded(db), HOSTED_LIVE),
      ).resolves.toBeNull();
    } finally {
      db.close();
    }
  }, 60000);

  it('keeps the global default and the production fold on the same path', async () => {
    const db = openCampaignCopy();
    const target = path.join(dir, `restart-${(scratch += 1)}`);
    mkdirSync(target);
    const campaignPath = path.join(target, 'campaign.db');
    const matchPath = path.join(target, 'matches.db');
    copyFileSync(continued.campaignPath, campaignPath);
    copyFileSync(continued.matchPath, matchPath);
    sqliteService.resetSQLiteService();
    sqliteService.getSQLiteService({ path: campaignPath }).initialize();
    const store = new DurableMatchStore({
      path: matchPath,
      capabilityDb: () => sqliteService.getSQLiteService().getDatabase(),
    });
    try {
      const copied = await activatedPath.readActivatedRewindPath(
        guarded(db),
        continued.matchId,
      );
      const global = jest.mocked(sqliteService.getSQLiteService);
      global.mockClear();
      // No handle: the default reads the global service.
      const byDefault = await activatedPath.readActivatedBranchGameEvents(
        continued.matchId,
        continued.branchId,
        copied!.throughRevision,
      );
      expect(global).toHaveBeenCalled();
      expect(byDefault).toEqual(copied!.events);

      const folded = await rewind.tryFoldActivatedRewindBranch(
        store,
        continued.matchId,
      );
      expect(folded?.branchId).toBe(copied!.branchId);
      expect(folded?.session.events).toEqual(copied!.events);
    } finally {
      db.close();
      store.close();
      sqliteService.resetSQLiteService();
    }
  }, 60000);
});
