/**
 * The opponent Generate Scenario made for an encounter, and when it goes.
 *
 * RULE: a generated force and its pilots are deleted only as a newly generated
 * opponent replaces them, and only while their rows are exactly as generated
 * and no stored record names them. Everything else keeps them: a force with no
 * mark (the player's own, or made before the marks), any edit, any other
 * encounter, force, campaign or match holding one of the ids, or a battle
 * launched with them. Records kept only in the browser cannot be read here.
 */
import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';

import type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';
import type { EncounterService } from '@/services/encounter/EncounterService';
import type { IUpdateEncounterInput } from '@/types/encounter';

import { defaultDbPath as matchDbPath } from '@/lib/multiplayer/server/matchDatabaseFile';
import { OPPONENT_CHANGED } from '@/services/encounter/generatedOpponentTarget';
import { getForceRepository } from '@/services/forces/ForceRepository';
import { getPilotRepository } from '@/services/pilots/PilotRepository';

import { recordDigest } from '../campaignPersistence/SoloStagingEvidence';
import { getSQLiteService } from '../persistence/SQLiteService';
import { getEncounterRepository } from './EncounterRepository';
import { takeGeneratedOpponent } from './generatedOpponentRequest';
import { readProvisionalCreationProof } from './provisionalCreationProof';

/** The column saying whose row it is, where an encounter, a force or a pilot owns rows. */
const OWN_ROWS: Readonly<Record<string, string>> = {
  encounters: 'id',
  forces: 'id',
  force_assignments: 'force_id',
  pilots: 'id',
  pilot_abilities: 'pilot_id',
  pilot_kills: 'pilot_id',
  pilot_missions: 'pilot_id',
};

/**
 * Creates the marks table. Its trigger drops the mark of any force on an
 * encounter that is given a game session, so a force that fought is kept even
 * if that encounter is later deleted.
 */
function install(db: Database.Database): void {
  getEncounterRepository().initialize();
  getForceRepository().initialize();
  db.exec(`
    CREATE TABLE IF NOT EXISTS generated_opponents (
      force_id TEXT PRIMARY KEY,
      encounter_id TEXT NOT NULL,
      fingerprint TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS generated_opponents_fought
    AFTER UPDATE OF game_session_id ON encounters
    WHEN NEW.game_session_id IS NOT NULL
    BEGIN
      DELETE FROM generated_opponents WHERE instr(
        COALESCE(NEW.player_force_json, '') || COALESCE(NEW.opponent_force_json, ''),
        force_id
      ) > 0;
    END;
  `);
}

/** The force's pilots and a digest of every row it and they own; undefined if the force is gone. */
function snapshot(db: Database.Database, forceId: string) {
  const forceDigest = recordDigest(db, 'force', forceId);
  if (!forceDigest) return;
  const pilotIds = db
    .prepare(
      'SELECT DISTINCT pilot_id FROM force_assignments WHERE force_id = ? AND pilot_id IS NOT NULL ORDER BY pilot_id',
    )
    .pluck()
    .all(forceId) as string[];
  const pilotDigests = pilotIds.map((id) => recordDigest(db, 'pilot', id));
  return {
    pilotIds,
    forceDigest,
    pilotDigests,
    fingerprint: JSON.stringify([forceDigest, ...pilotDigests]),
  };
}

/** True when any column of any row, other than those of the ids themselves, contains one of the ids. */
export function isNamed(
  db: Database.Database,
  ids: readonly string[],
): boolean {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('generated_opponents', 'provisional_records')",
    )
    .pluck()
    .all() as string[];
  return tables.some((table) => {
    const columns = db.pragma(`table_info("${table}")`) as { name: string }[];
    const holds = columns
      .map(({ name }) => `instr(CAST(held."${name}" AS TEXT), used.value) > 0`)
      .join(' OR ');
    const own = OWN_ROWS[table];
    const others = own
      ? `COALESCE(held."${own}", '') NOT IN (SELECT value FROM json_each(@ids)) AND `
      : '';
    const found = db
      .prepare(
        `SELECT 1 FROM "${table}" AS held WHERE ${others}EXISTS
         (SELECT 1 FROM json_each(@ids) AS used WHERE ${holds}) LIMIT 1`,
      )
      .get({ ids: JSON.stringify(ids) });
    return found !== undefined;
  });
}

