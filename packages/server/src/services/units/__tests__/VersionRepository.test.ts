/**
 * Version Repository Tests
 *
 * Tests for the SQLite-based version repository.
 */

import fs from 'fs';
import path from 'path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
// Jest is the testing framework used in this project
import {
  type VersionRepository,
  getVersionRepository,
  resetVersionRepository,
} from '@/services/units/VersionRepository';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitErrorCode } from '@/types/persistence/UnitPersistence';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

// Test database path
const TEST_DB_PATH = './data/test-versions.db';

describe('VersionRepository', () => {
  let versionRepository: VersionRepository;

  beforeEach(() => {
    // Clean up any existing test database
    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }

    // Ensure data directory exists
    const dataDir = path.dirname(TEST_DB_PATH);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    // Reset singletons
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();

    // Initialize with test database
    const sqliteService = getSQLiteService({ path: TEST_DB_PATH });
    sqliteService.initialize();

    versionRepository = getVersionRepository();
  });

  afterEach(() => {
    // Close database and clean up
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();

    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  });

  // Helper to create a unit
  function createTestUnit(): string {
    const unitRepository = getUnitRepository();
    const result = unitRepository.create({
      chassis: 'TestMech',
      variant: `Test-${Date.now()}`,
      data: { chassis: 'TestMech', tonnage: 50 },
    });
    if (!result.success) {
      throw new Error(
        `Failed to create test unit: ${result.error.message ?? 'Unknown error'}`,
      );
    }
    return result.data.id;
  }

  // Helper to update a unit (creates new version)
  function updateTestUnit(id: string): void {
    const unitRepository = getUnitRepository();
    unitRepository.update(id, {
      data: { chassis: 'TestMech', tonnage: 50, updated: true },
    });
  }

  describe('getVersionHistory', () => {
    it('should return version history in descending order', () => {
      const unitId = createTestUnit();
      updateTestUnit(unitId);
      updateTestUnit(unitId);

      const history = versionRepository.getVersionHistory(unitId);

      expect(history.length).toBe(3);
      expect(history[0].version).toBe(3); // Most recent first
      expect(history[1].version).toBe(2);
      expect(history[2].version).toBe(1);
    });

    it('should return empty array for non-existent unit', () => {
      const history = versionRepository.getVersionHistory('non-existent');
      expect(history).toEqual([]);
    });
  });

  describe('getVersion', () => {
    it('should return specific version data', () => {
      const unitId = createTestUnit();
      updateTestUnit(unitId);

      const version = versionRepository.getVersion(unitId, 1);

      expect(version).not.toBeNull();
      expect(version?.version).toBe(1);
      expect(version?.data).toBeDefined();
    });

    it('should return null for non-existent version', () => {
      const unitId = createTestUnit();

      const version = versionRepository.getVersion(unitId, 999);

      expect(version).toBeNull();
    });
  });

  describe('getLatestVersion', () => {
    it('should return latest version', () => {
      const unitId = createTestUnit();
      updateTestUnit(unitId);
      updateTestUnit(unitId);

      const latest = versionRepository.getLatestVersion(unitId);

      expect(latest).not.toBeNull();
      expect(latest?.version).toBe(3);
    });
  });

  describe('revert', () => {
    it.each([
      ['BattleMech', 'VALIDATION_ERROR'],
      ['DropShip', 'READ_ONLY'],
    ])(
      'refuses malformed stored %s data without writes',
      (unitType, errorCode) => {
        const repository = getUnitRepository();
        const created = repository.create({
          chassis: 'Malformed',
          variant: 'A',
          data: { unitType, tonnage: 50 },
        });
        if (!created.success) throw new Error(created.error.message);
        const id = created.data.id;
        const db = getSQLiteService().getDatabase();
        db.prepare('UPDATE custom_units SET data = ? WHERE id = ?').run(
          '{broken',
          id,
        );
        const before = repository.getById(id);
        const versions = () =>
          db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id);
        const history = versions();

        expect(versionRepository.revert(id, 1)).toMatchObject({
          success: false,
          error: { errorCode },
        });
        expect(repository.getById(id)).toEqual(before);
        expect(versions()).toEqual(history);
      },
    );

    it.each([
      ['BattleMech', 'VALIDATION_ERROR'],
      ['DropShip', 'READ_ONLY'],
    ])(
      'refuses malformed stored target version for %s without writes',
      (unitType, errorCode) => {
        const repository = getUnitRepository();
        const created = repository.create({
          chassis: 'MalformedTarget',
          variant: 'A',
          data: { unitType, tonnage: 50 },
        });
        if (!created.success) throw new Error(created.error.message);
        const id = created.data.id;
        const db = getSQLiteService().getDatabase();
        db.prepare(
          'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
        ).run('{broken', id);
        const before = repository.getById(id);
        const versions = () =>
          db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id);
        const history = versions();

        expect(versionRepository.revert(id, 1)).toMatchObject({
          success: false,
          error: { errorCode },
        });
        expect(repository.getById(id)).toEqual(before);
        expect(versions()).toEqual(history);
      },
    );

    it('returns READ_ONLY when non-capital stored data is malformed and revert target is capital', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'MalformedCapitalTarget',
        variant: 'A',
        data: { unitType: 'BattleMech', tonnage: 50 },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;
      const db = getSQLiteService().getDatabase();
      db.prepare('UPDATE custom_units SET data = ? WHERE id = ?').run(
        '{broken',
        id,
      );
      db.prepare(
        'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
      ).run(JSON.stringify({ unitType: 'DropShip', tonnage: 3600 }), id);
      const before = repository.getById(id);
      const versions = () =>
        db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id);
      const history = versions();

      expect(versionRepository.revert(id, 1)).toMatchObject({
        success: false,
        error: { errorCode: 'READ_ONLY' },
      });
      expect(repository.getById(id)).toEqual(before);
      expect(versions()).toEqual(history);
    });

    it('should create new version with old data', () => {
      const unitId = createTestUnit();
      updateTestUnit(unitId);
      updateTestUnit(unitId);

      // Revert to version 1
      const result = versionRepository.revert(unitId, 1);

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data.version).toBe(4); // New version created

      // Verify new version references revert source
      const history = versionRepository.getVersionHistory(unitId);
      expect(history[0].revertSource).toBe(1);
    });

    it('syncs tonnage, unit_type, tech_base, era, rules_level and class when reverting a 4.999 t support vehicle', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'Scout Buggy',
        variant: 'SB-1',
        data: {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 4.999,
          techBase: TechBase.INNER_SPHERE,
          era: Era.EARLY_SUCCESSION_WARS,
          rulesLevel: RulesLevel.STANDARD,
        },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;
      const original = repository.getById(id)!;

      const updated = repository.update(id, {
        data: {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 10,
          techBase: TechBase.CLAN,
          era: Era.CLAN_INVASION,
          rulesLevel: RulesLevel.ADVANCED,
        },
      });
      expect(updated.success).toBe(true);
      expect(repository.list()[0]).toMatchObject({
        tonnage: 10,
        weightClass: WeightClass.MEDIUM_SUPPORT,
      });

      const reverted = versionRepository.revert(id, 1, 'Restore 4.999 t v1');
      expect(reverted).toEqual({ success: true, data: { id, version: 3 } });

      const after = repository.getById(id)!;
      expect(after).toMatchObject({
        id: original.id,
        chassis: original.chassis,
        variant: original.variant,
        createdAt: original.createdAt,
        currentVersion: 3,
        tonnage: 4.999,
        unitType: UnitType.SUPPORT_VEHICLE,
        techBase: TechBase.INNER_SPHERE,
        era: Era.EARLY_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
      });
      expect(repository.list()[0]).toMatchObject({
        id: original.id,
        tonnage: 4.999,
        weightClass: WeightClass.SMALL_SUPPORT,
        currentVersion: 3,
      });
      expect(
        versionRepository.getVersionHistory(id).map((v) => ({
          version: v.version,
          revertSource: v.revertSource,
        })),
      ).toEqual([
        { version: 3, revertSource: 1 },
        { version: 2, revertSource: null },
        { version: 1, revertSource: null },
      ]);
    });

    it('restores 4.999 t Fixed-Wing Support tonnage and Small Support Vehicle class on revert', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'Boomerang',
        variant: 'Spotter',
        data: {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 4.999,
          techBase: TechBase.INNER_SPHERE,
          era: Era.EARLY_SUCCESSION_WARS,
          rulesLevel: RulesLevel.STANDARD,
        },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;

      const updated = repository.update(id, {
        data: {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 15,
          techBase: TechBase.CLAN,
          era: Era.DARK_AGE,
          rulesLevel: RulesLevel.ADVANCED,
        },
      });
      expect(updated.success).toBe(true);
      expect(repository.list()[0]).toMatchObject({
        tonnage: 15,
        weightClass: WeightClass.MEDIUM_SUPPORT,
      });

      const reverted = versionRepository.revert(id, 1);
      expect(reverted).toEqual({ success: true, data: { id, version: 3 } });
      expect(repository.getById(id)).toMatchObject({
        tonnage: 4.999,
        unitType: UnitType.CONVENTIONAL_FIGHTER,
        techBase: TechBase.INNER_SPHERE,
        era: Era.EARLY_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
      });
      expect(repository.list()[0]).toMatchObject({
        tonnage: 4.999,
        weightClass: WeightClass.SMALL_SUPPORT,
      });
    });

    it('restores original effective defaults when reverting to sparse v1 after metadata changes', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'SparseOrigin',
        variant: 'V1',
        data: { tonnage: 50 },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;

      repository.update(id, {
        data: {
          unitType: UnitType.VEHICLE,
          motionType: 'Tracked',
          tonnage: 35,
          techBase: TechBase.CLAN,
          era: Era.CLAN_INVASION,
          rulesLevel: RulesLevel.EXPERIMENTAL,
        },
      });

      const reverted = versionRepository.revert(id, 1);
      expect(reverted.success).toBe(true);
      expect(repository.getById(id)).toMatchObject({
        tonnage: 50,
        unitType: UnitType.BATTLEMECH,
        techBase: TechBase.INNER_SPHERE,
        era: Era.LATE_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
      });
      expect(repository.list()[0].weightClass).toBe(WeightClass.MEDIUM);
    });

    it('restores inherited metadata when reverting to a sparse intermediate version', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'SparseMid',
        variant: 'M1',
        data: {
          unitType: UnitType.VEHICLE,
          motionType: 'Tracked',
          tonnage: 35,
          techBase: TechBase.CLAN,
          era: Era.CLAN_INVASION,
          rulesLevel: RulesLevel.ADVANCED,
        },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;

      // Sparse v2 omits unitType/techBase/era/rulesLevel -> inherits Vehicle/Clan/etc.
      expect(repository.update(id, { data: { tonnage: 65 } }).success).toBe(
        true,
      );
      // v3 changes everything
      expect(
        repository.update(id, {
          data: {
            unitType: UnitType.BATTLEMECH,
            tonnage: 100,
            techBase: TechBase.INNER_SPHERE,
            era: Era.EARLY_SUCCESSION_WARS,
            rulesLevel: RulesLevel.STANDARD,
          },
        }).success,
      ).toBe(true);

      const reverted = versionRepository.revert(id, 2);
      expect(reverted.success).toBe(true);
      expect(repository.getById(id)).toMatchObject({
        tonnage: 65,
        unitType: UnitType.VEHICLE,
        techBase: TechBase.CLAN,
        era: Era.CLAN_INVASION,
        rulesLevel: RulesLevel.ADVANCED,
      });
      expect(repository.list()[0].weightClass).toBe(WeightClass.HEAVY);
    });

    it('restores original effective defaults when reverting to a prior revert of sparse v1', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'RevertChain',
        variant: 'C1',
        data: { tonnage: 50 },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;

      // v2 changes type & techBase
      repository.update(id, {
        data: {
          unitType: UnitType.VEHICLE,
          motionType: 'Tracked',
          tonnage: 35,
          techBase: TechBase.CLAN,
        },
      });
      // v3 reverts to sparse v1
      expect(versionRepository.revert(id, 1).success).toBe(true);
      // v4 changes again
      repository.update(id, {
        data: {
          unitType: UnitType.VEHICLE,
          motionType: 'Tracked',
          tonnage: 60,
          techBase: TechBase.CLAN,
        },
      });
      // v5 reverts to v3 (whose revertSource is sparse v1)
      expect(versionRepository.revert(id, 3)).toEqual({
        success: true,
        data: { id, version: 5 },
      });
      expect(repository.getById(id)).toMatchObject({
        tonnage: 50,
        unitType: UnitType.BATTLEMECH,
        techBase: TechBase.INNER_SPHERE,
        era: Era.LATE_SUCCESSION_WARS,
        rulesLevel: RulesLevel.STANDARD,
      });
    });

    it.each(['null', '[]', '"text"'])(
      'refuses non-object JSON (%s) in target version without writes',
      (json) => {
        const repository = getUnitRepository();
        const created = repository.create({
          chassis: 'NonObject',
          variant: 'N1',
          data: { unitType: UnitType.BATTLEMECH, tonnage: 50 },
        });
        if (!created.success) throw new Error(created.error.message);
        const id = created.data.id;
        const db = getSQLiteService().getDatabase();
        db.prepare(
          'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
        ).run(json, id);
        const before = repository.getById(id);

        expect(versionRepository.revert(id, 1)).toMatchObject({
          success: false,
          error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
        });
        expect(repository.getById(id)).toEqual(before);
      },
    );

    it('refuses to revert to a target version with bad explicit design tonnage without writes', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'Tampered',
        variant: 'T1',
        data: { unitType: UnitType.BATTLEMECH, tonnage: 50 },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;
      const db = getSQLiteService().getDatabase();
      db.prepare(
        'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
      ).run(
        JSON.stringify({ unitType: UnitType.BATTLEMECH, tonnage: -10 }),
        id,
      );
      const before = repository.getById(id);
      const historyBefore = db
        .prepare('SELECT * FROM unit_versions WHERE unit_id = ?')
        .all(id);

      expect(versionRepository.revert(id, 1)).toMatchObject({
        success: false,
        error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
      });
      expect(repository.getById(id)).toEqual(before);
      expect(
        db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id),
      ).toEqual(historyBefore);
    });

    it('rolls back custom_units metadata columns atomically if version insert fails during revert', () => {
      const repository = getUnitRepository();
      const created = repository.create({
        chassis: 'Atomic',
        variant: 'A1',
        data: {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 4.999,
          techBase: TechBase.INNER_SPHERE,
          era: Era.EARLY_SUCCESSION_WARS,
          rulesLevel: RulesLevel.STANDARD,
        },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;
      repository.update(id, {
        data: {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 10,
          techBase: TechBase.CLAN,
          era: Era.CLAN_INVASION,
          rulesLevel: RulesLevel.ADVANCED,
        },
      });
      const before = repository.getById(id);
      const db = getSQLiteService().getDatabase();
      const historyBefore = db
        .prepare('SELECT * FROM unit_versions WHERE unit_id = ?')
        .all(id);

      db.exec(`
        CREATE TEMP TRIGGER fail_revert_version_insert
        BEFORE INSERT ON unit_versions
        WHEN NEW.revert_source IS NOT NULL
        BEGIN
          SELECT RAISE(ABORT, 'simulated revert version insert failure');
        END;
      `);

      const reverted = versionRepository.revert(id, 1);

      expect(reverted).toMatchObject({
        success: false,
        error: { errorCode: UnitErrorCode.DATABASE_ERROR },
      });
      expect(repository.getById(id)).toEqual(before);
      expect(
        db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id),
      ).toEqual(historyBefore);
    });

    it('should return error for non-existent version', () => {
      const unitId = createTestUnit();

      const result = versionRepository.revert(unitId, 999);

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.error.errorCode).toBe('VERSION_NOT_FOUND');
    });

    it('should return error for non-existent unit', () => {
      const result = versionRepository.revert('non-existent', 1);

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.error.errorCode).toBe('VERSION_NOT_FOUND');
    });
  });

  describe('getVersionCount', () => {
    it('should return correct version count', () => {
      const unitId = createTestUnit();
      updateTestUnit(unitId);
      updateTestUnit(unitId);

      const count = versionRepository.getVersionCount(unitId);

      expect(count).toBe(3);
    });

    it('should return 0 for non-existent unit', () => {
      const count = versionRepository.getVersionCount('non-existent');
      expect(count).toBe(0);
    });
  });
});
