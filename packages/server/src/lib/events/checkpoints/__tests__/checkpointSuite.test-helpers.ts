/** Fixtures shared by the checkpoint suites. */
import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { sha256Sync } from '@/utils/events/hashUtils';

/** A real hash chain: editing any past event moves every later digest. */
export function chainDigests(
  events: readonly { readonly revision: number }[],
): readonly (string | undefined)[] {
  const chain: (string | undefined)[] = [];
  let previous: string | null = null;
  for (const event of events) {
    previous = sha256Sync(canonicalizeJsonV1({ event, previous }));
    chain[event.revision] = previous;
  }
  return chain;
}

/**
 * Registers a fresh database directory for each test and returns the opener;
 * calling it again after `resetSQLiteService` reopens the same file.
 */
export function useCheckpointDatabase(prefix: string): () => Database.Database {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), prefix));
    dbPath = path.join(dir, 'checkpoints.db');
    resetSQLiteService();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  return () => {
    getSQLiteService({ path: dbPath }).initialize();
    return getSQLiteService().getDatabase();
  };
}
