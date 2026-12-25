import type Database from 'better-sqlite3';

import type { IKillRecord, IMissionRecord, IPilot } from '@/types/pilot';

import {
  PilotErrorCode,
  type IPilotOperationResult,
} from '@/services/pilots/PilotRepository.types';
import { generateUUID } from '@/utils/uuid';

import { getSQLiteService } from '../persistence/SQLiteService';

function pilotNotFound(pilotId: string): IPilotOperationResult {
  return {
    success: false,
    error: `Pilot ${pilotId} not found`,
    errorCode: PilotErrorCode.NotFound,
  };
}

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

export function recordKill(
  pilotId: string,
  kill: Omit<IKillRecord, 'date'>,
  exists: (id: string) => boolean,
): IPilotOperationResult {
  if (!exists(pilotId)) return pilotNotFound(pilotId);
  return careerWrite(pilotId, 'record kill', (db, now) => {
    db.prepare(
      `
      INSERT INTO pilot_kills (id, pilot_id, target_id, target_name, weapon_used, kill_date, game_id)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      generateUUID(),
      pilotId,
      kill.targetId,
      kill.targetName,
      kill.weaponUsed,
      now,
      kill.gameId,
    );

    db.prepare(
      `
      UPDATE pilots SET total_kills = total_kills + 1, updated_at = ? WHERE id = ?
    `,
    ).run(now, pilotId);
  });
}

export function recordMission(
  pilotId: string,
  mission: Omit<IMissionRecord, 'date'>,
  exists: (id: string) => boolean,
): IPilotOperationResult {
  if (!exists(pilotId)) return pilotNotFound(pilotId);
  return careerWrite(pilotId, 'record mission', (db, now) => {
    db.prepare(
      `
      INSERT INTO pilot_missions (id, pilot_id, game_id, mission_name, mission_date, outcome, xp_earned, kills)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
    ).run(
      generateUUID(),
      pilotId,
      mission.gameId,
      mission.missionName,
      now,
      mission.outcome,
      mission.xpEarned,
      mission.kills,
    );

    const outcomeField =
      mission.outcome === 'victory'
        ? 'victories'
        : mission.outcome === 'defeat'
          ? 'defeats'
          : 'draws';

    db.prepare(
      `
      UPDATE pilots SET 
        missions_completed = missions_completed + 1,
        ${outcomeField} = ${outcomeField} + 1,
        xp = xp + ?,
        total_xp_earned = total_xp_earned + ?,
        updated_at = ?
      WHERE id = ?
    `,
    ).run(mission.xpEarned, mission.xpEarned, now, pilotId);
  });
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
