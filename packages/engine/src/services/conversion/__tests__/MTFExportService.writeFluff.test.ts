import type { ISerializedFluff } from '@/types/unit/UnitSerialization';

import {
  type MTFExportService,
  getMTFExportService,
} from '@/services/conversion/MTFExportService';

import { createMinimalUnit } from './MTFExportService.test-helpers';

describe('MTFExportService', () => {
  let service: MTFExportService;

  beforeEach(() => {
    service = getMTFExportService();
  });

  describe('writeFluff()', () => {
    it.each<[string, ISerializedFluff, string]>([
      [
        'overview',
        { overview: 'This is a test mech overview.' },
        'overview:This is a test mech overview.',
      ],
      [
        'capabilities',
        { capabilities: 'Fast and maneuverable.' },
        'capabilities:Fast and maneuverable.',
      ],
      [
        'deployment',
        { deployment: 'Common in militia forces.' },
        'deployment:Common in militia forces.',
      ],
      [
        'history',
        { history: 'Developed during the Succession Wars.' },
        'history:Developed during the Succession Wars.',
      ],
      [
        'manufacturer',
        { manufacturer: 'Acme BattleMech Industries' },
        'manufacturer:Acme BattleMech Industries',
      ],
      [
        'primaryFactory',
        { primaryFactory: 'Hesperus II' },
        'primaryfactory:Hesperus II',
      ],
    ])('should include %s when present', (_key, fluff, line) => {
      const unit = createMinimalUnit({ fluff });
      const result = service.export(unit);

      expect(result.content).toContain(line);
    });

    it('should include systemManufacturer when present', () => {
      const fluff: ISerializedFluff = {
        systemManufacturer: {
          Engine: 'Vlar 300',
          Armor: 'Durallex Light',
          Communications: 'Tek BattleCom',
        },
      };
      const unit = createMinimalUnit({ fluff });
      const result = service.export(unit);

      expect(result.content).toContain('systemmanufacturer:Engine:Vlar 300');
      expect(result.content).toContain(
        'systemmanufacturer:Armor:Durallex Light',
      );
      expect(result.content).toContain(
        'systemmanufacturer:Communications:Tek BattleCom',
      );
    });

    it('should include all fluff sections together', () => {
      const fluff: ISerializedFluff = {
        overview: 'A versatile medium BattleMech.',
        capabilities: 'Well-balanced firepower and armor.',
        deployment: 'Used throughout the Inner Sphere.',
        history: 'One of the most successful designs.',
        manufacturer: 'Bergan Industries',
        primaryFactory: 'New Avalon',
        systemManufacturer: {
          Engine: 'Omni 250',
          Armor: 'Starshield A',
        },
      };
      const unit = createMinimalUnit({ fluff });
      const result = service.export(unit);

      expect(result.content).toContain(
        'overview:A versatile medium BattleMech.',
      );
      expect(result.content).toContain(
        'capabilities:Well-balanced firepower and armor.',
      );
      expect(result.content).toContain(
        'deployment:Used throughout the Inner Sphere.',
      );
      expect(result.content).toContain(
        'history:One of the most successful designs.',
      );
      expect(result.content).toContain('manufacturer:Bergan Industries');
      expect(result.content).toContain('primaryfactory:New Avalon');
      expect(result.content).toContain('systemmanufacturer:Engine:Omni 250');
      expect(result.content).toContain('systemmanufacturer:Armor:Starshield A');
    });

    it('should omit fluff section when undefined', () => {
      const unit = createMinimalUnit();
      const result = service.export(unit);

      expect(result.content).not.toContain('overview:');
      expect(result.content).not.toContain('capabilities:');
      expect(result.content).not.toContain('deployment:');
      expect(result.content).not.toContain('history:');
      expect(result.content).not.toContain('manufacturer:');
      expect(result.content).not.toContain('primaryfactory:');
    });

    it('should handle empty fluff object', () => {
      const fluff: ISerializedFluff = {};
      const unit = createMinimalUnit({ fluff });
      const result = service.export(unit);

      expect(result.success).toBe(true);
    });

    it('should handle fluff with special characters', () => {
      const fluff: ISerializedFluff = {
        overview: "The Atlas is the Inner Sphere's most iconic assault 'Mech.",
        manufacturer: 'Defiance Industries (A Division of GM)',
      };
      const unit = createMinimalUnit({ fluff });
      const result = service.export(unit);

      expect(result.content).toContain(
        "overview:The Atlas is the Inner Sphere's most iconic assault 'Mech.",
      );
      expect(result.content).toContain(
        'manufacturer:Defiance Industries (A Division of GM)',
      );
    });
  });
});
