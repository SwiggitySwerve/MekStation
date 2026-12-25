/**
 * Pilot Repository
 *
 * Data access layer for pilots stored in SQLite.
 * Handles CRUD operations for persistent pilots.
 */

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { buildUpdateQuery } from '@/services/pilots/PilotRepository.queries';
import {
  PilotErrorCode,
  type IPilotOperationResult,
} from '@/services/pilots/PilotRepository.types';
import {
  canTransitionPilotStatus,
  INVALID_PILOT_STATUS_ERROR,
  parsePilotStatus,
  PILOT_REVIVAL_ERROR,
} from '@/services/pilots/pilotStatus';
import {
  type IPilot,
  type IKillRecord,
  type IMissionRecord,
  type IPilotAbilityDesignation,
  type IPilotWithHistory,
  type ICreatePilotOptions,
  PilotStatus,
  DEFAULT_PILOT_SKILLS,
} from '@/types/pilot';
import { generateUUID } from '@/utils/uuid';

import { pilotsNamedByCampaigns } from '../campaignPersistence/CampaignRosterPilotReads';
import { getSQLiteService } from '../persistence/SQLiteService';
import * as careerOps from './PilotRepository.career';
import {
  encodeDesignation,
  readPilot,
  rowsToPilots,
  type PilotRow,
} from './PilotRepository.helpers';

function databaseErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof (error as { message: unknown }).message === 'string' &&
    (error as { message: string }).message.length > 0
  ) {
    return (error as { message: string }).message;
  }
  return 'Unknown error';
}

// =============================================================================
// Result Types
// =============================================================================

// Re-exported from PilotRepository.types so existing consumers that import
// these from `@/services/pilots/PilotRepository` (or via the pilots barrel
// index) keep working unchanged.
export { PilotErrorCode };
export type { IPilotOperationResult };

// =============================================================================
// Repository Interface
// =============================================================================

export interface IPilotRepository {
  create(options: ICreatePilotOptions): IPilotOperationResult;
  update(id: string, updates: Partial<IPilot>): IPilotOperationResult;
  delete(id: string): IPilotOperationResult;
  getById(id: string): IPilotWithHistory | null;
  /** Pilots without their kill and mission records. */
  list(): readonly IPilot[];
  listByStatus(status: PilotStatus): readonly IPilot[];
  exists(id: string): boolean;
  /** Whether the stored records still show a pilot being created. */
  isInCreation(id: string): boolean;
  addAbility(
    pilotId: string,
    abilityId: string,
    gameId?: string,
    designation?: IPilotAbilityDesignation,
    xpSpent?: number,
  ): IPilotOperationResult;
  removeAbility(pilotId: string, abilityId: string): IPilotOperationResult;
  /**
   * Refund XP without inflating totalXpEarned. Used by the SPA editor
   * removal flow during pilot creation — the pilot earned the XP once,
   * and an undone purchase should not inflate the lifetime counter.
   */
  refundXp(pilotId: string, amount: number): IPilotOperationResult;
  recordKill(
    pilotId: string,
    kill: Omit<IKillRecord, 'date'>,
  ): IPilotOperationResult;
  recordMission(
    pilotId: string,
    mission: Omit<IMissionRecord, 'date'>,
  ): IPilotOperationResult;
  addXp(pilotId: string, amount: number): IPilotOperationResult;
  spendXp(pilotId: string, amount: number): IPilotOperationResult;
}

// =============================================================================
// Repository Implementation
// =============================================================================

export class PilotRepository implements IPilotRepository {
  /**
   * Create a new pilot
   */
  create = (options: ICreatePilotOptions): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();
    const id = `pilot-${generateUUID()}`;

    const skills = options.skills || DEFAULT_PILOT_SKILLS;

