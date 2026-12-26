/**
 * Unit Repository
 *
 * Data access layer for custom units stored in SQLite.
 * Handles CRUD operations and name uniqueness.
 */

import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import {
  createSingleton,
  type SingletonFactory,
} from '@/services/core/createSingleton';
import {
  customUnitNotFound,
  customUnitVersionConflict,
  validateCustomUnitBaseVersion,
} from '@/services/units/customUnitCas';
import {
  type CustomUnitRow,
  DEFAULT_CUSTOM_UNIT_METADATA,
  mapCustomUnitRowToIndexEntry,
  mapCustomUnitRowToRecord,
  projectCustomUnitMetadata,
} from '@/services/units/customUnitMetadata';
import { mapRowsSkippingFailures } from '@/services/units/unitIndexMapper';
import {
  isLookUpOnlyDefinition,
  isReadOnlyUnitDefinition,
} from '@/services/units/unitLoaderService/definitionTypes';
import {
  type ICustomUnitRecord,
  type ICustomUnitIndexEntry,
  type ICreateUnitRequest,
  type IUpdateUnitRequest,
  type IUnitOperationResult,
  UnitErrorCode,
  type ICloneNameSuggestion,
} from '@/types/persistence/UnitPersistence';
import { LOOK_UP_ONLY_REFUSAL } from '@/types/unit/UnitIndex';
import { generateUUID } from '@/utils/uuid';

import { getSQLiteService } from '../persistence/SQLiteService';
import { pruneUnitVersions } from './pruneUnitVersions';

/** Shared error result when stored unit or version JSON cannot be parsed. */
export function malformedStoredUnitDataResult(): IUnitOperationResult {
  return {
    success: false,
    error: {
      message: 'Stored unit data is malformed; update is not allowed.',
      errorCode: UnitErrorCode.VALIDATION_ERROR,
    },
  };
}

/** The refusal of a design no player may save, or undefined. */
function lookUpOnlyResult(data: unknown): IUnitOperationResult | undefined {
  return isLookUpOnlyDefinition(data)
    ? {
        success: false,
        error: {
          message: LOOK_UP_ONLY_REFUSAL,
          errorCode: UnitErrorCode.READ_ONLY,
        },
      }
    : undefined;
}

type ListedCustomUnit = ICustomUnitIndexEntry & Pick<IUnitIndexEntry, 'family'>;

/**
 * Unit Repository implementation
 */
export class UnitRepository {
  /** One write-access boundary shared by updates and history reverts. */
  checkUpdateAllowed = (
    current: ICustomUnitRecord,
    proposedData: unknown,
  ): IUnitOperationResult => {
    const refused = lookUpOnlyResult(proposedData);
    if (refused) return refused;
    const knownReadOnly =
      isReadOnlyUnitDefinition(current) ||
      isReadOnlyUnitDefinition(proposedData);
    let storedData: unknown;
    if (!knownReadOnly) {
      try {
        storedData = JSON.parse(current.data);
      } catch {
        return malformedStoredUnitDataResult();
      }
    }
    if (knownReadOnly || isReadOnlyUnitDefinition(storedData)) {
      return {
        success: false,
        error: {
          message: 'Capital ship records are read-only.',
          errorCode: UnitErrorCode.READ_ONLY,
        },
      };
    }
    return { success: true, data: { id: current.id } };
  };

  /**
   * Create a new custom unit
   */
  create = (request: ICreateUnitRequest): IUnitOperationResult => {
    const refused = lookUpOnlyResult(request.data);
    if (refused) return refused;
    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();
    const id = `custom-${generateUUID()}`;

    // Check for duplicate name
    if (this.nameExists(request.chassis, request.variant)) {
      const suggestion = this.suggestCloneName(
        request.chassis,
        request.variant,
      );
      return {
        success: false,
        error: {
          message: `Unit "${request.chassis} ${request.variant}" already exists. Suggested name: "${suggestion.chassis} ${suggestion.suggestedVariant}"`,
          errorCode: UnitErrorCode.DUPLICATE_NAME,
        },
      };
    }

    // Validate and extract metadata from unit data before writing
    const unitData = request.data;
    const projected = projectCustomUnitMetadata(
      unitData,
      DEFAULT_CUSTOM_UNIT_METADATA,
    );
    if (!projected.success) {
      return projected;
    }
    const { tonnage, techBase, era, rulesLevel, unitType } = projected.data;

    try {
      // The row and its first history entry are written together or not at
      // all, so no design is left without a history.
      const writeTransaction = db.transaction(() => {
        const insertUnit = db.prepare(`
          INSERT INTO custom_units (
            id, chassis, variant, tonnage, tech_base, era, rules_level, unit_type,
            data, current_version, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `);

        insertUnit.run(
          id,
          request.chassis,
          request.variant,
          tonnage,
          techBase,
          era,
          rulesLevel,
          unitType,
          JSON.stringify(unitData),
          now,
          now,
        );

        // Create initial version entry
        const versionId = generateUUID();
        const insertVersion = db.prepare(`
          INSERT INTO unit_versions (id, unit_id, version, data, saved_at, notes)
          VALUES (?, ?, 1, ?, ?, ?)
        `);

        insertVersion.run(
          versionId,
          id,
          JSON.stringify(unitData),
          now,
          request.notes || null,
        );
      });
      writeTransaction.immediate();

      return {
        success: true,
        data: { id, version: 1 },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: {
          message: `Failed to create unit: ${message}`,
          errorCode: UnitErrorCode.DATABASE_ERROR,
        },
      };
    }
  };

