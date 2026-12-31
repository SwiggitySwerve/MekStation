/**
 * What a launch or a generated scenario stores before the page knows that all
 * of it worked: forces, pilots and a launch's encounter; and when it goes again.
 *
 * RULE: such a record is deleted only when the page that made it says that its
 * work failed, only while every row of it is exactly as it was stored, and only
 * while no other stored record names it. That is judged here, in the
 * transaction that deletes. The page may ask late, or after a lost answer to
 * something that did work, and the record may be the player's own by then.
 * An encounter with a changed force counts as changed. An id taken back is
 * never stored afterwards: its request may still be on the way.
 */
import type Database from 'better-sqlite3';

import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';

import { recordDigest } from '../campaignPersistence/SoloStagingEvidence';
import { getSQLiteService } from '../persistence/SQLiteService';
import { getEncounterRepository } from './EncounterRepository';
import { isNamed, isNamedInMatches } from './generatedOpponent';

type ProvisionalKind = 'encounter' | 'force' | 'pilot';

/** No page still asks about a record this old. */
const FORGET_AFTER_MS = 24 * 60 * 60 * 1000;

function install(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS provisional_records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('encounter', 'force', 'pilot', 'withdrawn')),
    digest TEXT NOT NULL,
    noted_at INTEGER NOT NULL
  )`);
}

/**
 * Notes records as they are now. It belongs in the transaction that stores
 * them, and throws for an id already taken back, so that none of them stays.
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
      'INSERT INTO provisional_records (id, kind, digest, noted_at) VALUES (?, ?, ?, ?)',
    ).run(id, kind, recordDigest(db, kind, id), now);
}

/**
 * Deletes those of the records that the rule above lets go: an encounter before
 * its forces, a force before its pilots. Any other record is left alone, so
 * asking twice does no harm.
 */
export function discardProvisional(ids: readonly string[]): void {
  const db = getSQLiteService().getDatabase();
  // Outside the transaction: a rollback must not take back the tables the
  // repositories note as made.
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  install(db);
  const withdraw = db.prepare(
    "INSERT INTO provisional_records (id, kind, digest, noted_at) VALUES (?, 'withdrawn', '', ?) ON CONFLICT DO NOTHING",
  );
  const now = Date.now();
  db.transaction(() => {
    for (const id of ids) withdraw.run(id, now);
    const noted = db
      .prepare(
        `SELECT id, kind, digest FROM provisional_records
         WHERE kind != 'withdrawn' AND id IN (SELECT value FROM json_each(?))
         ORDER BY kind`,
      )
      .all(JSON.stringify(ids)) as {
      readonly id: string;
      readonly kind: ProvisionalKind;
      readonly digest: string;
    }[];
    const untouched = noted.filter(
      ({ id, kind, digest }) => recordDigest(db, kind, id) === digest,
    );
    const changed = noted.length > untouched.length;
    if (changed && untouched.some(({ kind }) => kind === 'encounter')) return;
    const unused = (some: readonly string[]) =>
      !isNamed(db, some) && !isNamedInMatches(some);
    // Reading every table once is enough unless something is in use.
    const all = unused(untouched.map(({ id }) => id));
    for (const { id, kind } of untouched) {
      if (!all && !unused([id])) continue;
      const deleted =
        kind === 'encounter'
          ? getEncounterRepository().deleteEncounter(id)
          : kind === 'force'
            ? getForceRepository().deleteForce(id)
            : getPilotRepository().delete(id);
      if (!deleted.success) throw new Error(`Cannot delete the unused ${kind}`);
    }
  }).immediate();
}
