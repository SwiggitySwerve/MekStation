import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { mapLocation } from '../LocationMappings';

describe('LocationMappings', () => {
  describe('mapLocation', () => {
    it.each([
      [MechLocation.HEAD, ['Head', 'HD', 'H']],
      [MechLocation.CENTER_TORSO, ['Center Torso', 'CT', 'CenterTorso']],
      [MechLocation.LEFT_TORSO, ['Left Torso', 'LT', 'LeftTorso']],
      [MechLocation.RIGHT_TORSO, ['Right Torso', 'RT', 'RightTorso']],
      [MechLocation.LEFT_ARM, ['Left Arm', 'LA']],
      [MechLocation.RIGHT_ARM, ['Right Arm', 'RA']],
      [MechLocation.LEFT_LEG, ['Left Leg', 'LL']],
      [MechLocation.RIGHT_LEG, ['Right Leg', 'RL']],
      [MechLocation.FRONT_LEFT_LEG, ['Front Left Leg', 'FLL', 'FrontLeftLeg']],
      [
        MechLocation.FRONT_RIGHT_LEG,
        ['Front Right Leg', 'FRL', 'FrontRightLeg'],
      ],
      [MechLocation.REAR_LEFT_LEG, ['Rear Left Leg', 'RLL', 'RearLeftLeg']],
      [MechLocation.REAR_RIGHT_LEG, ['Rear Right Leg', 'RRL', 'RearRightLeg']],
    ])('should map every spelling of %s', (location, spellings) => {
      for (const spelling of spellings) {
        expect(mapLocation(spelling)).toBe(location);
      }
    });

    it('should return undefined for unknown locations', () => {
      expect(mapLocation('Unknown')).toBeUndefined();
      expect(mapLocation('')).toBeUndefined();
    });

    it('should handle whitespace', () => {
      expect(mapLocation('  Head  ')).toBe(MechLocation.HEAD);
    });
  });
});
