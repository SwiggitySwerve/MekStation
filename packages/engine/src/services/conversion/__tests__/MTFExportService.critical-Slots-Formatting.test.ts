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

  describe('Critical Slots Formatting', () => {
    it('should output all locations in correct order', () => {
      const unit = createMinimalUnit();
      const result = service.export(unit);

      const order = [
        'Left Arm:',
        'Right Arm:',
        'Left Torso:',
        'Right Torso:',
        'Center Torso:',
        'Head:',
        'Left Leg:',
        'Right Leg:',
      ];
      const lines = result.content!.split('\n');
      expect(lines.filter((line) => order.includes(line))).toEqual(order);
    });

    it('should pad all locations to 12 slots', () => {
      const unit = createMinimalUnit({
        criticalSlots: {
          HEAD: ['Sensors', 'Cockpit'],
          LEFT_ARM: ['Shoulder', 'Upper Arm Actuator'],
          RIGHT_ARM: [],
          LEFT_TORSO: [],
          RIGHT_TORSO: [],
          CENTER_TORSO: [],
          LEFT_LEG: [],
          RIGHT_LEG: [],
        },
      });
      const result = service.export(unit);

      const lines = result.content!.split('\n');
      const headIndex = lines.indexOf('Head:');
      const headSlots = lines.slice(headIndex + 1, headIndex + 13);

      expect(headSlots).toHaveLength(12);
      expect(headSlots[0]).toBe('Sensors');
      expect(headSlots[1]).toBe('Cockpit');
      for (let i = 2; i < 12; i++) {
        expect(headSlots[i]).toBe('-Empty-');
      }
    });

    it('should output null slots as -Empty-', () => {
      const unit = createMinimalUnit({
        criticalSlots: {
          ...createMinimalUnit().criticalSlots,
          HEAD: ['Sensors', null, 'Cockpit', null, null, null],
        },
      });
      const result = service.export(unit);

      const lines = result.content!.split('\n');
      const headIndex = lines.indexOf('Head:');
      const headSlots = lines.slice(headIndex + 1, headIndex + 13);

      expect(headSlots[0]).toBe('Sensors');
      expect(headSlots[1]).toBe('-Empty-');
      expect(headSlots[2]).toBe('Cockpit');
      expect(headSlots[3]).toBe('-Empty-');
    });

    it('should output equipment slots correctly', () => {
      const unit = createMinimalUnit({
        criticalSlots: {
          HEAD: [],
          LEFT_ARM: [
            'Shoulder',
            'Upper Arm Actuator',
            'Lower Arm Actuator',
            'Hand Actuator',
            'Medium Laser',
          ],
          RIGHT_ARM: [],
          LEFT_TORSO: [],
          RIGHT_TORSO: [],
          CENTER_TORSO: [],
          LEFT_LEG: [],
          RIGHT_LEG: [],
        },
      });
      const result = service.export(unit);

      const lines = result.content!.split('\n');
      const leftArmIndex = lines.indexOf('Left Arm:');
      const leftArmSlots = lines.slice(leftArmIndex + 1, leftArmIndex + 13);

      expect(leftArmSlots[0]).toBe('Shoulder');
      expect(leftArmSlots[1]).toBe('Upper Arm Actuator');
      expect(leftArmSlots[2]).toBe('Lower Arm Actuator');
      expect(leftArmSlots[3]).toBe('Hand Actuator');
      expect(leftArmSlots[4]).toBe('Medium Laser');
      expect(leftArmSlots[5]).toBe('-Empty-');
    });

    it('should handle locations with no slots defined', () => {
      const unit = createMinimalUnit({
        criticalSlots: { ...createMinimalUnit().criticalSlots, HEAD: [] },
      });
      const result = service.export(unit);

      const lines = result.content!.split('\n');
      const leftArmIndex = lines.indexOf('Left Arm:');
      const leftArmSlots = lines.slice(leftArmIndex + 1, leftArmIndex + 13);

      expect(leftArmSlots).toHaveLength(12);
      leftArmSlots.forEach((slot) => {
        expect(slot).toBe('-Empty-');
      });
    });

    it('should handle missing locations in criticalSlots object', () => {
      // Only two locations: the others are missing from the object.
      const unit = createMinimalUnit({
        criticalSlots: { HEAD: ['Sensors'], LEFT_ARM: ['Shoulder'] },
      });
      const result = service.export(unit);

      expect(result.success).toBe(true);
      expect(result.content).toContain('Right Arm:');
      expect(result.content).toContain('Left Torso:');
    });

    it('should handle exactly 12 slots without adding padding', () => {
      const fullSlots: (string | null)[] = Array<string>(12).fill('Equipment');
      const unit = createMinimalUnit({
        criticalSlots: {
          ...createMinimalUnit().criticalSlots,
          HEAD: [],
          LEFT_ARM: fullSlots,
        },
      });
      const result = service.export(unit);

      const lines = result.content!.split('\n');
      const leftArmIndex = lines.indexOf('Left Arm:');
      const leftArmSlots = lines.slice(leftArmIndex + 1, leftArmIndex + 13);

      expect(leftArmSlots).toHaveLength(12);
      leftArmSlots.forEach((slot) => {
        expect(slot).toBe('Equipment');
      });
    });
  });
});
