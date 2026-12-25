/**
 * Unit Loading Integration Tests
 *
 * Tests that unit data loads correctly from JSON files.
 * Validates era-based directory structure, file format, and index integrity.
 */

import * as fs from 'fs';
import * as path from 'path';

const UNITS_PATH = path.join(
  __dirname,
  '../../../../../../public/data/units/battlemechs',
);

describe('Unit Data Loading', () => {
  // ============================================================================
  // Directory Structure
  // ============================================================================
  describe('Directory Structure', () => {
    const expectedEras = [
      '1-age-of-war',
      '2-star-league',
      '3-succession-wars',
      '4-clan-invasion',
      '5-civil-war',
      '6-dark-age',
    ];

    expectedEras.forEach((era) => {
      it(`should have ${era} era folder`, () => {
        const eraPath = path.join(UNITS_PATH, era);
        expect(fs.existsSync(eraPath)).toBe(true);
      });
    });

    it('era folders should be numbered chronologically', () => {
      const dirs = fs
        .readdirSync(UNITS_PATH)
        .filter((f) => fs.statSync(path.join(UNITS_PATH, f)).isDirectory())
        .filter((f) => /^\d+-/.test(f));

      // Check ordering
      for (let i = 0; i < dirs.length - 1; i++) {
        const currentNum = parseInt(dirs[i].split('-')[0]);
        const nextNum = parseInt(dirs[i + 1].split('-')[0]);
        expect(currentNum).toBeLessThan(nextNum);
      }
    });
  });

  // ============================================================================
  // Rules Level Sub-directories
  // ============================================================================
  describe('Rules Level Sub-directories', () => {
    const era = '3-succession-wars'; // Use one with all rules levels
    const expectedRulesLevels = ['standard', 'advanced', 'experimental'];

    expectedRulesLevels.forEach((rulesLevel) => {
      it(`should have ${rulesLevel} sub-folder in ${era}`, () => {
        const rulesPath = path.join(UNITS_PATH, era, rulesLevel);
        expect(fs.existsSync(rulesPath)).toBe(true);
      });
    });
  });

  // ============================================================================
  // Master Index File
  // ============================================================================
  describe('Master Index File', () => {
    let index: {
      version: string;
      generatedAt: string;
      totalUnits: number;
      units: Array<{
        id: string;
        chassis: string;
        model: string;
        tonnage: number;
        techBase: string;
        year: number;
        role: string;
        path: string;
      }>;
    };

    beforeAll(() => {
      const indexPath = path.join(UNITS_PATH, 'index.json');
      const content = fs.readFileSync(indexPath, 'utf-8');
      index = JSON.parse(content) as typeof index;
    });

    it('should exist', () => {
      const indexPath = path.join(UNITS_PATH, 'index.json');
      expect(fs.existsSync(indexPath)).toBe(true);
    });

    it('should have version field', () => {
      expect(index).toHaveProperty('version');
      expect(typeof index.version).toBe('string');
    });

    it('should have generatedAt timestamp', () => {
      expect(index).toHaveProperty('generatedAt');
      expect(typeof index.generatedAt).toBe('string');
    });

    it('each unit entry should have required fields', () => {
      // Check first 50 units for performance
      const sample = index.units.slice(0, 50);
      for (const unit of sample) {
        expect(unit).toHaveProperty('id');
        expect(unit).toHaveProperty('chassis');
        expect(unit).toHaveProperty('model');
        expect(unit).toHaveProperty('tonnage');
        expect(unit).toHaveProperty('techBase');
        expect(unit).toHaveProperty('year');
        expect(unit).toHaveProperty('path');
      }
    });
  });

  // ============================================================================
  // Unit File Format Validation
  // ============================================================================
  describe('Unit File Format Validation', () => {
    // Find a sample unit file to validate
    const sampleUnitPath = path.join(
      UNITS_PATH,
      '2-star-league/standard/Atlas AS7-D.json',
    );

    describe('ISerializedUnit Schema Compliance', () => {
      let unit: Record<string, unknown>;

      beforeAll(() => {
        const content = fs.readFileSync(sampleUnitPath, 'utf-8');
        unit = JSON.parse(content) as Record<string, unknown>;
      });

      it('should have engine configuration', () => {
        expect(unit).toHaveProperty('engine');
        const engine = unit.engine as Record<string, unknown>;
        expect(engine).toHaveProperty('type');
        expect(engine).toHaveProperty('rating');
      });

      it('should have armor configuration', () => {
        expect(unit).toHaveProperty('armor');
        const armor = unit.armor as Record<string, unknown>;
        expect(armor).toHaveProperty('type');
        expect(armor).toHaveProperty('allocation');
      });
    });
  });

  // ============================================================================
  // Critical Slot Format Validation
  // ============================================================================
  describe('Critical Slot Format', () => {
    let unit: Record<string, unknown>;

    beforeAll(() => {
      const samplePath = path.join(
        UNITS_PATH,
        '2-star-league/standard/Atlas AS7-D.json',
      );
      const content = fs.readFileSync(samplePath, 'utf-8');
      unit = JSON.parse(content) as Record<string, unknown>;
    });

    it('should have correct slot counts per location', () => {
      const criticalSlots = unit.criticalSlots as Record<
        string,
        (string | null)[]
      >;

      // Head and legs should have 6 slots
      expect(criticalSlots.HEAD.length).toBe(6);
      expect(criticalSlots.LEFT_LEG.length).toBe(6);
      expect(criticalSlots.RIGHT_LEG.length).toBe(6);

      // Arms and torsos should have 12 slots
      expect(criticalSlots.LEFT_ARM.length).toBe(12);
      expect(criticalSlots.RIGHT_ARM.length).toBe(12);
      expect(criticalSlots.LEFT_TORSO.length).toBe(12);
      expect(criticalSlots.RIGHT_TORSO.length).toBe(12);
      expect(criticalSlots.CENTER_TORSO.length).toBe(12);
    });
  });

  // ============================================================================
  // Armor Allocation Format
  // ============================================================================
  describe('Armor Allocation Format', () => {
    let armor: {
      type: string;
      allocation: Record<string, number | { front: number; rear: number }>;
    };

    beforeAll(() => {
      const samplePath = path.join(
        UNITS_PATH,
        '2-star-league/standard/Atlas AS7-D.json',
      );
      const content = fs.readFileSync(samplePath, 'utf-8');
      const unit = JSON.parse(content) as { armor: typeof armor };
      armor = unit.armor;
    });

    it('non-torso locations should have integer values', () => {
      expect(typeof armor.allocation.HEAD).toBe('number');
      expect(typeof armor.allocation.LEFT_ARM).toBe('number');
      expect(typeof armor.allocation.RIGHT_ARM).toBe('number');
      expect(typeof armor.allocation.LEFT_LEG).toBe('number');
      expect(typeof armor.allocation.RIGHT_LEG).toBe('number');
    });

    it('torso locations should have front/rear object', () => {
      const leftTorso = armor.allocation.LEFT_TORSO as {
        front: number;
        rear: number;
      };
      expect(leftTorso).toHaveProperty('front');
      expect(leftTorso).toHaveProperty('rear');
      expect(typeof leftTorso.front).toBe('number');
      expect(typeof leftTorso.rear).toBe('number');
    });
  });

  // ============================================================================
  // Era Distribution
  // ============================================================================
  describe('Era Distribution', () => {
    it('should have units in each era', () => {
      const eras = fs
        .readdirSync(UNITS_PATH)
        .filter((f) => fs.statSync(path.join(UNITS_PATH, f)).isDirectory())
        .filter((f) => /^\d+-/.test(f));

      for (const era of eras) {
        const eraPath = path.join(UNITS_PATH, era);
        let unitCount = 0;

        // Count units in all rules level subdirs
        for (const rulesLevel of ['standard', 'advanced', 'experimental']) {
          const rulesPath = path.join(eraPath, rulesLevel);
          if (fs.existsSync(rulesPath)) {
            const files = fs
              .readdirSync(rulesPath)
              .filter((f) => f.endsWith('.json'));
            unitCount += files.length;
          }
        }

        expect(unitCount).toBeGreaterThan(0);
      }
    });
  });
});
