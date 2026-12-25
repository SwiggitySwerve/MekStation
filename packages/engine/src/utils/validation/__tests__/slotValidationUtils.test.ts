/**
 * Tests for Slot Validation Utilities
 */

import type { IEquipmentSlotAllocation } from '@/types/equipment/MountedEquipment';

import {
  MechLocation,
  LOCATION_SLOT_COUNTS,
} from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { buildSlotsByLocation } from '@/utils/validation/slotValidationUtils';

// Helper to create mock equipment (minimal interface for slot calculation)
function createMockEquipment(
  location: MechLocation | undefined,
  slots: number[] | undefined,
): IEquipmentSlotAllocation {
  return {
    location,
    slots,
  };
}

describe('Slot Validation Utilities', () => {
  describe('buildSlotsByLocation', () => {
    it('should initialize all locations with 0 used slots', () => {
      const result = buildSlotsByLocation([], MechConfiguration.BIPED);

      Object.values(result).forEach((entry) => {
        expect(entry.used).toBe(0);
        expect(entry.max).toBeGreaterThan(0);
      });
    });

    it('should use the biped locations when undefined', () => {
      expect(buildSlotsByLocation([])).toEqual(
        buildSlotsByLocation([], MechConfiguration.BIPED),
      );
    });

    it('should use correct max slots from LOCATION_SLOT_COUNTS', () => {
      const result = buildSlotsByLocation([], MechConfiguration.BIPED);

      expect(result[MechLocation.HEAD]?.max).toBe(
        LOCATION_SLOT_COUNTS[MechLocation.HEAD],
      );
      expect(result[MechLocation.CENTER_TORSO]?.max).toBe(
        LOCATION_SLOT_COUNTS[MechLocation.CENTER_TORSO],
      );
      expect(result[MechLocation.LEFT_ARM]?.max).toBe(
        LOCATION_SLOT_COUNTS[MechLocation.LEFT_ARM],
      );
      expect(result[MechLocation.LEFT_LEG]?.max).toBe(
        LOCATION_SLOT_COUNTS[MechLocation.LEFT_LEG],
      );
    });

    it('should count equipment slots correctly', () => {
      const equipment: IEquipmentSlotAllocation[] = [
        createMockEquipment(MechLocation.LEFT_ARM, [0, 1, 2]),
        createMockEquipment(MechLocation.LEFT_ARM, [3, 4]),
        createMockEquipment(MechLocation.RIGHT_ARM, [0]),
      ];

      const result = buildSlotsByLocation(equipment, MechConfiguration.BIPED);

      expect(result[MechLocation.LEFT_ARM]?.used).toBe(5);
      expect(result[MechLocation.RIGHT_ARM]?.used).toBe(1);
      expect(result[MechLocation.CENTER_TORSO]?.used).toBe(0);
    });

    it('should ignore equipment with undefined location', () => {
      const equipment: IEquipmentSlotAllocation[] = [
        createMockEquipment(undefined, [0, 1, 2]),
        createMockEquipment(MechLocation.LEFT_ARM, [0]),
      ];

      const result = buildSlotsByLocation(equipment, MechConfiguration.BIPED);

      expect(result[MechLocation.LEFT_ARM]?.used).toBe(1);
    });

    it('should ignore equipment with undefined slots', () => {
      const equipment: IEquipmentSlotAllocation[] = [
        createMockEquipment(MechLocation.LEFT_ARM, undefined),
        createMockEquipment(MechLocation.LEFT_ARM, [0]),
      ];

      const result = buildSlotsByLocation(equipment, MechConfiguration.BIPED);

      expect(result[MechLocation.LEFT_ARM]?.used).toBe(1);
    });

    it('should ignore equipment with empty slots array', () => {
      const equipment: IEquipmentSlotAllocation[] = [
        createMockEquipment(MechLocation.LEFT_ARM, []),
        createMockEquipment(MechLocation.LEFT_ARM, [0, 1]),
      ];

      const result = buildSlotsByLocation(equipment, MechConfiguration.BIPED);

      expect(result[MechLocation.LEFT_ARM]?.used).toBe(2);
    });

    it('should include display names', () => {
      const result = buildSlotsByLocation([], MechConfiguration.BIPED);

      expect(result[MechLocation.HEAD]?.displayName).toBe('Head');
      expect(result[MechLocation.LEFT_ARM]?.displayName).toBe('Left Arm');
    });

    it('should only include locations valid for configuration', () => {
      const bipedResult = buildSlotsByLocation([], MechConfiguration.BIPED);
      const quadResult = buildSlotsByLocation([], MechConfiguration.QUAD);

      expect(bipedResult[MechLocation.LEFT_ARM]).toBeDefined();
      expect(bipedResult[MechLocation.FRONT_LEFT_LEG]).toBeUndefined();

      expect(quadResult[MechLocation.LEFT_ARM]).toBeUndefined();
      expect(quadResult[MechLocation.FRONT_LEFT_LEG]).toBeDefined();
    });
  });
});