/** Hosted matches live in their own database file. */
export function isNamedInMatches(ids: readonly string[]): boolean {
  const path = matchDbPath();
  if (!existsSync(path)) return false;
  const matches = new Database(path, { readonly: true });
  try {
    return isNamed(matches, ids);
  } finally {
    matches.close();
  }
}

/**
 * Judges a replaced opponent once: its mark goes either way, so a force kept
 * now is kept for good. Runs inside the caller's transaction.
 */
function clearReplaced(
  db: Database.Database,
  encounterId: string,
  forceId: string,
): void {
  const fingerprint = db
    .prepare(
      'SELECT fingerprint FROM generated_opponents WHERE force_id = ? AND encounter_id = ?',
    )
    .pluck()
    .get(forceId, encounterId);
  if (fingerprint === undefined) return;
  db.prepare('DELETE FROM generated_opponents WHERE force_id = ?').run(forceId);
  const now = snapshot(db, forceId);
  if (!now || now.fingerprint !== fingerprint) return;
  const ids = [forceId, ...now.pilotIds];
  if (isNamed(db, ids) || isNamedInMatches(ids)) return;
  if (!getForceRepository().deleteForce(forceId).success)
    throw new Error('Cannot delete the replaced opponent force');
  for (const pilotId of now.pilotIds)
    if (!getPilotRepository().delete(pilotId).success)
      throw new Error('Cannot delete a replaced opponent pilot');
}

/**
 * A player can edit a force or pilot while the answer to its creation is
 * still on the way. The encounter may use it, but only original records
 * can be marked for deletion on the next replacement.
 */
function markGenerated(
  db: Database.Database,
  encounterId: string,
  forceId: string,
): void {
  const generated = snapshot(db, forceId);
  if (!generated) throw new Error('Generated opponent not found');
  const original = readProvisionalCreationProof(db);
  const { forceDigest, pilotIds, pilotDigests, fingerprint } = generated;
  if (
    !original('force', forceId, forceDigest) ||
    !pilotIds.every((id, i) => original('pilot', id, pilotDigests[i]))
  )
    return;

  const mark = db
    .prepare(
      'INSERT INTO generated_opponents (force_id, encounter_id, fingerprint) VALUES (?, ?, ?)',
    )
    .run(forceId, encounterId, fingerprint);
  if (mark.changes !== 1) throw new Error('Cannot mark the generated opponent');
}

/**
 * Read the previous opponent under the same write lock that sets the force
 * and map, marks the new opponent and retires the old one. If any step fails,
 * the original encounter and mark must survive for the next try.
 */
export function replaceGeneratedOpponent(
  service: EncounterService,
  encounterId: string,
  forceId: string,
  mapConfig: IUpdateEncounterInput['mapConfig'],
  attemptId?: string,
): IEncounterOperationResult {
  const db = getSQLiteService().getDatabase();
  install(db);
  return db
    .transaction(() => {
      const encounter = service.getEncounter(encounterId);
      const replaced = encounter?.opponentForce?.forceId;
      // A repeat must not reapply the map or mark the player's edits as generated.
      if (replaced === forceId) return { success: true, id: encounterId };
      if (
        // Older pages already assigned their force by PATCH. Their marking
        // request can acknowledge it, but cannot assign it again.
        !attemptId ||
        !encounter ||
        !takeGeneratedOpponent(db, attemptId, encounter, forceId)
      )
        return {
          success: false,
          error: OPPONENT_CHANGED,
        };

      const result = service.setOpponentForce(encounterId, forceId, {
        mapConfig,
      });
      if (!result.success) return result;
      markGenerated(db, encounterId, forceId);
      if (replaced) clearReplaced(db, encounterId, replaced);
      return result;
    })
    .immediate();
}
