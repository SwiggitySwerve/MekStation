/**
 * Force Repository
 *
 * Data access layer for forces stored in SQLite.
 * Handles CRUD operations for forces and assignments.
 */

import type {
  IForce as ForceEntity,
  ICreateForceRequest,
  IUpdateForceRequest,
  IUpdateAssignmentRequest,
} from '@/types/force';

import {
  createSingleton as createRepositorySingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  ForceErrorCode,
  type IForceOperationResult,
} from '@/services/forces/ForceRepository.types';

import type {
  CanonicalUnitStatsResolver,
  ForceRow,
} from './ForceRepository.helpers';

import { getEncounterRepository } from '../encounter/EncounterRepository';
import { getSQLiteService } from '../persistence/SQLiteService';
import { hydrateForces } from './ForceRepository.hydration';
import {
  createForceOperation,
  updateForceOperation,
  assignmentWriteResult,
  updateAssignmentOperation,
  swapAssignmentsOperation,
} from './ForceRepository.operations';

// =============================================================================
// Result Types
// =============================================================================

// Re-exported from ForceRepository.types so existing consumers that import
// these from `@/services/forces/ForceRepository` keep working unchanged.
export { ForceErrorCode };
export type { IForceOperationResult };

export interface ForceRepositoryOptions {
  readonly canonicalUnitStatsResolver?: CanonicalUnitStatsResolver;
}

// =============================================================================
// Repository Interface
// =============================================================================

export interface IForceRepository {
  initialize(): void;
  createForce(
    request: ICreateForceRequest,
    slotCount?: number,
  ): IForceOperationResult;
  updateForce(id: string, request: IUpdateForceRequest): IForceOperationResult;
  deleteForce(id: string): IForceOperationResult;
  getForceById(id: string): ForceEntity | null;
  getForcesByIds(ids: readonly string[]): ReadonlyMap<string, ForceEntity>;
  getForceByAssignmentId(assignmentId: string): ForceEntity | null;
  getAllForces(): readonly ForceEntity[];
  getRootForces(): readonly ForceEntity[];
  getChildForces(parentId: string): readonly ForceEntity[];
  findDuplicatePilotSlot(assignmentId: string, pilotId: string): number | null;
  updateAssignment(
    assignmentId: string,
    request: IUpdateAssignmentRequest,
  ): IForceOperationResult;
  swapAssignments(
    assignmentId1: string,
    assignmentId2: string,
  ): IForceOperationResult;
  clearAssignment(assignmentId: string): IForceOperationResult;
}

// =============================================================================
// Repository Implementation
// =============================================================================

export class ForceRepository implements IForceRepository {
  private initialized = false;
  private canonicalUnitStatsResolver: CanonicalUnitStatsResolver | undefined;

  constructor(options: ForceRepositoryOptions = {}) {
    this.canonicalUnitStatsResolver = options.canonicalUnitStatsResolver;
  }

  /**
   * Initialize database tables for forces.
   */
  initialize = (): void => {
    if (this.initialized) return;

    const db = getSQLiteService().getDatabase();

    // Create forces table
    db.exec(`
      CREATE TABLE IF NOT EXISTS forces (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        force_type TEXT NOT NULL DEFAULT 'lance',
        status TEXT NOT NULL DEFAULT 'active',
        affiliation TEXT,
        parent_id TEXT,
        description TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (parent_id) REFERENCES forces(id) ON DELETE SET NULL
      )
    `);

    // Create force_assignments table
    db.exec(`
      CREATE TABLE IF NOT EXISTS force_assignments (
        id TEXT PRIMARY KEY,
        force_id TEXT NOT NULL,
        pilot_id TEXT,
        unit_id TEXT,
        position TEXT NOT NULL DEFAULT 'member',
        slot INTEGER NOT NULL,
        notes TEXT,
        roster_unit_id TEXT,
        campaign_id TEXT,
        FOREIGN KEY (force_id) REFERENCES forces(id) ON DELETE CASCADE,
        FOREIGN KEY (pilot_id) REFERENCES pilots(id) ON DELETE SET NULL
      )
    `);

    // Create indexes
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_forces_parent ON forces(parent_id)`,
    );
    // T1: databases created before the roster link existed gain the
    // nullable column; NULL reads as "roster unit unknown".
    const assignmentColumns = db.pragma('table_info(force_assignments)') as {
      name: string;
    }[];
    if (!assignmentColumns.some((column) => column.name === 'roster_unit_id')) {
      db.exec('ALTER TABLE force_assignments ADD COLUMN roster_unit_id TEXT');
    }
    if (!assignmentColumns.some((column) => column.name === 'campaign_id')) {
      db.exec('ALTER TABLE force_assignments ADD COLUMN campaign_id TEXT');
    }
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_assignments_force ON force_assignments(force_id)`,
    );
    db.exec(
      `CREATE INDEX IF NOT EXISTS idx_assignments_pilot ON force_assignments(pilot_id)`,
    );

