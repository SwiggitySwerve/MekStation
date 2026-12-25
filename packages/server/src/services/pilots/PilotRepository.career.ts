import type Database from 'better-sqlite3';

import type { IPilot } from '@/types/pilot';

import {
  PilotErrorCode,
  type IPilotOperationResult,
  pilotNotFound,
} from '@/services/pilots/PilotRepository.types';

import { getSQLiteService } from '../persistence/SQLiteService';

/** Runs one career write with a shared timestamp; a throw becomes a refusal. */
function careerWrite(
  pilotId: string,
  action: string,
  write: (db: Database.Database, now: string) => void,
): IPilotOperationResult {
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();
  try {
    write(db, now);
    return { success: true, id: pilotId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: `Failed to ${action}: ${message}`,
      errorCode: PilotErrorCode.DatabaseError,
    };
  }
}

export function addXp(
  pilotId: string,
  amount: number,
  exists: (id: string) => boolean,
): IPilotOperationResult {
  if (!exists(pilotId)) return pilotNotFound(pilotId);
  return careerWrite(pilotId, 'add XP', (db, now) => {
    db.prepare(
      `
      UPDATE pilots SET 
        xp = xp + ?,
        total_xp_earned = total_xp_earned + ?,
        updated_at = ?
      WHERE id = ?
    `,
    ).run(amount, amount, now, pilotId);
  });
}

export function spendXp(
  pilotId: string,
  amount: number,
  getById: (id: string) => IPilot | null,
): IPilotOperationResult {
  const pilot = getById(pilotId);
  if (!pilot) return pilotNotFound(pilotId);

  if (!pilot.career || pilot.career.xp < amount) {
    return {
      success: false,
      error: `Insufficient XP. Have ${pilot.career?.xp || 0}, need ${amount}`,
      errorCode: PilotErrorCode.InsufficientXp,
    };
  }

  return careerWrite(pilotId, 'spend XP', (db, now) => {
    db.prepare(
      `
      UPDATE pilots SET xp = xp - ?, updated_at = ? WHERE id = ?
    `,
    ).run(amount, now, pilotId);
  });
}
