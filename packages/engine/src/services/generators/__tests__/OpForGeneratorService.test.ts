/**
 * OpFor Generator Service Tests
 */

import {
  factionForceEntries,
  loadFactionForces,
} from '@/constants/scenario/rats/factionForces';
import { UnitTypeCategory } from '@/types/scenario';
import { Era } from '@/types/temporal/Era';

import { OpForGeneratorService } from '../OpForGeneratorService';
import { createOpForConfig } from './opForConfig.test-helpers';

describe('OpForGeneratorService', () => {
  let service: OpForGeneratorService;

  beforeAll(loadFactionForces);

  beforeEach(() => {
    service = new OpForGeneratorService();
  });

  describe('generate', () => {
    it('should generate an OpFor with correct structure', () => {
      const config = createOpForConfig(5000, 'DC', Era.LATE_SUCCESSION_WARS);
      const result = service.generate(config);

      expect(result).toBeDefined();
      expect(result.units).toBeDefined();
      expect(Array.isArray(result.units)).toBe(true);
      expect(result.units.length).toBeGreaterThan(0);
      expect(result.totalBV).toBeGreaterThan(0);
      expect(result.targetBV).toBe(5000);
      expect(result.metadata).toBeDefined();
      expect(result.metadata.faction).toBe('DC');
    });

    it('should generate units near the target BV', () => {
      const config = createOpForConfig(6000, 'LA', Era.LATE_SUCCESSION_WARS);
      const result = service.generate(config);

      // Should be within 20% of target
      expect(result.totalBV).toBeGreaterThan(4800); // 80%
      expect(result.totalBV).toBeLessThan(7200); // 120%
    });

    it('meets a force cheaper than its whole list with one unit', () => {
      const { units } = service.generate(createOpForConfig(90));
      expect(units).toHaveLength(1);
    });

    it('should apply difficulty multiplier', () => {
      const config = {
        ...createOpForConfig(5000, 'PIR', Era.CLAN_INVASION),
        difficultyMultiplier: 1.5,
      };
      const result = service.generate(config);

      // Target should be 5000 * 1.5 = 7500
      expect(result.targetBV).toBe(7500);
    });

    it('should generate pilots for each unit', () => {
      const config = createOpForConfig(5000);
      const result = service.generate(config);

      for (const unit of result.units) {
        expect(unit.pilot).toBeDefined();
        expect(unit.pilot.name).toBeDefined();
        expect(unit.pilot.name.length).toBeGreaterThan(0);
        expect(unit.pilot.gunnery).toBeGreaterThanOrEqual(1);
        expect(unit.pilot.gunnery).toBeLessThanOrEqual(6);
        expect(unit.pilot.piloting).toBeGreaterThanOrEqual(2);
        expect(unit.pilot.piloting).toBeLessThanOrEqual(7);
      }
    });

    it('should include unit metadata', () => {
      const config = createOpForConfig(5000);
      const result = service.generate(config);

      for (const unit of result.units) {
        expect(unit.sourceUnitId).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
        expect(unit.chassis).toBeDefined();
        expect(unit.variant).toBeDefined();
        expect(unit.designation).toBeDefined();
        expect(unit.bv).toBeGreaterThan(0);
        expect(unit.tonnage).toBeGreaterThan(0);
        expect(unit.unitType).toBe(UnitTypeCategory.BattleMech);
      }
    });
  });

  it('draws what the faction fields in the last year of the era', () => {
    const fielded = factionForceEntries('CW', 3061).map((e) => e.sourceUnitId);
    const { units } = service.generate(
      createOpForConfig(12000, 'CW', Era.CLAN_INVASION),
    );
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) expect(fielded).toContain(unit.sourceUnitId);
  });
});
