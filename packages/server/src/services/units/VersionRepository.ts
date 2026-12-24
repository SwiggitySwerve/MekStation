/**
 * Version Repository
 *
 * Data access layer for unit version history stored in SQLite.
 * Handles version listing, retrieval, and revert operations.
 */

import type Database from 'better-sqlite3';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  customUnitVersionConflict,
  validateCustomUnitBaseVersion,
} from '@/services/units/customUnitCas';
import {
  DEFAULT_CUSTOM_UNIT_METADATA,
  hasCompleteCustomUnitMetadata,
  isUnitDataRecord,
  projectCustomUnitMetadata,
  resolveRevertFallbackMetadata,
} from '@/services/units/customUnitMetadata';
import {
  type IVersionRecord,
  type IVersionMetadata,
  type IUnitOperationResult,
  UnitErrorCode,
} from '@/types/persistence/UnitPersistence';
import { generateUUID } from '@/utils/uuid';

import { getSQLiteService } from '../persistence/SQLiteService';
import {
  getUnitRepository,
  malformedStoredUnitDataResult,
} from './UnitRepository';

/**
 * Database row type for unit_versions table
 */
interface VersionRow {
  id: string;
  unit_id: string;
  version: number;
  data: string;
  saved_at: string;
  notes: string | null;
  revert_source: number | null;
}

/**
 * Version Repository interface
 */
export interface IVersionRepository {
  getVersionHistory(unitId: string): readonly IVersionMetadata[];
  getVersion(unitId: string, version: number): IVersionRecord | null;
  getLatestVersion(unitId: string): IVersionRecord | null;
  revert(
    unitId: string,
    targetVersion: number,
    notes?: string,
    baseVersion?: number,
  ): IUnitOperationResult;
  getVersionCount(unitId: string): number;
}

/**
 * Version Repository implementation
 */
export class VersionRepository implements IVersionRepository {
  /**
   * Get version history for a unit (metadata only, no data)
   */
  getVersionHistory = (unitId: string): readonly IVersionMetadata[] => {
    const db = getSQLiteService().getDatabase();

    const rows = db
      .prepare(`
      SELECT version, saved_at, notes, revert_source
      FROM unit_versions
      WHERE unit_id = ?
      ORDER BY version DESC
    `)
      .all(unitId) as VersionRow[];

    return rows.map((row) => ({
      version: row.version,
      savedAt: row.saved_at,
      notes: row.notes,
      revertSource: row.revert_source,
    }));
  };

  /**
   * Get a specific version of a unit
   */
  getVersion = (unitId: string, version: number): IVersionRecord | null => {
    const db = getSQLiteService().getDatabase();

    const row = db
      .prepare(`
      SELECT * FROM unit_versions
      WHERE unit_id = ? AND version = ?
    `)
      .get(unitId, version) as VersionRow | undefined;

    if (!row) {
      return null;
    }

    return versionRowToRecord(row);
  };

  /**
   * Get the latest version of a unit
   */
  getLatestVersion = (unitId: string): IVersionRecord | null => {
    const db = getSQLiteService().getDatabase();

    const row = db
      .prepare(`
      SELECT * FROM unit_versions
      WHERE unit_id = ?
      ORDER BY version DESC
      LIMIT 1
    `)
      .get(unitId) as VersionRow | undefined;

    if (!row) {
      return null;
    }

    return versionRowToRecord(row);
  };