    this.initialized = true;
  };

  // ===========================================================================
  // Force CRUD Operations
  // ===========================================================================

  createForce = (
    request: ICreateForceRequest,
    slotCount?: number,
  ): IForceOperationResult => {
    this.initialize();
    return createForceOperation(request, slotCount);
  };

  /**
   * Get a force by ID.
   */
  getForceById = (id: string): ForceEntity | null => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const row = db.prepare('SELECT * FROM forces WHERE id = ?').get(id) as
      | ForceRow
      | undefined;

    if (!row) {
      return null;
    }

    return this.hydrate([row])[0] ?? null;
  };

  /** The named forces that exist, each read once, in the order first named. */
  getForcesByIds = (
    ids: readonly string[],
  ): ReadonlyMap<string, ForceEntity> => {
    if (ids.length === 0) return new Map();
    this.initialize();

    const rows = getSQLiteService()
      .getDatabase()
      .prepare(
        `SELECT forces.* FROM json_each(?) AS named
         INNER JOIN forces ON forces.id = named.value
         ORDER BY named.key`,
      )
      .all(JSON.stringify([...new Set(ids)])) as ForceRow[];

    return new Map(this.hydrate(rows).map((force) => [force.id, force]));
  };

  /**
   * Get the owning force for an assignment ID via primary-key lookup on
   * `force_assignments`, hydrating only that single force.
   */
  getForceByAssignmentId = (assignmentId: string): ForceEntity | null => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const row = db
      .prepare('SELECT force_id FROM force_assignments WHERE id = ?')
      .get(assignmentId) as { force_id: string } | undefined;

    if (!row) {
      return null;
    }

    return this.getForceById(row.force_id);
  };

  getAllForces = (): readonly ForceEntity[] => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const rows = db
      .prepare('SELECT * FROM forces ORDER BY created_at DESC')
      .all() as ForceRow[];

    return this.hydrate(rows);
  };

  getRootForces = (): readonly ForceEntity[] => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const rows = db
      .prepare('SELECT * FROM forces WHERE parent_id IS NULL ORDER BY name')
      .all() as ForceRow[];

    return this.hydrate(rows);
  };

  getChildForces = (parentId: string): readonly ForceEntity[] => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const rows = db
      .prepare('SELECT * FROM forces WHERE parent_id = ? ORDER BY name')
      .all(parentId) as ForceRow[];

    return this.hydrate(rows);
  };

  updateForce = (
    id: string,
    request: IUpdateForceRequest,
  ): IForceOperationResult => {
    this.initialize();
    return updateForceOperation(id, request);
  };

  /**
   * Delete a force and its assignments.
   *
   * Cascade contract (PR 2 of repair-broken-encounter-drafts):
   *   The whole sequence — encounter cascade + parent-id un-link + assignments
   *   delete + force delete — runs inside ONE SQLite transaction so a thrown
   *   UPDATE in the encounter cascade rolls every step back atomically. The
   *   force row remains present after a rollback, so callers see the force
   *   delete as having "not happened" rather than a half-applied state.
   *
   *   The encounters are cleared BEFORE the force-row DELETE so the
   *   referential pattern is "clear references first, then drop the target" —
   *   if we deleted the force first, the json_extract WHERE clauses in the
   *   cascade would still match (the IDs are stored in JSON columns, not
   *   FK-linked), but ordering matters for crash-mid-transaction recovery
   *   semantics.
   */
  deleteForce = (id: string): IForceOperationResult => {
    this.initialize();

    const db = getSQLiteService().getDatabase();

    try {
      // Outside the transaction: a rollback must not take back the table the
      // repository notes as made.
      const encounters = getEncounterRepository();
      encounters.initialize();
      const txn = db.transaction((forceId: string) => {
        // Step 1: Clear this force from every encounter that names it; if it
        // throws, the whole transaction rolls back.
        encounters.clearForceReference(forceId);

        // Step 2: Un-link any child forces (FK ON DELETE SET NULL would do
        // this for us, but explicit is clearer + survives schema changes).
        db.prepare(
          'UPDATE forces SET parent_id = NULL WHERE parent_id = ?',
        ).run(forceId);

        // Step 3: Delete assignments (cascade should handle this, but be explicit).
        db.prepare('DELETE FROM force_assignments WHERE force_id = ?').run(
          forceId,
        );

        // Step 4: Delete the force row itself.
        db.prepare('DELETE FROM forces WHERE id = ?').run(forceId);
      });

      txn(id);

      return { success: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: message,
        errorCode: ForceErrorCode.DatabaseError,
      };
    }
  };

  // ===========================================================================
  // Assignment Operations
  // ===========================================================================

  /**
   * Find the lowest slot number in the same force where `pilotId` is already
   * assigned to a different slot than `assignmentId`, without hydrating forces.
   */
  findDuplicatePilotSlot = (
    assignmentId: string,
    pilotId: string,
  ): number | null => {
    this.initialize();

    const db = getSQLiteService().getDatabase();
    const row = db
      .prepare(
        `SELECT other.slot AS slot
         FROM force_assignments AS target
         INNER JOIN force_assignments AS other
           ON other.force_id = target.force_id
         WHERE target.id = ?
           AND other.pilot_id = ?
           AND other.id != target.id
         ORDER BY other.slot ASC
         LIMIT 1`,
      )
      .get(assignmentId, pilotId) as { slot: number } | undefined;

    return row ? row.slot : null;
  };

  updateAssignment = (
    assignmentId: string,
    request: IUpdateAssignmentRequest,
  ): IForceOperationResult => {
    this.initialize();
    return updateAssignmentOperation(assignmentId, request);
  };

  swapAssignments = (
    assignmentId1: string,
    assignmentId2: string,
  ): IForceOperationResult => {
    this.initialize();
    return swapAssignmentsOperation(assignmentId1, assignmentId2);
  };

  /**
   * Clear an assignment (remove pilot and unit).
   */
  clearAssignment = (assignmentId: string): IForceOperationResult => {
    this.initialize();

    const db = getSQLiteService().getDatabase();

    try {
      const { changes } = db
        .prepare(
          'UPDATE force_assignments SET pilot_id = NULL, unit_id = NULL, roster_unit_id = NULL, campaign_id = NULL WHERE id = ?',
        )
        .run(assignmentId);

      return assignmentWriteResult(assignmentId, changes);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: message,
        errorCode: ForceErrorCode.DatabaseError,
      };
    }
  };

  // ===========================================================================
  // Helper Methods
  // ===========================================================================

  setCanonicalUnitStatsResolver = (
    resolver: CanonicalUnitStatsResolver | undefined,
  ): void => {
    this.canonicalUnitStatsResolver = resolver;
  };

  private hydrate(rows: readonly ForceRow[]): ForceEntity[] {
    return hydrateForces(rows, {
      canonicalUnitStatsResolver: this.canonicalUnitStatsResolver,
    });
  }
}

// =============================================================================
// Singleton Instance
// =============================================================================

const forceRepositoryFactory: SingletonFactory<ForceRepository> =
  createRepositorySingleton((): ForceRepository => new ForceRepository());

export function getForceRepository(): ForceRepository {
  return forceRepositoryFactory.get();
}

export function resetForceRepository(): void {
  forceRepositoryFactory.reset();
}

export function setForceRepositoryCanonicalStatsResolver(
  resolver: CanonicalUnitStatsResolver | undefined,
): void {
  forceRepositoryFactory.get().setCanonicalUnitStatsResolver(resolver);
}
