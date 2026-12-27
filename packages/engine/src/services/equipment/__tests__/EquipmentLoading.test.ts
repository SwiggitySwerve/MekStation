/**
 * Checks the on-disk equipment schema and data files.
 */

import * as fs from 'fs';
import * as path from 'path';

const DATA_PATH = path.join(
  __dirname,
  '../../../../../../public/data/equipment',
);
const OFFICIAL_PATH = path.join(DATA_PATH, 'official');
const SCHEMA_PATH = path.join(DATA_PATH, '_schema');

describe('Equipment Data Loading', () => {
  // ============================================================================
  // Schema Files
  // ============================================================================
  describe('Schema Files', () => {
    const expectedSchemas = [
      'weapon-schema.json',
      'ammunition-schema.json',
      'electronics-schema.json',
      'misc-equipment-schema.json',
      'physical-weapon-schema.json',
      'unit-schema.json',
    ];

    expectedSchemas.forEach((schema) => {
      it(`${schema} should be valid JSON Schema`, () => {
        const schemaPath = path.join(SCHEMA_PATH, schema);
        const content = fs.readFileSync(schemaPath, 'utf-8');
        const parsed = JSON.parse(content) as {
          $schema?: string;
          type?: string;
        };

        // Basic JSON Schema requirements
        expect(parsed).toHaveProperty('$schema');
        expect(parsed).toHaveProperty('type');
      });
    });
  });

  // ============================================================================
  // Weapon Data Validation
  // ============================================================================
  describe('Weapon Data Validation', () => {
    const weaponFiles = [
      'energy-laser.json',
      'energy-ppc.json',
      'energy-other.json',
      'ballistic-autocannon.json',
      'ballistic-gauss.json',
      'ballistic-machinegun.json',
      'ballistic-other.json',
      'missile-atm.json',
      'missile-lrm.json',
      'missile-mrm.json',
      'missile-other.json',
      'missile-srm.json',
      'physical.json',
    ];

    // Physical weapons have a different schema (tonnage-based formulas, no category/damage/heat/weight fields)
    const physicalWeaponFiles = ['physical.json'];
    const standardWeaponFiles = weaponFiles.filter(
      (f) => !physicalWeaponFiles.includes(f),
    );

    /** Registers the checks every weapon file gets, around its family's own. */
    const describeWeaponFile = (
      file: string,
      familyTests: (read: () => { items: unknown[]; count?: number }) => void,
    ) => {
      describe(file, () => {
        let fileData: { items: unknown[]; count?: number };

        beforeAll(() => {
          const filePath = path.join(OFFICIAL_PATH, 'weapons', file);
          const content = fs.readFileSync(filePath, 'utf-8');
          fileData = JSON.parse(content) as {
            items: unknown[];
            count?: number;
          };
        });

        it('should be a non-empty array', () => {
          expect(fileData.items.length).toBeGreaterThan(0);
        });

        familyTests(() => fileData);

        it('each weapon ID should be unique', () => {
          const ids = (fileData.items as Record<string, unknown>[]).map(
            (w) => w.id,
          );
          const uniqueIds = new Set(ids);
          expect(uniqueIds.size).toBe(ids.length);
        });
      });
    };

    standardWeaponFiles.forEach((file) => {
      describeWeaponFile(file, (read) => {
        it('count should match items length if present', () => {
          if (read().count !== undefined) {
            expect(read().count).toBe(read().items.length);
          }
        });

        it('each weapon should have required fields', () => {
          for (const weapon of read().items as Record<string, unknown>[]) {
            expect(weapon).toHaveProperty('id');
            expect(weapon).toHaveProperty('name');
            expect(weapon).toHaveProperty('techBase');
          }
        });

        it('each weapon should have valid techBase', () => {
          const validTechBases = ['INNER_SPHERE', 'CLAN', 'BOTH'];
          for (const weapon of read().items as Record<string, unknown>[]) {
            expect(validTechBases).toContain(weapon.techBase);
          }
        });
      });
    });

    physicalWeaponFiles.forEach((file) => {
      describeWeaponFile(file, (read) => {
        it('each physical weapon should have required fields', () => {
          for (const weapon of read().items as Record<string, unknown>[]) {
            expect(weapon).toHaveProperty('id');
            expect(weapon).toHaveProperty('name');
            expect(weapon).toHaveProperty('techBase');
            expect(weapon).toHaveProperty('rulesLevel');
          }
        });
      });
    });
  });

  // ============================================================================
  // Ammunition Data Validation
  // ============================================================================
  describe('Ammunition Data Validation', () => {
    const ammoFiles = [
      'artillery.json',
      'atm.json',
      'autocannon.json',
      'gauss.json',
      'lrm.json',
      'machinegun.json',
      'mrm.json',
      'narc.json',
      'other.json',
      'srm.json',
    ];

    ammoFiles.forEach((file) => {
      describe(file, () => {
        let fileData: { items: unknown[]; count?: number };
        let ammunition: unknown[];

        beforeAll(() => {
          const filePath = path.join(OFFICIAL_PATH, 'ammunition', file);
          const content = fs.readFileSync(filePath, 'utf-8');
          fileData = JSON.parse(content) as {
            items: unknown[];
            count?: number;
          };
          ammunition = fileData.items;
        });

        it('should be a non-empty array', () => {
          expect(ammunition.length).toBeGreaterThan(0);
        });

        it('count should match items length if present', () => {
          if (fileData.count !== undefined) {
            expect(fileData.count).toBe(ammunition.length);
          }
        });

        it('each ammo should have required fields', () => {
          for (const ammo of ammunition as Record<string, unknown>[]) {
            expect(ammo).toHaveProperty('id');
            expect(ammo).toHaveProperty('name');
            expect(ammo).toHaveProperty('techBase');
          }
        });

        it('each ammo ID should be unique', () => {
          const ids = (ammunition as Record<string, unknown>[]).map(
            (a) => a.id,
          );
          const uniqueIds = new Set(ids);
          expect(uniqueIds.size).toBe(ids.length);
        });
      });
    });
  });

  // ============================================================================
  // Electronics Data Validation
  // ============================================================================
  describe('Electronics Data Validation', () => {
    const electronicsFiles = [
      'ecm.json',
      'active-probe.json',
      'c3.json',
      'other.json',
    ];

    electronicsFiles.forEach((file) => {
      describe(file, () => {
        let fileData: { items: unknown[]; count: number };
        let electronics: unknown[];

        beforeAll(() => {
          const filePath = path.join(OFFICIAL_PATH, 'electronics', file);
          const content = fs.readFileSync(filePath, 'utf-8');
          fileData = JSON.parse(content) as { items: unknown[]; count: number };
          electronics = fileData.items;
        });

        it('should be a non-empty array', () => {
          expect(electronics.length).toBeGreaterThan(0);
        });

        it('count should match items length', () => {
          expect(fileData.count).toBe(electronics.length);
        });

        it('each electronics should have required fields', () => {
          for (const item of electronics as Record<string, unknown>[]) {
            expect(item).toHaveProperty('id');
            expect(item).toHaveProperty('name');
            expect(item).toHaveProperty('techBase');
            expect(item).toHaveProperty('weight');
            expect(item).toHaveProperty('criticalSlots');
          }
        });
      });
    });
  });
});