  /**
   * Revert a unit to a previous version
   * Creates a new version with the data from the target version. With
   * `baseVersion`, as in `UnitRepository.update`, a unit that is no longer at
   * that version is refused with `VERSION_CONFLICT` and nothing is written.
   */
  revert = (
    unitId: string,
    targetVersion: number,
    notes?: string,
    baseVersion?: number,
  ): IUnitOperationResult => {
    const invalidBase = validateCustomUnitBaseVersion(baseVersion);
    if (invalidBase) return invalidBase;

    const db = getSQLiteService().getDatabase();

    try {
      // One IMMEDIATE transaction, as in UnitRepository.update: no other writer
      // can save between reading the current version and writing the next one.
      const revertTransaction = db.transaction((): IUnitOperationResult => {
        // Get the target version
        const targetVersionRecord = this.getVersion(unitId, targetVersion);
        if (!targetVersionRecord) {
          return {
            success: false,
            error: {
              message: `Version ${targetVersion} not found`,
              errorCode: UnitErrorCode.VERSION_NOT_FOUND,
            },
          };
        }

        // Get current version number
        const repository = getUnitRepository();
        const currentUnit = repository.getById(unitId);

        if (!currentUnit) {
          return {
            success: false,
            error: {
              message: `Unit "${unitId}" not found`,
              errorCode: UnitErrorCode.NOT_FOUND,
            },
          };
        }

        const newVersion = currentUnit.currentVersion + 1;
        const now = new Date().toISOString();
        const revertNotes = notes || `Reverted from version ${targetVersion}`;

        let targetData: unknown;
        let targetMalformed = false;
        try {
          targetData = JSON.parse(targetVersionRecord.data);
        } catch {
          targetMalformed = true;
        }

        const access = repository.checkUpdateAllowed(currentUnit, targetData);
        if (!access.success) return access;
        if (targetMalformed || !isUnitDataRecord(targetData)) {
          return malformedStoredUnitDataResult();
        }
        if (
          baseVersion !== undefined &&
          baseVersion !== currentUnit.currentVersion
        ) {
          return customUnitVersionConflict(
            unitId,
            baseVersion,
            currentUnit.currentVersion,
          );
        }

        const fallbackMetadata =
          targetVersion === 1 ||
          targetVersionRecord.revertSource === 1 ||
          hasCompleteCustomUnitMetadata(targetData)
            ? DEFAULT_CUSTOM_UNIT_METADATA
            : resolveRevertFallbackMetadata(
                (
                  db
                    .prepare(`
                      SELECT version, data, revert_source
                      FROM unit_versions
                      WHERE unit_id = ? AND version < ?
                      ORDER BY version ASC
                    `)
                    .all(unitId, targetVersion) as Array<{
                    version: number;
                    data: string;
                    revert_source: number | null;
                  }>
                ).map((row) => ({
                  version: row.version,
                  data: row.data,
                  revertSource: row.revert_source,
                })),
                currentUnit,
                targetVersionRecord.revertSource,
              );

        const projected = projectCustomUnitMetadata(
          targetData,
          fallbackMetadata,
        );
        if (!projected.success) {
          return projected;
        }
        const { tonnage, techBase, era, rulesLevel, unitType } = projected.data;

        // Update unit with data and synced metadata columns from target version
        const updateUnit = db.prepare(`
          UPDATE custom_units
          SET data = ?, tonnage = ?, tech_base = ?, era = ?, rules_level = ?,
              unit_type = ?, current_version = ?, updated_at = ?
          WHERE id = ?
        `);

        updateUnit.run(
          targetVersionRecord.data,
          tonnage,
          techBase,
          era,
          rulesLevel,
          unitType,
          newVersion,
          now,
          unitId,
        );

        // Create new version entry
        const versionId = generateUUID();
        const insertVersion = db.prepare(`
          INSERT INTO unit_versions (id, unit_id, version, data, saved_at, notes, revert_source)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `);

        insertVersion.run(
          versionId,
          unitId,
          newVersion,
          targetVersionRecord.data,
          now,
          revertNotes,
          targetVersion,
        );

        this.pruneVersions(unitId);
        return { success: true, data: { id: unitId, version: newVersion } };
      });

      return revertTransaction.immediate();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: {
          message: `Failed to revert: ${message}`,
          errorCode: UnitErrorCode.DATABASE_ERROR,
        },
      };
    }
  };

  /**
   * Get the number of versions for a unit
   */
  getVersionCount = (unitId: string): number => {
    const db = getSQLiteService().getDatabase();

    const result = db
      .prepare(`
      SELECT COUNT(*) as count FROM unit_versions WHERE unit_id = ?
    `)
      .get(unitId) as { count: number };

    return result.count;
  };

  /**
   * Prune old versions beyond the configured limit. A revert always keeps two:
   * the version it made and the one that was current before it.
   */
  private pruneVersions(unitId: string): void {
    const db = getSQLiteService().getDatabase();
    const config = getSQLiteService().getConfig();
    const maxVersions = Math.max(config.maxVersionHistory, 2);

    const count = this.getVersionCount(unitId);
    if (count <= maxVersions) {
      return;
    }

    // Delete oldest versions beyond limit
    const deleteOld = db.prepare(`
      DELETE FROM unit_versions
      WHERE unit_id = ?
      AND version NOT IN (
        SELECT version FROM unit_versions
        WHERE unit_id = ?
        ORDER BY version DESC
        LIMIT ?
      )
    `);

    deleteOld.run(unitId, unitId, maxVersions);
  }
}

function versionRowToRecord(row: VersionRow): IVersionRecord {
  return {
    id: row.id,
    unitId: row.unit_id,
    version: row.version,
    data: row.data,
    savedAt: row.saved_at,
    notes: row.notes,
    revertSource: row.revert_source,
  };
}

/** One saved revision with the library row's current name. */
export interface IUnitRevisionWithHeader {
  readonly revision: IVersionRecord;
  readonly chassis: string;
  readonly variant: string;
}

/**
 * Exact revision plus its library header in one statement, through a
 * caller-owned handle (a campaign transaction, for example). Never reads
 * the latest revision in place of the requested one.
 */
export function readUnitRevisionWithHeader(
  db: Database.Database,
  unitId: string,
  version: number,
): IUnitRevisionWithHeader | null {
  const row = db
    .prepare(`
      SELECT v.*, u.chassis AS header_chassis, u.variant AS header_variant
      FROM unit_versions v
      JOIN custom_units u ON u.id = v.unit_id
      WHERE v.unit_id = ? AND v.version = ?
    `)
    .get(unitId, version) as
    | (VersionRow & { header_chassis: string; header_variant: string })
    | undefined;
  if (!row) return null;
  return {
    revision: versionRowToRecord(row),
    chassis: row.header_chassis,
    variant: row.header_variant,
  };
}

// Singleton instance
const versionRepositoryFactory: SingletonFactory<VersionRepository> =
  createSingleton((): VersionRepository => new VersionRepository());

/**
 * Get or create the version repository singleton
 */
export function getVersionRepository(): VersionRepository {
  return versionRepositoryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetVersionRepository(): void {
  versionRepositoryFactory.reset();
}
