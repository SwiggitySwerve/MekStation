/**
 * MechConfigurationSystem Unit Tests
 *
 * Tests for the mech configuration system including:
 * - Location validation and mapping
 */

import {
  MechLocation,
  MechConfiguration,
  BIPED_LOCATIONS,
  QUAD_LOCATIONS,
  TRIPOD_LOCATIONS,
  getLocationsForConfig,
  isValidLocationForConfig,
  getLocationAbbreviation,
  isLegLocation,
  isArmLocation,
  hasRearArmor,
  isBipedLocation,
} from '@/types/construction/MechConfigurationSystem';

describe('MechConfigurationSystem', () => {
  describe('Location Arrays', () => {
    it('should define all 8 biped locations', () => {
      expect(BIPED_LOCATIONS).toHaveLength(8);
      expect(BIPED_LOCATIONS).toContain(MechLocation.HEAD);
      expect(BIPED_LOCATIONS).toContain(MechLocation.CENTER_TORSO);
      expect(BIPED_LOCATIONS).toContain(MechLocation.LEFT_TORSO);
      expect(BIPED_LOCATIONS).toContain(MechLocation.RIGHT_TORSO);
      expect(BIPED_LOCATIONS).toContain(MechLocation.LEFT_ARM);
      expect(BIPED_LOCATIONS).toContain(MechLocation.RIGHT_ARM);
      expect(BIPED_LOCATIONS).toContain(MechLocation.LEFT_LEG);
      expect(BIPED_LOCATIONS).toContain(MechLocation.RIGHT_LEG);
    });

    it('should define all 8 quad locations', () => {
      expect(QUAD_LOCATIONS).toHaveLength(8);
      expect(QUAD_LOCATIONS).toContain(MechLocation.HEAD);
      expect(QUAD_LOCATIONS).toContain(MechLocation.CENTER_TORSO);
      expect(QUAD_LOCATIONS).toContain(MechLocation.LEFT_TORSO);
      expect(QUAD_LOCATIONS).toContain(MechLocation.RIGHT_TORSO);
      expect(QUAD_LOCATIONS).toContain(MechLocation.FRONT_LEFT_LEG);
      expect(QUAD_LOCATIONS).toContain(MechLocation.FRONT_RIGHT_LEG);
      expect(QUAD_LOCATIONS).toContain(MechLocation.REAR_LEFT_LEG);
      expect(QUAD_LOCATIONS).toContain(MechLocation.REAR_RIGHT_LEG);
    });

    it('should define all 9 tripod locations including center leg', () => {
      expect(TRIPOD_LOCATIONS).toHaveLength(9);
      expect(TRIPOD_LOCATIONS).toContain(MechLocation.CENTER_LEG);
    });
  });

  describe('Helper Functions', () => {
    describe('getLocationsForConfig', () => {
      it('should return 9 locations for tripod', () => {
        const locs = getLocationsForConfig(MechConfiguration.TRIPOD);
        expect(locs).toHaveLength(9);
        expect(locs).toContain(MechLocation.CENTER_LEG);
        expect(locs).toContain(MechLocation.LEFT_ARM);
      });

      it('should return biped locations for LAM', () => {
        const locs = getLocationsForConfig(MechConfiguration.LAM);
        expect(locs).toEqual(BIPED_LOCATIONS);
      });

      it('should return biped locations for biped config', () => {
        const locs = getLocationsForConfig(MechConfiguration.BIPED);
        expect(locs).toEqual(BIPED_LOCATIONS);
      });

      it('should return quad locations for quad config', () => {
        const locs = getLocationsForConfig(MechConfiguration.QUAD);
        expect(locs).toEqual(QUAD_LOCATIONS);
      });

      it('should return quad locations for quadvee config', () => {
        const locs = getLocationsForConfig(MechConfiguration.QUADVEE);
        expect(locs).toEqual(QUAD_LOCATIONS);
      });
    });

    describe('isValidLocationForConfig', () => {
      it('should validate biped locations correctly', () => {
        expect(
          isValidLocationForConfig(
            MechLocation.LEFT_ARM,
            MechConfiguration.BIPED,
          ),
        ).toBe(true);
        expect(
          isValidLocationForConfig(
            MechLocation.FRONT_LEFT_LEG,
            MechConfiguration.BIPED,
          ),
        ).toBe(false);
      });

      it('should validate quad locations correctly', () => {
        expect(
          isValidLocationForConfig(
            MechLocation.FRONT_LEFT_LEG,
            MechConfiguration.QUAD,
          ),
        ).toBe(true);
        expect(
          isValidLocationForConfig(
            MechLocation.LEFT_ARM,
            MechConfiguration.QUAD,
          ),
        ).toBe(false);
      });
    });

    describe('getLocationAbbreviation', () => {
      it('should return correct abbreviations', () => {
        expect(getLocationAbbreviation(MechLocation.HEAD)).toBe('HD');
        expect(getLocationAbbreviation(MechLocation.CENTER_TORSO)).toBe('CT');
        expect(getLocationAbbreviation(MechLocation.FRONT_LEFT_LEG)).toBe(
          'FLL',
        );
        expect(getLocationAbbreviation(MechLocation.REAR_RIGHT_LEG)).toBe(
          'RRL',
        );
      });
    });

    describe('isLegLocation', () => {
      it('should identify biped legs', () => {
        expect(isLegLocation(MechLocation.LEFT_LEG)).toBe(true);
        expect(isLegLocation(MechLocation.RIGHT_LEG)).toBe(true);
      });

      it('should identify quad legs', () => {
        expect(isLegLocation(MechLocation.FRONT_LEFT_LEG)).toBe(true);
        expect(isLegLocation(MechLocation.FRONT_RIGHT_LEG)).toBe(true);
        expect(isLegLocation(MechLocation.REAR_LEFT_LEG)).toBe(true);
        expect(isLegLocation(MechLocation.REAR_RIGHT_LEG)).toBe(true);
      });

      it('should not identify arms as legs', () => {
        expect(isLegLocation(MechLocation.LEFT_ARM)).toBe(false);
      });
    });

    describe('isArmLocation', () => {
      it('should identify arm locations', () => {
        expect(isArmLocation(MechLocation.LEFT_ARM)).toBe(true);
        expect(isArmLocation(MechLocation.RIGHT_ARM)).toBe(true);
      });

      it('should not identify legs as arms', () => {
        expect(isArmLocation(MechLocation.LEFT_LEG)).toBe(false);
        expect(isArmLocation(MechLocation.FRONT_LEFT_LEG)).toBe(false);
      });
    });

    describe('hasRearArmor', () => {
      it('should return true for torso locations', () => {
        expect(hasRearArmor(MechLocation.CENTER_TORSO)).toBe(true);
        expect(hasRearArmor(MechLocation.LEFT_TORSO)).toBe(true);
        expect(hasRearArmor(MechLocation.RIGHT_TORSO)).toBe(true);
      });

      it('should return false for limbs', () => {
        expect(hasRearArmor(MechLocation.LEFT_ARM)).toBe(false);
        expect(hasRearArmor(MechLocation.LEFT_LEG)).toBe(false);
        expect(hasRearArmor(MechLocation.FRONT_LEFT_LEG)).toBe(false);
      });
    });

    describe('isBipedLocation', () => {
      it('should return true for biped locations', () => {
        expect(isBipedLocation(MechLocation.LEFT_ARM)).toBe(true);
        expect(isBipedLocation(MechLocation.LEFT_LEG)).toBe(true);
        expect(isBipedLocation(MechLocation.HEAD)).toBe(true);
      });

      it('should return false for quad-only locations', () => {
        expect(isBipedLocation(MechLocation.FRONT_LEFT_LEG)).toBe(false);
        expect(isBipedLocation(MechLocation.CENTER_LEG)).toBe(false);
      });
    });
  });
});
