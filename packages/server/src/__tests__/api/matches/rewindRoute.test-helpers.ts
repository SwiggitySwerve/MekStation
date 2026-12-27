/**
 * The durable match the rewind route suites run against: migrated SQLite
 * through `SQLiteService`, real bearer tokens, and events committed through a
 * real `DurableMatchStore` with combat journal mode `enabled` (the test-scoped
 * override), so the S1 mirror writes the journal history, head and genesis
 * branch the routes read (U21).
 */

import type Database from 'better-sqlite3';
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';

import { type IHolder, mintHolder } from '../holders.test-helpers';

/** The revision a seeded match's head is at. */
export const HEAD_REVISION = 4;

export interface IRewindRoom {
  readonly dir: string;
  readonly db: Database.Database;
  readonly store: DurableMatchStore;
  readonly host: IHolder;
  readonly guest: IHolder;
}

/**
 * A temporary database, a new host and guest, and an in-memory match store as
 * the default one, with combat journal mode `enabled`.
 */
export async function openRewindRoom(prefix: string): Promise<IRewindRoom> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  resetSQLiteService();
  const service = getSQLiteService({ path: path.join(dir, 'route.db') });
  service.initialize();
  const db = service.getDatabase();
  const host = await mintHolder('host');
  const guest = await mintHolder('guest');
  const store = new DurableMatchStore({ path: ':memory:' });
  _setDefaultMatchStoreForTests(store);
  _setCombatJournalAuthorityModeForTests('enabled');
  return { dir, db, store, host, guest };
}

export async function closeRewindRoom(
  store: DurableMatchStore,
  dir: string,
): Promise<void> {
  // Restored first so no later suite inherits the mode.
  _setCombatJournalAuthorityModeForTests(null);
  store.close();
  _resetDefaultMatchStore();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
}

/** A phase change of `matchId` whose id and sequence come from `sequence`. */
export function phaseEvent(
  sequence: number,
  matchId: string,
  at: string,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: at,
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Movement,
    payload: {
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    },
  } as unknown as IGameEvent;
}

/** The match's journal head, read the way GET /head reads it. */
export function liveHead(db: Database.Database, matchId: string) {
  return readEffectiveStreamHead(db, new SQLiteEventHistoryBranchStore(db), {
    streamType: 'match',
    streamId: matchId,
  });
}

/**
 * Creates the match of `meta` and commits each of `orders` as one host command,
 * which must leave the head at `HEAD_REVISION` on the baseline branch.
 */
export async function seedRewindMatch(
  { db, store, host }: Pick<IRewindRoom, 'db' | 'store' | 'host'>,
  meta: IMatchMeta,
  orders: readonly (readonly number[])[],
  commandPrefix: string,
): Promise<void> {
  const { matchId, createdAt } = meta;
  await store.createMatch(meta);
  for (const sequences of orders) {
    const committed = await store.appendCommandBatch(matchId, {
      commandId: `${commandPrefix}-${sequences[0]}`,
      actorId: host.playerId,
      expectedRevision: sequences[0],
      events: sequences.map((sequence) =>
        phaseEvent(sequence, matchId, createdAt),
      ),
    });
    expect(committed.kind).toBe('committed');
  }
  expect(liveHead(db, matchId)).toMatchObject({
    branchId: MATCH_BASELINE_BRANCH_ID,
    revision: HEAD_REVISION,
  });
}

/** A request to rewind `matchId` to revision 2 from its seeded head. */
export function rewindBody(
  db: Database.Database,
  matchId: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    targetRevision: 2,
    expectedBranchId: MATCH_BASELINE_BRANCH_ID,
    expectedRevision: HEAD_REVISION,
    expectedDigest: liveHead(db, matchId).digest,
    expectedGeneration: 1,
    ...overrides,
  };
}

/** Calls a rewind route (POST unless `method` says otherwise). */
export async function callRewindRoute(
  handler: (req: NextApiRequest, res: NextApiResponse) => unknown,
  options: {
    readonly id: string;
    readonly body: unknown;
    readonly bearer?: string;
    readonly method?: 'POST' | 'GET';
  },
) {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: options.method ?? 'POST',
    query: { id: options.id },
    body: options.body as Record<string, unknown>,
    ...(options.bearer !== undefined
      ? { headers: { authorization: `Bearer ${options.bearer}` } }
      : {}),
  });
  await handler(req, res);
  return {
    status: res._getStatusCode(),
    json: res._getJSONData() as Record<string, unknown>,
  };
}