    try {
      const insertPilot = db.prepare(`
        INSERT INTO pilots (
          id, name, callsign, affiliation, portrait, background,
          type, status, gunnery, piloting, wounds,
          missions_completed, victories, defeats, draws, total_kills,
          xp, total_xp_earned, rank, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      insertPilot.run(
        id,
        options.identity.name,
        options.identity.callsign || null,
        options.identity.affiliation || null,
        options.identity.portrait || null,
        options.identity.background || null,
        options.type,
        PilotStatus.Active,
        skills.gunnery,
        skills.piloting,
        0, // wounds
        0, // missions_completed
        0, // victories
        0, // defeats
        0, // draws
        0, // total_kills
        options.startingXp || 0,
        options.startingXp || 0,
        options.rank || null,
        now,
        now,
      );

      // Add initial abilities if provided
      if (options.abilityIds && options.abilityIds.length > 0) {
        const insertAbility = db.prepare(`
          INSERT INTO pilot_abilities (id, pilot_id, ability_id, acquired_date, acquired_game_id)
          VALUES (?, ?, ?, ?, NULL)
        `);

        for (const abilityId of options.abilityIds) {
          insertAbility.run(generateUUID(), id, abilityId, now);
        }
      }

      return { success: true, id };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to create pilot: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  /**
   * Update an existing pilot
   */
  update = (id: string, updates: Partial<IPilot>): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    if (!this.exists(id)) {
      return {
        success: false,
        error: `Pilot ${id} not found`,
        errorCode: PilotErrorCode.NotFound,
      };
    }

    try {
      if ('status' in updates) {
        const status = parsePilotStatus(updates.status);
        if (status === null) {
          return {
            success: false,
            error: INVALID_PILOT_STATUS_ERROR,
            errorCode: PilotErrorCode.ValidationError,
          };
        }
        const pilot = this.getById(id);
        if (pilot && !canTransitionPilotStatus(pilot.status, status)) {
          return {
            success: false,
            error: PILOT_REVIVAL_ERROR,
            errorCode: PilotErrorCode.ValidationError,
          };
        }
      }
      const { fields, values } = buildUpdateQuery(updates, now);

      if (fields.length === 0) {
        return { success: true, id };
      }

      values.push(id);

      const sql = `UPDATE pilots SET ${fields.join(', ')} WHERE id = ?`;
      db.prepare(sql).run(...values);

      return { success: true, id };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to update pilot: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  /**
   * Delete a pilot
   */
  delete = (id: string): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();

    if (!this.exists(id)) {
      return {
        success: false,
        error: `Pilot ${id} not found`,
        errorCode: PilotErrorCode.NotFound,
      };
    }

    try {
      db.prepare('DELETE FROM pilots WHERE id = ?').run(id);
      return { success: true, id };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to delete pilot: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  /**
   * Get a pilot by ID
   */
  getById = (id: string): IPilotWithHistory | null =>
    readPilot(getSQLiteService().getDatabase(), id);

  /**
   * List all pilots
   */
  list = (): readonly IPilot[] => {
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare('SELECT * FROM pilots ORDER BY name')
      .all() as PilotRow[];
    return rowsToPilots(rows, db);
  };

  listByStatus = (status: PilotStatus): readonly IPilot[] => {
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare('SELECT * FROM pilots WHERE status = ? ORDER BY name')
      .all(status) as PilotRow[];
    return rowsToPilots(rows, db);
  };

  /**
   * Check if a pilot exists
   */
  exists = (id: string): boolean => {
    const db = getSQLiteService().getDatabase();
    const result = db.prepare('SELECT 1 FROM pilots WHERE id = ?').get(id);
    return result !== undefined;
  };

  /**
   * Creation lasts until the pilot has a service record (a mission, a kill, a
   * campaign battle or an award) or a saved campaign names them on its roster.
   * Read from the database only; a request cannot claim it.
   */
  isInCreation = (id: string): boolean => {
    const db = getSQLiteService().getDatabase();
    const unproven = db
      .prepare(
        `SELECT 1 FROM pilots WHERE id = ? AND missions_completed = 0
         AND total_kills = 0 AND battle_records = '[]' AND awards = '[]'`,
      )
      .get(id);
    return unproven !== undefined && !pilotsNamedByCampaigns(db, [id]).has(id);
  };

  /**
   * Add an ability to a pilot. Phase 5 Wave 2a accepts an optional
   * designation payload + xpSpent so the editor can record the exact cost
   * paid (for refunds) and the option chosen (for record sheet display).
   */
  addAbility = (
    pilotId: string,
    abilityId: string,
    gameId?: string,
    designation?: IPilotAbilityDesignation,
    xpSpent?: number,
  ): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    if (!this.exists(pilotId)) {
      return {
        success: false,
        error: `Pilot ${pilotId} not found`,
        errorCode: PilotErrorCode.NotFound,
      };
    }

    try {
      // Wave 2b — JSON-encode the typed designation body so the storage
      // shape matches the discriminated union without a schema change.
      const encoded = encodeDesignation(designation);
      db.prepare(
        `
        INSERT INTO pilot_abilities (
          id, pilot_id, ability_id, acquired_date, acquired_game_id,
          designation_kind, designation_value, xp_spent
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      ).run(
        generateUUID(),
        pilotId,
        abilityId,
        now,
        gameId || null,
        encoded.kind,
        encoded.value,
        xpSpent ?? null,
      );

      return { success: true, id: pilotId };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to add ability: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  /**
   * Refund XP without inflating `total_xp_earned`. Mirror of `addXp` but
   * only touches the spendable pool — used by SPA removal during creation
   * so the pilot's lifetime XP counter stays honest.
   */
  refundXp = (pilotId: string, amount: number): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();

    if (!this.exists(pilotId)) {
      return {
        success: false,
        error: `Pilot ${pilotId} not found`,
        errorCode: PilotErrorCode.NotFound,
      };
    }

    try {
      db.prepare(
        'UPDATE pilots SET xp = xp + ?, updated_at = ? WHERE id = ?',
      ).run(amount, now, pilotId);
      return { success: true, id: pilotId };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to refund XP: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  /**
   * Remove an ability from a pilot
   */
  removeAbility = (
    pilotId: string,
    abilityId: string,
  ): IPilotOperationResult => {
    const db = getSQLiteService().getDatabase();

    try {
      db.prepare(
        'DELETE FROM pilot_abilities WHERE pilot_id = ? AND ability_id = ?',
      ).run(pilotId, abilityId);
      return { success: true, id: pilotId };
    } catch (error) {
      const message = databaseErrorMessage(error);
      return {
        success: false,
        error: `Failed to remove ability: ${message}`,
        errorCode: PilotErrorCode.DatabaseError,
      };
    }
  };

  recordKill = (
    pilotId: string,
    kill: Omit<IKillRecord, 'date'>,
  ): IPilotOperationResult => {
    return careerOps.recordKill(pilotId, kill, this.exists.bind(this));
  };

  recordMission = (
    pilotId: string,
    mission: Omit<IMissionRecord, 'date'>,
  ): IPilotOperationResult => {
    return careerOps.recordMission(pilotId, mission, this.exists.bind(this));
  };

  addXp = (pilotId: string, amount: number): IPilotOperationResult => {
    return careerOps.addXp(pilotId, amount, this.exists.bind(this));
  };

  spendXp = (pilotId: string, amount: number): IPilotOperationResult => {
    return careerOps.spendXp(pilotId, amount, this.getById.bind(this));
  };

  // =============================================================================
  // Private Helpers
  // =============================================================================
}

// Singleton instance
const pilotRepositoryFactory: SingletonFactory<PilotRepository> =
  createSingleton((): PilotRepository => new PilotRepository());

/**
 * Get or create the PilotRepository singleton
 */
export function getPilotRepository(): PilotRepository {
  return pilotRepositoryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetPilotRepository(): void {
  pilotRepositoryFactory.reset();
}
