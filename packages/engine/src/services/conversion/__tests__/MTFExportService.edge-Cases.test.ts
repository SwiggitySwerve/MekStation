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

  describe('Edge Cases', () => {
    it('should handle unit with no equipment', () => {
      const unit = createMinimalUnit({ equipment: [] });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('Weapons:0');
    });

    it('should handle unit with maximum equipment', () => {
      const maxEquipment = Array(50)
        .fill(null)
        .map(() => ({ id: 'medium-laser', location: 'CENTER_TORSO' }));
      const unit = createMinimalUnit({ equipment: maxEquipment });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('Weapons:50');
    });

    it('should handle very long equipment names', () => {
      const unit = createMinimalUnit({
        equipment: [
          {
            id: 'super-long-experimental-weapon-name-that-goes-on-forever',
            location: 'RIGHT_ARM',
          },
        ],
      });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain(
        'Super Long Experimental Weapon Name That Goes On Forever',
      );
    });

    it.each([
      ['zero', 0, 0, 'walk mp:0', 'jump mp:0'],
      ['high', 10, 8, 'walk mp:10', 'jump mp:8'],
    ])(
      'should handle %s movement values',
      (_case, walk, jump, walkLine, jumpLine) => {
        const unit = createMinimalUnit({ movement: { walk, jump } });
        const result = service.export(unit);

        expect(result.success).toBe(true);
        expect(result.content).toContain(walkLine);
        expect(result.content).toContain(jumpLine);
      },
    );

    it('should handle minimum tonnage', () => {
      const unit = createMinimalUnit({ tonnage: 10 });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('mass:10');
    });

    it('should handle maximum tonnage', () => {
      const unit = createMinimalUnit({ tonnage: 100 });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('mass:100');
    });

    it('should handle assault mech tonnage (200 for superheavy)', () => {
      const unit = createMinimalUnit({ tonnage: 200 });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('mass:200');
    });

    it('should handle empty armor allocation', () => {
      const unit = createMinimalUnit({
        armor: {
          type: 'STANDARD',
          allocation: {},
        },
      });
      const result = service.export(unit);

      expect(result.success).toBe(true);
    });

    it('should handle zero heat sinks', () => {
      const unit = createMinimalUnit({
        heatSinks: { type: 'SINGLE', count: 0 },
      });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('heat sinks:0 Single');
    });

    it('should handle very high heat sink count', () => {
      const unit = createMinimalUnit({
        heatSinks: { type: 'DOUBLE', count: 50 },
      });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('heat sinks:50 IS Double');
    });

    it('should handle special characters in chassis name', () => {
      const unit = createMinimalUnit({ chassis: "Mech's-Name (Test)" });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain("chassis:Mech's-Name (Test)");
    });

    it('should handle special characters in model name', () => {
      const unit = createMinimalUnit({ model: 'TST-1A/B' });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('model:TST-1A/B');
    });
  });
});
