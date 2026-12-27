/**
 * Match Log Service
 *
 * Persistence layer for `IPostBattleReport`, in the `match_logs` table.
 * A report without a known version is refused. The version inside the
 * report decides, not the column.
 */

import type Database from 'better-sqlite3';

import type { MatchLogSummary } from '@/types/gameplay/MatchLogSummary';

import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  POST_BATTLE_REPORT_VERSION,
  type IPostBattleReport,
} from '@/utils/gameplay/postBattleReport';

export type MatchLogReadResult =
  | { readonly kind: 'ok'; readonly report: IPostBattleReport }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'unversioned' }
  | { readonly kind: 'unsupported_version'; readonly version: number };

function getMatchLogDatabase(): Database.Database {
  const service = getSQLiteService();
  if (!service.isInitialized()) {
    service.initialize();
  }
  return service.getDatabase();
}

/** Saving the same match again replaces the row. */
export function persistMatchLog(report: IPostBattleReport): string {
  if (report.version !== POST_BATTLE_REPORT_VERSION) {
    throw new Error(
      `unsupported report version ${report.version}, this build supports ${POST_BATTLE_REPORT_VERSION}`,
    );
  }
  const db = getMatchLogDatabase();
  const stmt = db.prepare(
    `INSERT OR REPLACE INTO match_logs
       (id, version, winner, reason, turn_count, payload, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  stmt.run(
    report.matchId,
    report.version,
    report.winner,
    report.reason,
    report.turnCount,
    JSON.stringify(report),
    Date.now(),
  );
  return report.matchId;
}

/** The `version` column is only a filter; the stored report is checked. */
export function readMatchLog(id: string): MatchLogReadResult {
  const db = getMatchLogDatabase();
  const row = db
    .prepare('SELECT payload FROM match_logs WHERE id = ?')
    .get(id) as { payload: string } | undefined;
  if (!row) return { kind: 'not_found' };
  return parseStoredMatchLog(row.payload);
}

/** Use the same version handshake when inspecting an isolated database copy. */
export function parseStoredMatchLog(payload: string): MatchLogReadResult {
  let parsed: Partial<IPostBattleReport>;
  try {
    parsed = JSON.parse(payload) as Partial<IPostBattleReport>;
  } catch {
    // Corrupt JSON in storage — treat as unversioned so the API
    // route returns the same 400 surface as a missing-version blob.
    return { kind: 'unversioned' };
  }
  if (typeof parsed.version !== 'number') {
    return { kind: 'unversioned' };
  }
  if (parsed.version !== POST_BATTLE_REPORT_VERSION) {
    return { kind: 'unsupported_version', version: parsed.version };
  }
  return { kind: 'ok', report: parsed as IPostBattleReport };
}

/**
 * List recent match logs (newest first). Excludes the `payload`
 * blob so the list endpoint stays fast even with thousands of
 * rows. `GET /api/matches` serves these to the games list.
 */
export function listMatchLogs(limit = 50): readonly MatchLogSummary[] {
  const db = getMatchLogDatabase();
  const rows = db
    .prepare(
      `SELECT id, version, winner, reason, turn_count AS turnCount, created_at AS createdAt
         FROM match_logs
         ORDER BY created_at DESC
         LIMIT ?`,
    )
    .all(limit) as MatchLogSummary[];
  return rows;
}
