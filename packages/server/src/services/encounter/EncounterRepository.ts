import type { IEncounterSessionLinkOptions } from '@/services/encounter/EncounterLifecycle';
import type {
  ICreateEncounterInput,
  IEncounter,
  IUpdateEncounterInput,
} from '@/types/encounter';
import type { IGameEvent } from '@/types/gameplay';

import { readEncounterRules } from '@/lib/campaign/authority/encounterRules';
import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import { encounterTransitionError } from '@/services/encounter/EncounterLifecycle';
import {
  EncounterErrorCode,
  type IEncounterOperationResult,
} from '@/services/encounter/encounterOperationResult';
import {
  type IEncounterRepository,
  type IEncounterWithRawForceIds,
} from '@/services/encounter/EncounterRepository.types';
import { setEncounterCascadeHook } from '@/services/forces/ForceRepository.cascade';
import { EncounterStatus } from '@/types/encounter';
import { generateUUID } from '@/utils/uuid';

import { hasSoloBattle } from '../campaignPersistence/SoloBattleStore';
import { getSQLiteService } from '../persistence/SQLiteService';
import {
  canPublishEncounter,
  encounterOpeningError,
  hasOrdinaryBattle,
} from './EncounterBattleOpening';
import {
  buildEncounterUpdateParts,
  clearEncounterForceReferenceRows,
  extractRawForceIds,
  insertEncounterRow,
  recalculateEncounterStatus,
  rowToEncounter,
} from './EncounterRepository.helpers';
import { writeEncounterStatus } from './encounterStatusWrite';
import { readLinkedEncounterId } from './hostedEncounterCompletion';
import { isHostedEncounterLink } from './HostedEncounterLink';

export { EncounterErrorCode };
export type {
  IEncounterRepository,
  IEncounterWithRawForceIds,
} from '@/services/encounter/EncounterRepository.types';
export type { IEncounterOperationResult } from '@/services/encounter/encounterOperationResult';

interface EncounterRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  template: string | null;
  player_force_json: string | null;
  opponent_force_json: string | null;
  opfor_config_json: string | null;
  map_config_json: string;
  victory_conditions_json: string;
  optional_rules_json: string;
  game_session_id: string | null;
  created_at: string;
  updated_at: string;
}

export class EncounterRepository implements IEncounterRepository {
  private initialized = false;

