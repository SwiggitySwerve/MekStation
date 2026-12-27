import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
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

describe('VersionRepository', () => {
  let versionRepository: VersionRepository;

  beforeEach(() => {
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
    getSQLiteService({ path: ':memory:' }).initialize();
    versionRepository = getVersionRepository();
  });

  afterEach(() => {
    resetSQLiteService();
    resetUnitRepository();
    resetVersionRepository();
  });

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

  /** Runs `act`, then checks the unit and its versions are as they were. */
  function unchangedAfter(id: string, act: () => void): void {
    const db = getSQLiteService().getDatabase();
    const stored = () => ({
      unit: getUnitRepository().getById(id),
      versions: db
        .prepare('SELECT * FROM unit_versions WHERE unit_id = ?')
        .all(id),
    });
    const before = stored();
    act();
    expect(stored()).toEqual(before);
  }

  describe('getVersionHistory', () => {
    it('should return empty array for non-existent unit', () => {
      const history = versionRepository.getVersionHistory('non-existent');
      expect(history).toEqual([]);
    });
  });

  describe('getVersion', () => {
    it('should return null for non-existent version', () => {
      const unitId = createTestUnit();

      const version = versionRepository.getVersion(unitId, 999);

      expect(version).toBeNull();
    });
  });

  describe('revert', () => {
    const broken = '{broken';
    const dropShip = JSON.stringify({ unitType: 'DropShip', tonnage: 3600 });
    const negative = JSON.stringify({ unitType: 'BattleMech', tonnage: -10 });

    // Each row overwrites the stored unit, version 1 (the target), or both.
    it.each([
      ['broken stored data', 'BattleMech', broken, null, 'VALIDATION_ERROR'],
      ['broken stored data', 'DropShip', broken, null, 'READ_ONLY'],
      ['a broken target', 'BattleMech', null, broken, 'VALIDATION_ERROR'],
      ['a broken target', 'DropShip', null, broken, 'READ_ONLY'],
      [
        'broken data, capital target',
        'BattleMech',
        broken,
        dropShip,
        'READ_ONLY',
      ],
      ['a null target', 'BattleMech', null, 'null', 'VALIDATION_ERROR'],
      ['an array target', 'BattleMech', null, '[]', 'VALIDATION_ERROR'],
      ['a text target', 'BattleMech', null, '"text"', 'VALIDATION_ERROR'],
      [
        'tonnage -10 in the target',
        'BattleMech',
        null,
        negative,
        'VALIDATION_ERROR',
      ],
    ])(
      'refuses %s (%s unit) without writes',
      (_case, unitType, stored, target, errorCode) => {
        const created = getUnitRepository().create({
          chassis: 'Refused',
          variant: 'A',
          data: { unitType, tonnage: 50 },
        });
        if (!created.success) throw new Error(created.error.message);
        const id = created.data.id;
        const db = getSQLiteService().getDatabase();
        if (stored !== null) {
          db.prepare('UPDATE custom_units SET data = ? WHERE id = ?').run(
            stored,
            id,
          );
        }
        if (target !== null) {
          db.prepare(
            'UPDATE unit_versions SET data = ? WHERE unit_id = ? AND version = 1',
          ).run(target, id);
        }

        unchangedAfter(id, () =>
          expect(versionRepository.revert(id, 1)).toMatchObject({
            success: false,
            error: { errorCode },
          }),
        );
      },
    );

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

      repository.update(id, {
        data: {
          unitType: UnitType.VEHICLE,
          motionType: 'Tracked',
          tonnage: 35,
          techBase: TechBase.CLAN,
        },
      });
      expect(versionRepository.revert(id, 1).success).toBe(true);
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
  });
});
