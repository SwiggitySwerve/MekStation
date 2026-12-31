/**
 * What a launch or a generated scenario stores before the page knows that all
 * of it worked: forces, pilots and a launch's encounter; and when it goes again.
 *
 * RULE: a failed attempt can withdraw only its own unchanged, unused records.
 * Judge them once in the transaction that deletes, even when several windows
 * ask or the answer is lost. A later request from that attempt must not store
 * anything. An encounter with a changed force counts as changed.
 */
import type Database from 'better-sqlite3';

import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';

import {
  recordDigest,
  type StagedRecordKind,
} from '../campaignPersistence/SoloStagingEvidence';
import { columnsOf } from '../persistence/sqliteSchema';
import { getSQLiteService } from '../persistence/SQLiteService';
import { getEncounterRepository } from './EncounterRepository';
import { isNamed, isNamedInMatches } from './generatedOpponent';

interface IProvisionalRecord {
  readonly id: string;
  readonly kind: StagedRecordKind;
  readonly digest: string;
}

/** Only old pages without an attempt id stop asking for good after two minutes. */
const FORGET_LEGACY_AFTER_MS = 24 * 60 * 60 * 1000;

function install(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS provisional_records (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('encounter', 'force', 'pilot', 'withdrawn')),
    digest TEXT NOT NULL,
    noted_at INTEGER NOT NULL,
    attempt_id TEXT
  )`);
  if (!columnsOf(db, 'provisional_records').includes('attempt_id'))
    db.exec('ALTER TABLE provisional_records ADD COLUMN attempt_id TEXT');
  db.exec(`
    CREATE INDEX IF NOT EXISTS provisional_attempt ON provisional_records(attempt_id);
    CREATE TABLE IF NOT EXISTS provisional_withdrawals (
      attempt_id TEXT PRIMARY KEY,
      matched INTEGER NOT NULL CHECK (matched IN (0, 1))
    );
  `);
}

/** A new row with the same id can have exactly the old values, even the time. */
function protectReplacements(
  db: Database.Database,
  kind: StagedRecordKind,
): void {
  db.exec(`CREATE TRIGGER IF NOT EXISTS provisional_${kind}_replaced
    AFTER INSERT ON ${kind}s
    WHEN EXISTS (SELECT 1 FROM provisional_records WHERE id = NEW.id AND attempt_id IS NOT NULL)
    BEGIN
      INSERT INTO provisional_withdrawals (attempt_id, matched)
        SELECT attempt_id, 1 FROM provisional_records WHERE id = NEW.id;
      DELETE FROM provisional_records
        WHERE attempt_id = (SELECT attempt_id FROM provisional_records WHERE id = NEW.id);
    END`);
}

/** A finished encounter can be deleted before the failed attempt is heard from.
 * Invalidate the original proof as soon as a battle claims a force. */
function protectFoughtForces(db: Database.Database): void {
  db.exec(`CREATE TRIGGER IF NOT EXISTS provisional_fought
    AFTER UPDATE OF game_session_id ON encounters
    WHEN NEW.game_session_id IS NOT NULL
    BEGIN
      UPDATE provisional_records SET digest = ''
        WHERE attempt_id IS NOT NULL AND id IN (
          NEW.id, json_extract(NEW.player_force_json, '$.forceId'),
          json_extract(NEW.opponent_force_json, '$.forceId')
        );
    END`);
}

/** Undefined until the first withdrawal. Only a matching server answers yes. */
function withdrawal(
  db: Database.Database,
  attemptId: string,
): boolean | undefined {
  const matched = db
    .prepare('SELECT matched FROM provisional_withdrawals WHERE attempt_id = ?')
    .pluck()
    .get(attemptId);
  return matched === undefined ? undefined : matched === 1;
}

/**
 * Notes records as they are now. It belongs in the transaction that stores
 * them, and throws for an id already taken back, so that none of them stays.
 */
export function noteProvisional(
  kind: StagedRecordKind,
  ids: readonly string[],
  attemptId?: string,
): void {
  const db = getSQLiteService().getDatabase();
  install(db);
  const now = Date.now();
  db.prepare(
    'DELETE FROM provisional_records WHERE attempt_id IS NULL AND noted_at < ?',
  ).run(now - FORGET_LEGACY_AFTER_MS);
  if (attemptId) {
    if (withdrawal(db, attemptId) !== undefined)
      throw new Error('This attempt was already withdrawn');
    protectReplacements(db, kind);
    if (kind === 'force') protectFoughtForces(db);
  }
  for (const id of ids)
    db.prepare(
      'INSERT INTO provisional_records (id, kind, digest, noted_at, attempt_id) VALUES (?, ?, ?, ?, ?)',
    ).run(id, kind, recordDigest(db, kind, id), now, attemptId ?? null);
}

/**
 * A withdrawal that reaches the server before its first create still blocks
 * it. Only a server that actually saw the attempt may acknowledge it, since
 * the same address can serve a different database on the next visit.
 */
export function discardProvisional(
  request: { readonly attemptId: string } | { readonly ids: readonly string[] },
): boolean {
  const db = getSQLiteService().getDatabase();
  // Outside the transaction: a rollback must not take back the tables the
  // repositories note as made.
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  return db
    .transaction(() => {
      install(db);
      if ('attemptId' in request) return discardAttempt(db, request.attemptId);
      // Old pages know only record ids and cannot release scoped records.
      const withdraw = db.prepare(
        "INSERT INTO provisional_records (id, kind, digest, noted_at) VALUES (?, 'withdrawn', '', ?) ON CONFLICT DO NOTHING",
      );
      const now = Date.now();
      for (const id of request.ids) withdraw.run(id, now);
      const noted = db
        .prepare(
          `SELECT id, kind, digest FROM provisional_records
           WHERE attempt_id IS NULL AND kind != 'withdrawn'
             AND id IN (SELECT value FROM json_each(?)) ORDER BY kind`,
        )
        .all(JSON.stringify(request.ids)) as IProvisionalRecord[];
      discardUnused(db, noted);
      return true;
    })
    .immediate();
}

/** A lost reply must never make us reconsider a record the player has since released. */
function discardAttempt(db: Database.Database, attemptId: string): boolean {
  const judged = withdrawal(db, attemptId);
  if (judged !== undefined) return judged;
  const noted = db
    .prepare(
      'SELECT id, kind, digest FROM provisional_records WHERE attempt_id = ? ORDER BY kind',
    )
    .all(attemptId) as IProvisionalRecord[];
  const matched = noted.length > 0;
  db.prepare(
    'INSERT INTO provisional_withdrawals (attempt_id, matched) VALUES (?, ?)',
  ).run(attemptId, Number(matched));
  if (matched) {
    discardUnused(db, noted);
    db.prepare('DELETE FROM provisional_records WHERE attempt_id = ?').run(
      attemptId,
    );
  }
  return matched;
}

/** The encounter goes before its forces, a force before its pilots. */
function discardUnused(
  db: Database.Database,
  noted: readonly IProvisionalRecord[],
): void {
  const untouched = noted.filter(
    ({ id, kind, digest }) => recordDigest(db, kind, id) === digest,
  );
  if (!untouched.length) return;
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
}
