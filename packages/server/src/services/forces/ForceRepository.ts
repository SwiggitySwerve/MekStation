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
import { type IForceOperationResult } from '@/services/forces/ForceRepository.types';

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
  databaseFailure,
} from './ForceRepository.operations';

export class ForceRepository {
  private initialized = false;
  private canonicalUnitStatsResolver: CanonicalUnitStatsResolver | undefined;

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

  createForce = (
    request: ICreateForceRequest,
    slotCount?: number,
  ): IForceOperationResult => {
    this.initialize();
    return createForceOperation(request, slotCount);
  };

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

  /** Whether a force has this id, without reading its units. */
  exists = (id: string): boolean => {
    this.initialize();
    const db = getSQLiteService().getDatabase();
    return (
      db.prepare('SELECT 1 FROM forces WHERE id = ?').get(id) !== undefined
    );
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

  /** One transaction: encounters, child forces, slots, then the force. */
  deleteForce = (id: string): IForceOperationResult => {
    this.initialize();

    const db = getSQLiteService().getDatabase();

    try {
      // Outside the transaction: a rollback must not take back the table the
      // repository notes as made.
      const encounters = getEncounterRepository();
      encounters.initialize();
      db.transaction(() => {
        encounters.clearForceReference(id);

        // Un-link any child forces (FK ON DELETE SET NULL would do this for
        // us, but explicit is clearer and survives schema changes).
        db.prepare(
          'UPDATE forces SET parent_id = NULL WHERE parent_id = ?',
        ).run(id);

        db.prepare('DELETE FROM force_assignments WHERE force_id = ?').run(id);

        db.prepare('DELETE FROM forces WHERE id = ?').run(id);
      })();

      return { success: true };
    } catch (error) {
      return databaseFailure(error);
    }
  };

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
      return databaseFailure(error);
    }
  };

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
