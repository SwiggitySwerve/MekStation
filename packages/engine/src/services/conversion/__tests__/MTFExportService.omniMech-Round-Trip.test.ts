import {
  type MTFExportService,
  getMTFExportService,
} from '@/services/conversion/MTFExportService';
import { MTFParserService } from '@/services/conversion/MTFParserService';

import { createMinimalUnit } from './MTFExportService.test-helpers';

describe('MTFExportService', () => {
  let service: MTFExportService;

  beforeEach(() => {
    service = getMTFExportService();
  });

  describe('OmniMech Round-Trip', () => {
    const parser = new MTFParserService();

    it('should preserve isOmniPodMounted through export and re-parse', () => {
      const unit = createMinimalUnit({
        chassis: 'Test OmniMech',
        model: 'A',
        techBase: 'CLAN',
        era: 'Clan Invasion',
        year: 3050,
        isOmni: true,
        baseChassisHeatSinks: 10,
        engine: { type: 'XL', rating: 250 },
        heatSinks: { type: 'DOUBLE', count: 10 },
        movement: { walk: 5, jump: 0 },
        equipment: [
          {
            id: 'ER Large Laser',
            location: 'Left Arm',
            isOmniPodMounted: true,
          },
          {
            id: 'Medium Pulse Laser',
            location: 'Center Torso',
            isOmniPodMounted: false,
          },
        ],
      });

      const exportResult = service.export(unit);
      expect(exportResult.success).toBe(true);

      const parseResult = parser.parse(exportResult.content!);
      expect(parseResult.success).toBe(true);
      expect(parseResult.unit).toBeDefined();
      const parsedUnit = parseResult.unit!;

      const equipment = parsedUnit.equipment ?? [];

      // Note: Parser normalizes equipment IDs to lowercase-with-dashes
      const podMountedLaser = equipment.find((e) =>
        e.id.includes('er-large-laser'),
      );
      const fixedLaser = equipment.find((e) =>
        e.id.includes('medium-pulse-laser'),
      );

      expect(podMountedLaser?.isOmniPodMounted).toBe(true);
      // Fixed equipment should not have isOmniPodMounted or it should be false/undefined
      expect(fixedLaser?.isOmniPodMounted).toBeFalsy();
    });
  });
});
