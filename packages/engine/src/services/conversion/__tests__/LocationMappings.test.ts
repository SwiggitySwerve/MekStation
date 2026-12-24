/**
 * LocationMappings Tests
 *
 * Tests for location mapping and parsing functions.
 */

import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import { mapLocation } from '../LocationMappings';

describe('LocationMappings', () => {
  describe('mapLocation', () => {
    it('should map head locations', () => {
      expect(mapLocation('Head')).toBe(MechLocation.HEAD);
      expect(mapLocation('HD')).toBe(MechLocation.HEAD);
      expect(mapLocation('H')).toBe(MechLocation.HEAD);
    });

    it('should map center torso locations', () => {
      expect(mapLocation('Center Torso')).toBe(MechLocation.CENTER_TORSO);
      expect(mapLocation('CT')).toBe(MechLocation.CENTER_TORSO);
      expect(mapLocation('CenterTorso')).toBe(MechLocation.CENTER_TORSO);
    });

    it('should map left torso locations', () => {
      expect(mapLocation('Left Torso')).toBe(MechLocation.LEFT_TORSO);
      expect(mapLocation('LT')).toBe(MechLocation.LEFT_TORSO);
      expect(mapLocation('LeftTorso')).toBe(MechLocation.LEFT_TORSO);
    });

    it('should map right torso locations', () => {
      expect(mapLocation('Right Torso')).toBe(MechLocation.RIGHT_TORSO);
      expect(mapLocation('RT')).toBe(MechLocation.RIGHT_TORSO);
      expect(mapLocation('RightTorso')).toBe(MechLocation.RIGHT_TORSO);
    });

    it('should map arm locations', () => {
      expect(mapLocation('Left Arm')).toBe(MechLocation.LEFT_ARM);
      expect(mapLocation('LA')).toBe(MechLocation.LEFT_ARM);
      expect(mapLocation('Right Arm')).toBe(MechLocation.RIGHT_ARM);
      expect(mapLocation('RA')).toBe(MechLocation.RIGHT_ARM);
    });

    it('should map leg locations', () => {
      expect(mapLocation('Left Leg')).toBe(MechLocation.LEFT_LEG);
      expect(mapLocation('LL')).toBe(MechLocation.LEFT_LEG);
      expect(mapLocation('Right Leg')).toBe(MechLocation.RIGHT_LEG);
      expect(mapLocation('RL')).toBe(MechLocation.RIGHT_LEG);
    });

    it('should map quad mech leg locations', () => {
      expect(mapLocation('Front Left Leg')).toBe(MechLocation.FRONT_LEFT_LEG);
      expect(mapLocation('FLL')).toBe(MechLocation.FRONT_LEFT_LEG);
      expect(mapLocation('FrontLeftLeg')).toBe(MechLocation.FRONT_LEFT_LEG);

      expect(mapLocation('Front Right Leg')).toBe(MechLocation.FRONT_RIGHT_LEG);
      expect(mapLocation('FRL')).toBe(MechLocation.FRONT_RIGHT_LEG);
      expect(mapLocation('FrontRightLeg')).toBe(MechLocation.FRONT_RIGHT_LEG);

      expect(mapLocation('Rear Left Leg')).toBe(MechLocation.REAR_LEFT_LEG);
      expect(mapLocation('RLL')).toBe(MechLocation.REAR_LEFT_LEG);
      expect(mapLocation('RearLeftLeg')).toBe(MechLocation.REAR_LEFT_LEG);

      expect(mapLocation('Rear Right Leg')).toBe(MechLocation.REAR_RIGHT_LEG);
      expect(mapLocation('RRL')).toBe(MechLocation.REAR_RIGHT_LEG);
      expect(mapLocation('RearRightLeg')).toBe(MechLocation.REAR_RIGHT_LEG);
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
