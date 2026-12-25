/**
 * Tech Base Utility Tests
 */

import { isInnerSphere, isClan, isMixed, getTechBaseLabel } from '../techBase';

describe('techBase utilities', () => {
  describe('isInnerSphere', () => {
    it('should return true for "Inner Sphere"', () => {
      expect(isInnerSphere('Inner Sphere')).toBe(true);
    });

    it('should return true for "inner sphere" (case insensitive)', () => {
      expect(isInnerSphere('inner sphere')).toBe(true);
    });

    it('should return true for "IS"', () => {
      expect(isInnerSphere('IS')).toBe(true);
    });

    it('should return true for "is" (case insensitive)', () => {
      expect(isInnerSphere('is')).toBe(true);
    });

    it('should return false for "Clan"', () => {
      expect(isInnerSphere('Clan')).toBe(false);
    });

    it('should return false for "Mixed"', () => {
      expect(isInnerSphere('Mixed')).toBe(false);
    });
  });

  describe('isClan', () => {
    it('should return true for "Clan"', () => {
      expect(isClan('Clan')).toBe(true);
    });

    it('should return true for "clan" (case insensitive)', () => {
      expect(isClan('clan')).toBe(true);
    });

    it('should return true for "Clan (Mixed)"', () => {
      expect(isClan('Clan (Mixed)')).toBe(true);
    });

    it('should return false for "Inner Sphere"', () => {
      expect(isClan('Inner Sphere')).toBe(false);
    });
  });

  describe('isMixed', () => {
    it('should return true for "Mixed"', () => {
      expect(isMixed('Mixed')).toBe(true);
    });

    it('should return true for "mixed" (case insensitive)', () => {
      expect(isMixed('mixed')).toBe(true);
    });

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

    it('should return original name for unknown tech base', () => {
      expect(getTechBaseLabel('Primitive')).toBe('Primitive');
    });

    it('should be case insensitive', () => {
      expect(getTechBaseLabel('CLAN')).toBe('Clan');
      expect(getTechBaseLabel('inner sphere')).toBe('IS');
    });
  });
});
