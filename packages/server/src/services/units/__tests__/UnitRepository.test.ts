/**
 * Unit Repository Tests
 *
 * Tests for the SQLite-based unit repository.
 */

import fs from 'fs';
import path from 'path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  type CustomUnitRow,
  mapCustomUnitRowToIndexEntry,
} from '@/services/units/customUnitMetadata';
// Jest is the testing framework used in this project
import {
  type UnitRepository,
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitErrorCode } from '@/types/persistence/UnitPersistence';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

// Test database path
const TEST_DB_PATH = './data/test-mekstation.db';

describe('UnitRepository', () => {
  let repository: UnitRepository;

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

    // Initialize with test database
    const sqliteService = getSQLiteService({ path: TEST_DB_PATH });
    sqliteService.initialize();

    repository = getUnitRepository();
  });

  afterEach(() => {
    // Close database and clean up
    resetSQLiteService();
    resetUnitRepository();

    if (fs.existsSync(TEST_DB_PATH)) {
      fs.unlinkSync(TEST_DB_PATH);
    }
  });

  describe('create', () => {
    it('should create a new unit with version 1', () => {
      const result = repository.create({
        chassis: 'Atlas',
        variant: 'AS7-D-Test',
        data: {
          chassis: 'Atlas',
          variant: 'AS7-D-Test',
          tonnage: 100,
          techBase: TechBase.INNER_SPHERE,
          era: Era.LATE_SUCCESSION_WARS,
          rulesLevel: RulesLevel.STANDARD,
          unitType: 'BattleMech',
        },
      });

      expect(result.success).toBe(true);
      if (!result.success) return;
      expect(result.data.id).toBeDefined();
      expect(result.data.id).toMatch(/^custom-/);
      expect(result.data.version).toBe(1);
    });

    it('leaves no design behind when its first version cannot be written', () => {
      const db = getSQLiteService().getDatabase();
      db.exec(
        "CREATE TEMP TRIGGER no_history BEFORE INSERT ON unit_versions BEGIN SELECT RAISE(ABORT, 'history refused'); END",
      );

      const result = repository.create({
        chassis: 'Atlas',
        variant: 'AS7-D-Half',
        data: { chassis: 'Atlas', variant: 'AS7-D-Half', tonnage: 100 },
      });

      expect(result).toMatchObject({
        success: false,
        error: { errorCode: UnitErrorCode.DATABASE_ERROR },
      });
      expect(repository.list()).toEqual([]);
    });

    it('should reject duplicate names', () => {
      // Create first unit
      repository.create({
        chassis: 'Atlas',
        variant: 'AS7-D-Dup',
        data: { chassis: 'Atlas', variant: 'AS7-D-Dup', tonnage: 100 },
      });

      // Try to create duplicate
      const result = repository.create({
        chassis: 'Atlas',
        variant: 'AS7-D-Dup',
        data: { chassis: 'Atlas', variant: 'AS7-D-Dup', tonnage: 100 },
      });

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.error.errorCode).toBe('DUPLICATE_NAME');
    });

    it.each([
      ['zero on default BattleMech', { chassis: 'Zero', tonnage: 0 }],
      [
        'zero on Support Vehicle',
        {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 0,
        },
      ],
      [
        'zero on Fixed-Wing Support',
        {
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 0,
        },
      ],
      ['zero on ProtoMech', { unitType: UnitType.PROTOMECH, tonnage: 0 }],
      ['zero on DropShip', { unitType: UnitType.DROPSHIP, tonnage: 0 }],
      [
        'negative on BattleMech',
        { unitType: UnitType.BATTLEMECH, tonnage: -5 },
      ],
      [
        'negative fractional on Support Vehicle',
        {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: -0.001,
        },
      ],
      ['negative on Infantry', { unitType: UnitType.INFANTRY, tonnage: -1 }],
      [
        'negative on Battle Armor',
        { unitType: UnitType.BATTLE_ARMOR, tonnage: -1 },
      ],
      ['NaN on BattleMech', { unitType: UnitType.BATTLEMECH, tonnage: NaN }],
      ['NaN on Infantry', { unitType: UnitType.INFANTRY, tonnage: NaN }],
      [
        'Infinity on Vehicle',
        { unitType: UnitType.VEHICLE, tonnage: Infinity },
      ],
      [
        '-Infinity on Aerospace',
        { unitType: UnitType.AEROSPACE, tonnage: -Infinity },
      ],
      ['null on BattleMech', { unitType: UnitType.BATTLEMECH, tonnage: null }],
      [
        'string on BattleMech',
        { unitType: UnitType.BATTLEMECH, tonnage: '50' },
      ],
    ])(
      'rejects bad explicit design tonnage (%s) before writing to SQLite',
      (_label, data) => {
        const result = repository.create({
          chassis: 'Invalid',
          variant: 'Bad-Mass',
          data,
        });

        expect(result).toMatchObject({
          success: false,
          error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
        });
        expect(repository.list()).toEqual([]);
        const db = getSQLiteService().getDatabase();
        expect(
          (
            db.prepare('SELECT COUNT(*) as c FROM unit_versions').get() as {
              c: number;
            }
          ).c,
        ).toBe(0);
      },
    );

    it('accepts tonnageless Infantry/BattleArmor and sparse valid designs without inferring mass', () => {
      const infantryOmitted = repository.create({
        chassis: 'Foot Platoon',
        variant: 'Rifle',
        data: {
          family: 'infantry',
          unitType: UnitType.INFANTRY,
          platoon: { squadSize: 7, squadCount: 4, totalTroopers: 28 },
        },
      });
      const infantryZero = repository.create({
        chassis: 'Jump Platoon',
        variant: 'Laser',
        data: { unitType: UnitType.INFANTRY, tonnage: 0 },
      });
      const baOmitted = repository.create({
        chassis: 'Elemental',
        variant: 'Sparse',
        data: {
          family: 'battlearmor',
          unitType: UnitType.BATTLE_ARMOR,
          squadSize: 5,
        },
      });
      const baZero = repository.create({
        chassis: 'Elemental',
        variant: 'Zero',
        data: { unitType: UnitType.BATTLE_ARMOR, tonnage: 0 },
      });
      const sparseMech = repository.create({
        chassis: 'SparseMech',
        variant: 'Draft',
        data: { chassis: 'SparseMech', variant: 'Draft' },
      });

      for (const created of [
        infantryOmitted,
        infantryZero,
        baOmitted,
        baZero,
        sparseMech,
      ]) {
        expect(created.success).toBe(true);
        if (!created.success) continue;
        expect(repository.getById(created.data.id)?.tonnage).toBe(0);
      }
    });
  });

  describe('getById', () => {
    it('should return the unit after creation', () => {
      const createResult = repository.create({
        chassis: 'Timber Wolf',
        variant: 'Prime-Test',
        data: {
          chassis: 'Timber Wolf',
          variant: 'Prime-Test',
          tonnage: 75,
          techBase: TechBase.CLAN,
        },
      });

      expect(createResult.success).toBe(true);
      if (!createResult.success) return;
      const unit = repository.getById(createResult.data.id);

      expect(unit).not.toBeNull();
      expect(unit?.chassis).toBe('Timber Wolf');
      expect(unit?.variant).toBe('Prime-Test');
      expect(unit?.tonnage).toBe(75);
      expect(unit?.currentVersion).toBe(1);
    });
  });

  describe('update', () => {
    it.each([
      ['BattleMech', 'VALIDATION_ERROR'],
      ['DropShip', 'READ_ONLY'],
    ])(
      'refuses malformed stored %s data without writes',
      (unitType, errorCode) => {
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

        expect(repository.update(id, { data: { tonnage: 55 } })).toMatchObject({
          success: false,
          error: { errorCode },
        });
        expect(repository.getById(id)).toEqual(before);
        expect(versions()).toEqual(history);
      },
    );

    it('returns READ_ONLY when non-capital stored data is malformed and proposed data is capital', () => {
      const created = repository.create({
        chassis: 'MalformedCapitalProposal',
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
      const before = repository.getById(id);
      const versions = () =>
        db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id);
      const history = versions();

      expect(
        repository.update(id, {
          data: { unitType: 'DropShip', tonnage: 3600 },
        }),
      ).toMatchObject({
        success: false,
        error: { errorCode: 'READ_ONLY' },
      });
      expect(repository.getById(id)).toEqual(before);
      expect(versions()).toEqual(history);
    });

    it('should increment version on update', () => {
      // Create unit
      const createResult = repository.create({
        chassis: 'Marauder',
        variant: 'MAD-3R-Test',
        data: { chassis: 'Marauder', variant: 'MAD-3R-Test', tonnage: 75 },
      });

      expect(createResult.success).toBe(true);
      if (!createResult.success) return;

      // Update unit
      const updateResult = repository.update(createResult.data.id, {
        data: {
          chassis: 'Marauder',
          variant: 'MAD-3R-Test',
          tonnage: 75,
          armor: 200,
        },
      });

      expect(updateResult.success).toBe(true);
      if (!updateResult.success) return;
      expect(updateResult.data.version).toBe(2);

      // Verify version incremented
      const unit = repository.getById(createResult.data.id);
      expect(unit?.currentVersion).toBe(2);
    });

    it('should return error for non-existent unit', () => {
      const result = repository.update('non-existent-id', {
        data: { tonnage: 100 },
      });

      expect(result.success).toBe(false);
      if (result.success) return;
      expect(result.error.errorCode).toBe('NOT_FOUND');
    });

    it.each([0, -5, NaN, Infinity, null, '50'] as const)(
      'rejects bad explicit tonnage (%p) on update without mutating unit or version history',
      (badTonnage) => {
        const created = repository.create({
          chassis: 'Boomerang',
          variant: 'Spotter',
          data: {
            unitType: UnitType.CONVENTIONAL_FIGHTER,
            subType: 'FixedWingSupport',
            tonnage: 4.999,
          },
        });
        if (!created.success) throw new Error(created.error.message);
        const id = created.data.id;
        const before = repository.getById(id);
        const db = getSQLiteService().getDatabase();
        const historyBefore = db
          .prepare('SELECT * FROM unit_versions WHERE unit_id = ?')
          .all(id);

        const updated = repository.update(id, {
          data: {
            unitType: UnitType.CONVENTIONAL_FIGHTER,
            subType: 'FixedWingSupport',
            tonnage: badTonnage,
          },
        });

        expect(updated).toMatchObject({
          success: false,
          error: { errorCode: UnitErrorCode.VALIDATION_ERROR },
        });
        expect(repository.getById(id)).toEqual(before);
        expect(
          db.prepare('SELECT * FROM unit_versions WHERE unit_id = ?').all(id),
        ).toEqual(historyBefore);
      },
    );

    it('preserves raw fractional tonnage on sparse update and updates class when tonnage changes across 5 t', () => {
      const created = repository.create({
        chassis: 'Boomerang',
        variant: 'FWS-1',
        data: {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 15,
        },
      });
      if (!created.success) throw new Error(created.error.message);
      const id = created.data.id;
      expect(repository.list()[0].weightClass).toBe(WeightClass.MEDIUM_SUPPORT);

      const shrunk = repository.update(id, {
        data: {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 4.999,
        },
      });
      expect(shrunk.success).toBe(true);
      expect(repository.getById(id)?.tonnage).toBe(4.999);
      expect(repository.list()[0]).toMatchObject({
        tonnage: 4.999,
        weightClass: WeightClass.SMALL_SUPPORT,
      });

      const sparse = repository.update(id, {
        data: {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          notes: 'sparse update without tonnage',
        },
      });
      expect(sparse.success).toBe(true);
      expect(repository.getById(id)?.tonnage).toBe(4.999);
      expect(repository.list()[0].weightClass).toBe(WeightClass.SMALL_SUPPORT);
    });
  });

  describe('delete', () => {
    it('should delete existing unit', () => {
      // Create unit
      const createResult = repository.create({
        chassis: 'Warhammer',
        variant: 'WHM-6R-Test',
        data: { chassis: 'Warhammer', variant: 'WHM-6R-Test', tonnage: 70 },
      });

      expect(createResult.success).toBe(true);
      if (!createResult.success) return;

      // Delete unit
      const deleteResult = repository.delete(createResult.data.id);
      expect(deleteResult.success).toBe(true);

      // Verify deleted
      const unit = repository.getById(createResult.data.id);
      expect(unit).toBeNull();
    });
  });

  describe('list', () => {
    it('skips a row whose stored data is not JSON and lists the rest', () => {
      const [broken] = ['Broken', 'Sound'].map(
        (variant) =>
          repository.create({
            chassis: 'Atlas',
            variant,
            data: { chassis: 'Atlas', variant, tonnage: 100 },
          }).data!.id,
      );
      getSQLiteService()
        .getDatabase()
        .prepare("UPDATE custom_units SET data = '{broken' WHERE id = ?")
        .run(broken);
      const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});

      expect(repository.list().map((unit) => unit.variant)).toEqual(['Sound']);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining(broken!));
      warn.mockRestore();
    });

    it('lists every kind of saved value as a json_extract of its own reads it', () => {
      const facts = {
        family: '$.family',
        year: '$.year',
        motion_type: '$.motionType',
        weight_class: '$.weightClass',
        editor_weight_class: '$.smallUnitEditor.weightClass',
        sub_type: '$.subType',
        aerospace_sub_type: '$.aerospaceSubType',
        is_fixed_wing_support: '$.isFixedWingSupport',
        editor_aerospace_sub_type: '$.aerospaceEditor.aerospaceSubType',
        editor_is_fixed_wing_support: '$.aerospaceEditor.isFixedWingSupport',
      };
      const values = `true false null 0 1 3025 3025.0 1.5 1e999 9007199254740993
         3025.12345678901234567 "" "3025" "vehicles" "aerospace" "Tracked"
         "HEAVY" "FixedWingSupport" "DropShip" "a\\u0000b" [true]
         {"a":[false,null]}`.split(/\s+/);
      const unitTypes = ['BattleMech', 'Support Vehicle', 'Battle Armor'];
      const db = getSQLiteService().getDatabase();
      const insert = db.prepare(`
        INSERT INTO custom_units (id, chassis, variant, tonnage, tech_base, era,
          rules_level, unit_type, data, created_at, updated_at)
        VALUES (?, 'Fact', ?, 150, 'Clan', 'stored era', 'standard', ?, ?, '', '')`);
      db.transaction(() => {
        for (const [name, path] of Object.entries(facts))
          for (const unitType of unitTypes)
            for (const value of values) {
              const [outer, inner] = path.slice(2).split('.');
              const fact = inner
                ? `"${outer}":{"${inner}":${value}}`
                : `"${outer}":${value}`;
              const motion =
                path === facts.motion_type ? '' : ',"motionType":"Rail"';
              const id = `custom-${name}-${unitType}-${value}`;
              insert.run(id, id, unitType, `{${fact}${motion}}`);
            }
      })();
      const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});

      const expected = db
        .prepare(
          `SELECT *, ${Object.entries(facts)
            .map(([name, path]) => `json_extract(data, '${path}') AS ${name}`)
            .join(', ')} FROM custom_units ORDER BY chassis, variant`,
        )
        .all()
        .flatMap((row) => {
          try {
            return [mapCustomUnitRowToIndexEntry(row as CustomUnitRow)];
          } catch {
            return [];
          }
        });
      expect(repository.list()).toEqual(expected);
      // A support vehicle without a known motion type is refused.
      expect(warn).toHaveBeenCalledTimes(
        Object.keys(facts).length * unitTypes.length * values.length -
          expected.length,
      );
      expect(warn).toHaveBeenCalledTimes(values.length - 1);
      warn.mockRestore();
    });

    it.each([
      ['Battle Armor', 4, { weightClass: 'HEAVY' }, WeightClass.HEAVY],
      [
        'BattleArmor',
        4,
        { smallUnitEditor: { weightClass: 'Medium' } },
        WeightClass.MEDIUM,
      ],
      [
        'BattleArmor',
        4,
        { weightClass: 'MEDIUM', smallUnitEditor: { weightClass: 'Assault' } },
        WeightClass.ASSAULT,
      ],
      ['Infantry', 0, {}, WeightClass.LIGHT],
      ['ProtoMech', 8, { weightClass: 'HEAVY' }, WeightClass.ASSAULT],
    ] as const)(
      'reads %s class from saved facts at %s t (%j)',
      (unitType, tonnage, facts, expected) => {
        const created = repository.create({
          chassis: 'Class',
          variant: 'Saved',
          data: { chassis: 'Class', unitType, tonnage, ...facts },
        });
        expect(created.success).toBe(true);
        expect(repository.list()).toEqual([
          expect.objectContaining({ weightClass: expected, tonnage }),
        ]);
      },
    );

    // ROADMAP 3.2.9: vehicles take the vehicle owner's class, never the Mek bands.
    it.each([
      ['Vehicle', 37, 'Tracked', WeightClass.LIGHT],
      ['Vehicle', 150, 'Tracked', WeightClass.SUPERHEAVY],
      ['Support Vehicle', 60, 'Hover', WeightClass.LARGE_SUPPORT],
      ['Support Vehicle', 60, 'Tracked', WeightClass.MEDIUM_SUPPORT],
      ['BattleMech', 50, undefined, WeightClass.MEDIUM],
    ])(
      'lists a %s of %s t (%s) as %s',
      (unitType, tonnage, motionType, cls) => {
        repository.create({
          chassis: 'Class',
          variant: `${unitType}-${tonnage}-${motionType}`,
          data: { chassis: 'Class', unitType, tonnage, motionType },
        });
        expect(repository.list()[0].weightClass).toBe(cls);
      },
    );

    // Pinned MegaMek 48fcb2f64 EntityWeightClass.java:76,92-93,100-104,277-318:
    // saved aerospace, fixed-wing support (including 4.999 t) and capital rows
    // use the aerospace weight-class owner rather than BattleMech bands.
    it.each([
      [
        '4.999 t Fixed-Wing Support via subType',
        {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 4.999,
        },
        4.999,
        WeightClass.SMALL_SUPPORT,
      ],
      [
        '4.999 t Fixed-Wing Support via top-level isFixedWingSupport boolean',
        {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
          isFixedWingSupport: true,
          tonnage: 4.999,
        },
        4.999,
        WeightClass.SMALL_SUPPORT,
      ],
      [
        '4.999 t Fixed-Wing Support via aerospaceEditor extension',
        {
          family: 'aerospace',
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          aerospaceEditor: {
            aerospaceSubType: AerospaceSubType.CONVENTIONAL_FIGHTER,
            isFixedWingSupport: true,
          },
          tonnage: 4.999,
        },
        4.999,
        WeightClass.SMALL_SUPPORT,
      ],
      [
        '5 t Fixed-Wing Support',
        {
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 5,
        },
        5,
        WeightClass.MEDIUM_SUPPORT,
      ],
      [
        '150 t Fixed-Wing Support',
        {
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: 'FixedWingSupport',
          tonnage: 150,
        },
        150,
        WeightClass.LARGE_SUPPORT,
      ],
      [
        '4.999 t Support Vehicle (Wheeled)',
        {
          unitType: UnitType.SUPPORT_VEHICLE,
          motionType: 'Wheeled',
          tonnage: 4.999,
        },
        4.999,
        WeightClass.SMALL_SUPPORT,
      ],
      [
        '45 t Aerospace Fighter',
        {
          unitType: UnitType.AEROSPACE,
          subType: AerospaceSubType.AEROSPACE_FIGHTER,
          tonnage: 45,
        },
        45,
        WeightClass.LIGHT,
      ],
      [
        '70 t Aerospace Fighter',
        {
          unitType: UnitType.AEROSPACE,
          subType: AerospaceSubType.AEROSPACE_FIGHTER,
          tonnage: 70,
        },
        70,
        WeightClass.MEDIUM,
      ],
      [
        '100 t Aerospace Fighter (Heavy, no Assault)',
        {
          unitType: UnitType.AEROSPACE,
          subType: AerospaceSubType.AEROSPACE_FIGHTER,
          tonnage: 100,
        },
        100,
        WeightClass.HEAVY,
      ],
      [
        '50 t Conventional Fighter (non-support)',
        {
          unitType: UnitType.CONVENTIONAL_FIGHTER,
          subType: AerospaceSubType.CONVENTIONAL_FIGHTER,
          isFixedWingSupport: false,
          tonnage: 50,
        },
        50,
        WeightClass.MEDIUM,
      ],
      [
        '200 t Small Craft',
        {
          unitType: UnitType.SMALL_CRAFT,
          subType: AerospaceSubType.SMALL_CRAFT,
          tonnage: 200,
        },
        200,
        WeightClass.SMALL_CRAFT,
      ],
      [
        '2499 t Small DropShip',
        { unitType: UnitType.DROPSHIP, tonnage: 2499 },
        2499,
        WeightClass.SMALL_DROPSHIP,
      ],
      [
        '3600 t Medium DropShip',
        { unitType: UnitType.DROPSHIP, tonnage: 3600 },
        3600,
        WeightClass.MEDIUM_DROPSHIP,
      ],
      [
        '12000 t Large DropShip',
        { unitType: UnitType.DROPSHIP, tonnage: 12000 },
        12000,
        WeightClass.LARGE_DROPSHIP,
      ],
      [
        '500000 t Small Capital Ship',
        { unitType: UnitType.JUMPSHIP, tonnage: 500000 },
        500000,
        WeightClass.SMALL_CAPITAL,
      ],
      [
        '800000 t Large Capital Ship',
        { unitType: UnitType.WARSHIP, tonnage: 800000 },
        800000,
        WeightClass.LARGE_CAPITAL,
      ],
    ])(
      'lists %s with exact raw tonnage and matching class',
      (_label, data, expectedTonnage, expectedClass) => {
        const created = repository.create({
          chassis: 'AeroClass',
          variant: _label,
          data,
        });
        expect(created.success).toBe(true);
        const [entry] = repository.list();
        expect(entry.tonnage).toBe(expectedTonnage);
        expect(entry.weightClass).toBe(expectedClass);
      },
    );

    it('skips and logs a support vehicle the owner refuses, keeping the other rows', () => {
      const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
      const save = (variant: string, data: Record<string, unknown>) =>
        repository.create({
          chassis: 'Row',
          variant,
          data: { chassis: 'Row', variant, ...data },
        });
      save('A', { unitType: 'Vehicle', tonnage: 37, motionType: 'Tracked' });
      const bad = save('B', { unitType: 'Support Vehicle', tonnage: 20 });
      save('C', { unitType: 'BattleMech', tonnage: 50 });
      if (!bad.success) throw new Error('fixture save failed');

      const units = repository.list();

      expect(units.map((unit) => unit.variant)).toEqual(['A', 'C']);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toMatch(
        new RegExp(
          `^Skipping custom unit row 1 "${bad.data.id}": .*has no pinned size table`,
        ),
      );
      warn.mockRestore();
    });
  });

  describe('suggestCloneName', () => {
    it('should suggest unique name with -Custom-1 suffix', () => {
      const suggestion = repository.suggestCloneName('Atlas', 'AS7-D');

      expect(suggestion.chassis).toBe('Atlas');
      expect(suggestion.suggestedVariant).toBe('AS7-D-Custom-1');
    });

    it('should increment suffix if name exists', () => {
      // Create unit with -Custom-1
      repository.create({
        chassis: 'Atlas',
        variant: 'AS7-D-Custom-1',
        data: { chassis: 'Atlas', variant: 'AS7-D-Custom-1', tonnage: 100 },
      });

      const suggestion = repository.suggestCloneName('Atlas', 'AS7-D');

      expect(suggestion.suggestedVariant).toBe('AS7-D-Custom-2');
    });
  });
});