  /**
   * Update an existing custom unit (increments version)
   */
  update = (id: string, request: IUpdateUnitRequest): IUnitOperationResult => {
    const invalidBase = validateCustomUnitBaseVersion(request.baseVersion);
    if (invalidBase) return invalidBase;

    const db = getSQLiteService().getDatabase();
    const now = new Date().toISOString();
    const { baseVersion } = request;

    try {
      // Run read, CAS check, row update, history insert and pruning in one
      // IMMEDIATE transaction so concurrent writers serialize cleanly and a
      // stale baseVersion can never overwrite a newer version.
      const writeTransaction = db.transaction((): IUnitOperationResult => {
        const currentUnit = this.getById(id);
        if (!currentUnit) return customUnitNotFound(id);

        const access = this.checkUpdateAllowed(currentUnit, request.data);
        if (!access.success) return access;

        const readVersion = currentUnit.currentVersion;
        if (baseVersion !== undefined && baseVersion !== readVersion) {
          return customUnitVersionConflict(id, baseVersion, readVersion);
        }

        const newVersion = readVersion + 1;
        const projected = projectCustomUnitMetadata(request.data, currentUnit);
        if (!projected.success) return projected;
        const { tonnage, techBase, era, rulesLevel, unitType } = projected.data;
        const serializedData = JSON.stringify(request.data);

        const updated = db
          .prepare(
            `UPDATE custom_units
             SET data = ?, tonnage = ?, tech_base = ?, era = ?, rules_level = ?,
                 unit_type = ?, current_version = ?, updated_at = ?
             WHERE id = ? AND current_version = ?`,
          )
          .run(
            serializedData,
            tonnage,
            techBase,
            era,
            rulesLevel,
            unitType,
            newVersion,
            now,
            id,
            readVersion,
          );

        if (updated.changes !== 1) {
          const row = db
            .prepare('SELECT current_version FROM custom_units WHERE id = ?')
            .get(id) as { current_version: number } | undefined;
          return row
            ? customUnitVersionConflict(
                id,
                baseVersion ?? readVersion,
                row.current_version,
              )
            : customUnitNotFound(id);
        }

        db.prepare(
          `INSERT INTO unit_versions (id, unit_id, version, data, saved_at, notes)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(
          generateUUID(),
          id,
          newVersion,
          serializedData,
          now,
          request.notes || null,
        );

        pruneUnitVersions(
          db,
          id,
          getSQLiteService().getConfig().maxVersionHistory,
        );
        return { success: true, data: { id, version: newVersion } };
      });

      return writeTransaction.immediate();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: {
          message: `Failed to update unit: ${message}`,
          errorCode: UnitErrorCode.DATABASE_ERROR,
        },
      };
    }
  };

  /**
   * Delete a custom unit and all its versions
   */
  delete = (id: string): IUnitOperationResult => {
    const db = getSQLiteService().getDatabase();

    try {
      // Foreign key cascade will delete versions
      const deleteUnit = db.prepare('DELETE FROM custom_units WHERE id = ?');
      deleteUnit.run(id);

      return { success: true, data: { id } };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return {
        success: false,
        error: {
          message: `Failed to delete unit: ${message}`,
          errorCode: UnitErrorCode.DATABASE_ERROR,
        },
      };
    }
  };

  /**
   * Get a custom unit by ID
   */
  getById = (id: string): ICustomUnitRecord | null => {
    const db = getSQLiteService().getDatabase();

    const row = db
      .prepare(`
      SELECT * FROM custom_units WHERE id = ?
    `)
      .get(id) as CustomUnitRow | undefined;

    if (!row) {
      return null;
    }

    return mapCustomUnitRowToRecord(row);
  };

  /**
   * List all custom units as index entries
   */
  list = (): readonly ListedCustomUnit[] =>
    this.readListed('', mapCustomUnitRowToIndexEntry);

  /** The entries of `list` with the stored design of each, from one read. */
  listWithData = (): readonly (ListedCustomUnit &
    Pick<ICustomUnitRecord, 'data'>)[] =>
    this.readListed(', data', (row) => ({
      ...mapCustomUnitRowToIndexEntry(row),
      data: row.data,
    }));

  private readListed<Entry>(
    extraColumn: '' | ', data',
    map: (row: CustomUnitRow) => Entry,
  ): Entry[] {
    const db = getSQLiteService().getDatabase();

    // Each json function parses the whole design again, so one call takes all
    // facts out and the calls on `facts` read that short array. MATERIALIZED
    // keeps SQLite from putting the long call back into every column. A row
    // whose data json_extract could not parse has NULL facts and is skipped.
    const rows = db
      .prepare(`
      WITH found AS MATERIALIZED (
        SELECT rowid AS source,
               CASE WHEN json_valid(data) THEN json_extract(
                 data,
                 '$.family',
                 '$.year',
                 '$.motionType',
                 '$.weightClass',
                 '$.smallUnitEditor.weightClass',
                 '$.subType',
                 '$.aerospaceSubType',
                 '$.isFixedWingSupport',
                 '$.aerospaceEditor.aerospaceSubType',
                 '$.aerospaceEditor.isFixedWingSupport'
               ) END AS facts
        FROM custom_units
      )
      SELECT id, chassis, variant, tonnage, tech_base, era, rules_level,
             unit_type, current_version, created_at, updated_at,
             facts IS NULL AS unreadable,
             json_extract(facts, '$[0]') AS family,
             json_extract(facts, '$[1]') AS year,
             json_extract(facts, '$[2]') AS motion_type,
             json_extract(facts, '$[3]') AS weight_class,
             json_extract(facts, '$[4]') AS editor_weight_class,
             json_extract(facts, '$[5]') AS sub_type,
             json_extract(facts, '$[6]') AS aerospace_sub_type,
             json_extract(facts, '$[7]') AS is_fixed_wing_support,
             json_extract(facts, '$[8]') AS editor_aerospace_sub_type,
             json_extract(facts, '$[9]') AS editor_is_fixed_wing_support
             ${extraColumn}
      FROM custom_units JOIN found ON custom_units.rowid = source
      ORDER BY chassis, variant
    `)
      .all() as (CustomUnitRow & { unreadable: number })[];

    return mapRowsSkippingFailures(rows, 'custom unit row', (row) => {
      if (row.unreadable) throw new Error('stored data is not readable JSON');
      return map(row);
    });
  }

  /**
   * Check if a name is already taken
   */
  nameExists = (chassis: string, variant: string): boolean => {
    const db = getSQLiteService().getDatabase();
    const result = db
      .prepare(`
      SELECT 1 FROM custom_units 
      WHERE LOWER(chassis) = LOWER(?) AND LOWER(variant) = LOWER(?)
    `)
      .get(chassis, variant);
    return result !== undefined;
  };

  /**
   * Suggest a unique clone name
   */
  suggestCloneName = (
    chassis: string,
    baseVariant: string,
  ): ICloneNameSuggestion => {
    // Strip any existing -Custom-N suffix
    const cleanVariant = baseVariant.replace(/-Custom-\d+$/, '');

    let counter = 1;
    let suggestedVariant = `${cleanVariant}-Custom-${counter}`;

    while (this.nameExists(chassis, suggestedVariant)) {
      counter++;
      suggestedVariant = `${cleanVariant}-Custom-${counter}`;
    }

    return {
      chassis,
      variant: baseVariant,
      suggestedVariant,
    };
  };
}

// Singleton instance
const unitRepositoryFactory: SingletonFactory<UnitRepository> = createSingleton(
  (): UnitRepository => new UnitRepository(),
);

/**
 * Get or create the unit repository singleton
 */
export function getUnitRepository(): UnitRepository {
  return unitRepositoryFactory.get();
}

/**
 * Reset the singleton (for testing)
 */
export function resetUnitRepository(): void {
  unitRepositoryFactory.reset();
}
