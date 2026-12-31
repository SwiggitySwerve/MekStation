/**
 * The forces and pilots a launch or a generated scenario stores before their
 * encounter holds them, and when they go again.
 *
 * RULE: such a record is deleted only when the page that made it says that its
 * work failed, only while every row of it is exactly as it was stored, and only
 * while no other stored record names it. That is judged here, in the
 * transaction that deletes. The page may ask late, or after a lost answer to
 * something that did work, and the record may be the player's own by then.
 */
import type Database from 'better-sqlite3';

import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';

import { recordDigest } from '../campaignPersistence/SoloStagingEvidence';
import { getSQLiteService } from '../persistence/SQLiteService';
import { getEncounterRepository } from './EncounterRepository';
import { isNamed, isNamedInMatches } from './generatedOpponent';

type ProvisionalKind = 'force' | 'pilot';

/** No page still asks about a record this old. */
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

function install(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS provisional_records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('force', 'pilot')),
    digest TEXT NOT NULL,
    noted_at INTEGER NOT NULL
  )`);
}

/**
 * Notes records as they are now. It belongs in the transaction that stores
 * them. A record noted before keeps its first note.
 */
export function noteProvisional(
  kind: ProvisionalKind,
  ids: readonly string[],
): void {
  const db = getSQLiteService().getDatabase();
  install(db);
  const now = Date.now();
  db.prepare('DELETE FROM provisional_records WHERE noted_at < ?').run(
    now - FORGET_AFTER_MS,
  );
  for (const id of ids)
    db.prepare(
      'INSERT OR IGNORE INTO provisional_records (id, kind, digest, noted_at) VALUES (?, ?, ?, ?)',
    ).run(id, kind, recordDigest(db, kind, id), now);
}

/**
 * Deletes those of the records that the rule above lets go, a force before the
 * pilots in it. Any other id is left alone, so asking twice does no harm.
 */
export function discardProvisional(ids: readonly string[]): void {
  const db = getSQLiteService().getDatabase();
  // Outside the transaction: a rollback must not take back the tables the
  // repositories note as made.
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  install(db);
  db.transaction(() => {
    const noted = db
      .prepare(
        `SELECT id, kind, digest FROM provisional_records
         WHERE id IN (SELECT value FROM json_each(?)) ORDER BY kind`,
      )
      .all(JSON.stringify(ids)) as {
      readonly id: string;
      readonly kind: ProvisionalKind;
      readonly digest: string;
    }[];
    const untouched = noted.filter(
      ({ id, kind, digest }) => recordDigest(db, kind, id) === digest,
    );
    const unused = (some: readonly string[]) =>
      !isNamed(db, some) && !isNamedInMatches(some);
    // Reading every table once is enough unless something is in use.
    const all = unused(untouched.map(({ id }) => id));
    for (const { id, kind } of untouched) {
      if (!all && !unused([id])) continue;
      const deleted =
        kind === 'force'
          ? getForceRepository().deleteForce(id)
          : getPilotRepository().delete(id);
      if (!deleted.success) throw new Error(`Cannot delete the unused ${kind}`);
    }
  }).immediate();
}