  initialize = (): void => {
    if (this.initialized) return;
    const db = getSQLiteService().getDatabase();
    db.exec(`
      CREATE TABLE IF NOT EXISTS encounters (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        template TEXT,
        player_force_json TEXT,
        opponent_force_json TEXT,
        opfor_config_json TEXT,
        map_config_json TEXT NOT NULL,
        victory_conditions_json TEXT NOT NULL,
        optional_rules_json TEXT NOT NULL DEFAULT '[]',
        game_session_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_encounters_status ON encounters(status)`,
    );
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_encounters_game_session ON encounters(game_session_id)`,
    );
    this.initialized = true;
  };

  createEncounter = (
    input: ICreateEncounterInput,
  ): IEncounterOperationResult => {
    this.initialize();
    const now = new Date().toISOString();

    try {
      if (input.hostedMatchId)
        return this.hostedEncounter(input, input.hostedMatchId, now);
      const id = `encounter-${generateUUID()}`;
      insertEncounterRow(input, id, now);
      return { success: true, id };
    } catch (error) {
      return this.databaseError(error);
    }
  };

  /**
   * The one encounter of a hosted match: the one already linked to it, else
   * the row whose id is derived from the match id, inserted if missing.
   */
  private hostedEncounter(
    input: ICreateEncounterInput,
    matchId: string,
    now: string,
  ): IEncounterOperationResult {
    const db = getSQLiteService().getDatabase();
    return db
      .transaction((): IEncounterOperationResult => {
        const linked = readLinkedEncounterId(db, matchId);
        if (linked) return { success: true, id: linked };
        const id = `encounter-${matchId}`;
        if (!this.getRowById(id)) insertEncounterRow(input, id, now);
        return { success: true, id };
      })
      .immediate();
  }

  getEncounterById = (id: string): IEncounter | null => {
    const row = this.getRowById(id);
    return row ? rowToEncounter(row) : null;
  };

  getEncounterWithRawIds = (id: string): IEncounterWithRawForceIds | null => {
    const row = this.getRowById(id);
    return row ? extractRawForceIds(row) : null;
  };

  getAllEncounters = (): readonly IEncounter[] => {
    return this.getOrderedRows().map((row) => rowToEncounter(row));
  };

  getAllEncountersWithRawIds = (): readonly IEncounterWithRawForceIds[] => {
    return this.getOrderedRows().map((row) => extractRawForceIds(row));
  };

  getEncountersByStatus = (status: EncounterStatus): readonly IEncounter[] => {
    this.initialize();
    const db = getSQLiteService().getDatabase();
    const rows = db
      .prepare(
        'SELECT * FROM encounters WHERE status = ? ORDER BY updated_at DESC',
      )
      .all(status) as EncounterRow[];
    return rows.map((row) => rowToEncounter(row));
  };

  updateEncounter = (
    id: string,
    input: IUpdateEncounterInput,
  ): IEncounterOperationResult => {
    this.initialize();
    const existing = this.getEncounterById(id);
    if (!existing) {
      return this.notFound();
    }
    if (
      existing.status === EncounterStatus.Launched ||
      existing.status === EncounterStatus.Completed
    ) {
      return {
        success: false,
        error: `Cannot update encounter in ${existing.status} status`,
        errorCode: EncounterErrorCode.InvalidStatus,
      };
    }

    try {
      const now = new Date().toISOString();
      const { updates, params } = buildEncounterUpdateParts(
        existing,
        input,
        now,
      );
      params.push(id);
      const db = getSQLiteService().getDatabase();
      db.transaction(() => {
        db.prepare(
          `UPDATE encounters SET ${updates.join(', ')} WHERE id = ?`,
        ).run(...params);
        this.recalculateStatus(id);
      })();
      return { success: true, id };
    } catch (error) {
      return this.databaseError(error);
    }
  };

  deleteEncounter = (id: string): IEncounterOperationResult => {
    this.initialize();
    const existing = this.getEncounterById(id);
    if (!existing) return this.notFound();
    if (existing.status === EncounterStatus.Launched) {
      return {
        success: false,
        error: 'Cannot delete a launched encounter',
        errorCode: EncounterErrorCode.InvalidStatus,
      };
    }

    try {
      getSQLiteService()
        .getDatabase()
        .prepare('DELETE FROM encounters WHERE id = ?')
        .run(id);
      return { success: true };
    } catch (error) {
      return this.databaseError(error);
    }
  };

  setEncounterStatus = (
    id: string,
    status: EncounterStatus,
  ): IEncounterOperationResult => {
    if (
      status === EncounterStatus.Launched ||
      status === EncounterStatus.Completed
    ) {
      return this.invalidStatus(
        'Use session linking or completion for game status',
      );
    }
    return this.transitionStatus(id, status);
  };

  battleRules = (
    encounter: IEncounter,
    campaignId?: string | null,
  ): ReturnType<typeof readEncounterRules> => {
    const db = getSQLiteService().getDatabase();
    return db
      .transaction(() => readEncounterRules(db, encounter, campaignId))
      .deferred();
  };

  canPublishEncounter = (
    encounterId: string,
    matchId: string,
    events: readonly IGameEvent[],
  ): boolean => {
    const db = getSQLiteService().getDatabase();
    return db
      .transaction(() => canPublishEncounter(db, encounterId, matchId, events))
      .deferred();
  };

  hasSoloBattle = (encounterId: string, matchId?: string): boolean =>
    hasSoloBattle(getSQLiteService().getDatabase(), encounterId, matchId);

  linkGameSession = (
    encounterId: string,
    gameSessionId: string,
    options: IEncounterSessionLinkOptions = {},
    events?: readonly IGameEvent[],
  ): IEncounterOperationResult => {
    if (!gameSessionId.trim())
      return this.invalidStatus('Game session ID is required');
    return this.transitionStatus(
      encounterId,
      EncounterStatus.Launched,
      gameSessionId,
      false,
      options.restart === true,
      events,
    );
  };

  completeEncounter = (
    encounterId: string,
    gameSessionId: string,
    events?: readonly IGameEvent[],
  ): IEncounterOperationResult => {
    if (!gameSessionId.trim())
      return this.invalidStatus('Game session ID is required');
    return this.transitionStatus(
      encounterId,
      EncounterStatus.Completed,
      gameSessionId,
      false,
      false,
      events,
    );
  };

  private transitionStatus(
    id: string,
    status: EncounterStatus,
    gameSessionId?: string,
    forceDeletion = false,
    restart = false,
    events?: readonly IGameEvent[],
  ): IEncounterOperationResult {
    this.initialize();
    const db = getSQLiteService().getDatabase();
    try {
      return db
        .transaction((): IEncounterOperationResult => {
          const existing = this.getEncounterById(id);
          if (!existing) return this.notFound();
          const nextSessionId = gameSessionId ?? existing.gameSessionId;
          const error = encounterTransitionError(
            existing,
            status,
            nextSessionId,
            forceDeletion,
            restart,
          );
          if (error) return this.invalidStatus(error);
          if (
            status === EncounterStatus.Launched ||
            status === EncounterStatus.Completed
          ) {
            if (!nextSessionId)
              return this.invalidStatus('Game session ID is required');
            const refusal = encounterOpeningError(
              db,
              existing,
              status,
              nextSessionId,
              events,
            );
            if (refusal) return this.invalidStatus(refusal);
          }
          if (
            existing.status === status &&
            nextSessionId === existing.gameSessionId
          )
            return { success: true, id };
          const demoted =
            existing.status === EncounterStatus.Launched &&
            status === EncounterStatus.Draft;
          writeEncounterStatus(
            db,
            id,
            status,
            demoted ? null : (nextSessionId ?? null),
          );
          return { success: true, id };
        })
        .immediate();
    } catch (error) {
      return this.databaseError(error);
    }
  }

  private invalidStatus(error: string): IEncounterOperationResult {
    return {
      success: false,
      error,
      errorCode: EncounterErrorCode.InvalidStatus,
    };
  }

  clearForceReference = (
    forceId: string,
  ): {
    affectedEncounterIds: readonly string[];
  } => {
    this.initialize();
    return clearEncounterForceReferenceRows(forceId, (id) =>
      this.recalculateStatus(id),
    );
  };

  private getRowById(id: string): EncounterRow | null {
    this.initialize();
    const row = getSQLiteService()
      .getDatabase()
      .prepare('SELECT * FROM encounters WHERE id = ?')
      .get(id) as EncounterRow | undefined;
    return row ?? null;
  }

  private getOrderedRows(): EncounterRow[] {
    this.initialize();
    return getSQLiteService()
      .getDatabase()
      .prepare('SELECT * FROM encounters ORDER BY updated_at DESC')
      .all() as EncounterRow[];
  }

  private recalculateStatus(id: string): void {
    recalculateEncounterStatus(
      id,
      (encounterId) => this.getEncounterById(encounterId),
      (encounterId, status) => {
        // The original force records can disappear after launch. A stored
        // match owns its own deployment and keeps its completion link.
        if (status === EncounterStatus.Draft) {
          const db = getSQLiteService().getDatabase();
          if (
            this.hasSoloBattle(encounterId) ||
            isHostedEncounterLink(db, encounterId) ||
            hasOrdinaryBattle(db, encounterId)
          )
            return;
        }
        const result = this.transitionStatus(
          encounterId,
          status,
          undefined,
          true,
        );
        if (!result.success) throw new Error(result.error);
      },
    );
  }

  private notFound(): IEncounterOperationResult {
    return {
      success: false,
      error: 'Encounter not found',
      errorCode: EncounterErrorCode.NotFound,
    };
  }

  private databaseError(error: unknown): IEncounterOperationResult {
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
      errorCode: EncounterErrorCode.DatabaseError,
    };
  }
}

const encounterRepositoryFactory: SingletonFactory<EncounterRepository> =
  createSingleton((): EncounterRepository => {
    const repo = new EncounterRepository();
    setEncounterCascadeHook((forceId: string) => {
      repo.clearForceReference(forceId);
    });
    return repo;
  });

export function getEncounterRepository(): EncounterRepository {
  return encounterRepositoryFactory.get();
}

export function resetEncounterRepository(): void {
  encounterRepositoryFactory.reset();
}
