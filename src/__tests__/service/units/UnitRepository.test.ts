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
// Jest is the testing framework used in this project
import {
  UnitRepository,
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { Era } from '@/types/enums/Era';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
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
  });

  describe('getById', () => {
    it('should return null for non-existent unit', () => {
      const unit = repository.getById('non-existent-id');
      expect(unit).toBeNull();
    });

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
    it('should return empty array when no units', () => {
      const units = repository.list();
      expect(units).toEqual([]);
    });

    it('should return all units', () => {
      // Create multiple units
      repository.create({
        chassis: 'Atlas',
        variant: 'List-1',
        data: { chassis: 'Atlas', variant: 'List-1', tonnage: 100 },
      });
      repository.create({
        chassis: 'Hunchback',
        variant: 'List-2',
        data: { chassis: 'Hunchback', variant: 'List-2', tonnage: 50 },
      });

      const units = repository.list();

      expect(units.length).toBe(2);
      expect(units.some((u) => u.chassis === 'Atlas')).toBe(true);
      expect(units.some((u) => u.chassis === 'Hunchback')).toBe(true);
    });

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

  describe('findByName', () => {
    it('should find unit by name (case-insensitive)', () => {
      repository.create({
        chassis: 'Timber Wolf',
        variant: 'Prime',
        data: { chassis: 'Timber Wolf', variant: 'Prime', tonnage: 75 },
      });

      const found = repository.findByName('timber wolf', 'PRIME');

      expect(found).not.toBeNull();
      expect(found?.chassis).toBe('Timber Wolf');
    });

    it('should return null for non-existent name', () => {
      const found = repository.findByName('NonExistent', 'Variant');
      expect(found).toBeNull();
    });
  });
});
