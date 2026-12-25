/**
 * Tech Base Utility Tests
 */

import { isInnerSphere, isClan, isMixed, getTechBaseLabel } from '../techBase';

describe('techBase utilities', () => {
  describe('isInnerSphere', () => {
    it('should return false for "Clan"', () => {
      expect(isInnerSphere('Clan')).toBe(false);
    });
  });

  describe('isClan', () => {
    it('should return true for "Clan (Mixed)"', () => {
      expect(isClan('Clan (Mixed)')).toBe(true);
    });

    it('should return false for "Inner Sphere"', () => {
      expect(isClan('Inner Sphere')).toBe(false);
    });
  });

  describe('isMixed', () => {
    it('should return true for "Mixed (IS Chassis)"', () => {
      expect(isMixed('Mixed (IS Chassis)')).toBe(true);
    });

    it('should return false for "Clan"', () => {
      expect(isMixed('Clan')).toBe(false);
    });

    it('should return false for "Inner Sphere"', () => {
      expect(isMixed('Inner Sphere')).toBe(false);
    });
  });

  describe('getTechBaseLabel', () => {
    it('should return "Clan" for Clan tech base', () => {
      expect(getTechBaseLabel('Clan')).toBe('Clan');
    });

    it('should return "IS" for Inner Sphere', () => {
      expect(getTechBaseLabel('Inner Sphere')).toBe('IS');
    });

    it('should return "IS" for IS', () => {
      expect(getTechBaseLabel('IS')).toBe('IS');
    });

    it('should return original name for Mixed', () => {
      expect(getTechBaseLabel('Mixed')).toBe('Mixed');
    });

    it('should be case insensitive', () => {
      expect(getTechBaseLabel('CLAN')).toBe('Clan');
      expect(getTechBaseLabel('inner sphere')).toBe('IS');
    });
  });
});
