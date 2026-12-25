import type { IPilot } from '@/types/pilot';

import {
  PilotErrorCode,
  type IPilotOperationResult,
} from '@/services/pilots/PilotRepository.types';

import { getSQLiteService } from '../persistence/SQLiteService';

export function addXp(
  pilotId: string,
  amount: number,
  exists: (id: string) => boolean,
): IPilotOperationResult {
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();

  if (!exists(pilotId)) {
    return {
      success: false,
      error: `Pilot ${pilotId} not found`,
      errorCode: PilotErrorCode.NotFound,
    };
  }

  try {
    db.prepare(
      `
      UPDATE pilots SET 
        xp = xp + ?,
        total_xp_earned = total_xp_earned + ?,
        updated_at = ?
      WHERE id = ?
    `,
    ).run(amount, amount, now, pilotId);

    return { success: true, id: pilotId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: `Failed to add XP: ${message}`,
      errorCode: PilotErrorCode.DatabaseError,
    };
  }
}

export function spendXp(
  pilotId: string,
  amount: number,
  getById: (id: string) => IPilot | null,
): IPilotOperationResult {
  const db = getSQLiteService().getDatabase();
  const now = new Date().toISOString();

  const pilot = getById(pilotId);
  if (!pilot) {
    return {
      success: false,
      error: `Pilot ${pilotId} not found`,
      errorCode: PilotErrorCode.NotFound,
    };
  }

  if (!pilot.career || pilot.career.xp < amount) {
    return {
      success: false,
      error: `Insufficient XP. Have ${pilot.career?.xp || 0}, need ${amount}`,
      errorCode: PilotErrorCode.InsufficientXp,
    };
  }

  try {
    db.prepare(
      `
      UPDATE pilots SET xp = xp - ?, updated_at = ? WHERE id = ?
    `,
    ).run(amount, now, pilotId);

    return { success: true, id: pilotId };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return {
      success: false,
      error: `Failed to spend XP: ${message}`,
      errorCode: PilotErrorCode.DatabaseError,
    };
  }
}
