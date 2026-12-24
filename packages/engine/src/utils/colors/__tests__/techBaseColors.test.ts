/**
 * Tests for Tech Base Color System
 */

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import {
  TECH_BASE_COLORS,
  getTechBaseColors,
  getTechBaseBadgeClass,
  getTechBaseShortName,
  getTechBaseModeBadge,
} from '@/utils/colors/techBaseColors';

describe('Tech Base Colors', () => {
  describe('TECH_BASE_COLORS constant', () => {
    it('should have Inner Sphere colors', () => {
      expect(TECH_BASE_COLORS[TechBase.INNER_SPHERE]).toBeDefined();
      expect(TECH_BASE_COLORS[TechBase.INNER_SPHERE].text).toBe(
        'text-blue-400',
      );
      expect(TECH_BASE_COLORS[TechBase.INNER_SPHERE].bg).toBe('bg-blue-900/50');
    });

    it('should have Clan colors', () => {
      expect(TECH_BASE_COLORS[TechBase.CLAN]).toBeDefined();
      expect(TECH_BASE_COLORS[TechBase.CLAN].text).toBe('text-green-400');
      expect(TECH_BASE_COLORS[TechBase.CLAN].bg).toBe('bg-green-900/50');
    });
  });

  describe('getTechBaseColors', () => {
    it('should return Inner Sphere colors', () => {
      const colors = getTechBaseColors(TechBase.INNER_SPHERE);

      expect(colors.text).toBe('text-blue-400');
      expect(colors.bg).toBe('bg-blue-900/50');
    });

    it('should return Clan colors', () => {
      const colors = getTechBaseColors(TechBase.CLAN);

      expect(colors.text).toBe('text-green-400');
      expect(colors.bg).toBe('bg-green-900/50');
    });

    it('should return default colors for unknown tech base', () => {
      const colors = getTechBaseColors('UNKNOWN' as TechBase);

      expect(colors).toBeDefined();
      expect(colors.text).toBe('text-slate-400');
    });
  });

  describe('getTechBaseBadgeClass', () => {
    it('should return badge class for Inner Sphere', () => {
      const badgeClass = getTechBaseBadgeClass(TechBase.INNER_SPHERE);

      expect(badgeClass).toContain('bg-blue-700');
      expect(badgeClass).toContain('text-blue-100');
      expect(badgeClass).toContain('rounded');
      expect(badgeClass).toContain('text-xs');
    });

    it('should return badge class for Clan', () => {
      const badgeClass = getTechBaseBadgeClass(TechBase.CLAN);

      expect(badgeClass).toContain('bg-green-700');
      expect(badgeClass).toContain('text-green-100');
    });
  });

  describe('getTechBaseShortName', () => {
    it('should return "IS" for Inner Sphere', () => {
      expect(getTechBaseShortName(TechBase.INNER_SPHERE)).toBe('IS');
    });

    it('should return "Clan" for Clan', () => {
      expect(getTechBaseShortName(TechBase.CLAN)).toBe('Clan');
    });

    it('should return string representation for unknown', () => {
      const result = getTechBaseShortName('UNKNOWN' as TechBase);
      expect(typeof result).toBe('string');
    });
  });

  describe('getTechBaseModeBadge', () => {
    it.each([
      [TechBaseMode.INNER_SPHERE, TechBase.INNER_SPHERE, undefined],
      [TechBaseMode.CLAN, TechBase.CLAN, undefined],
      [TechBaseMode.MIXED, TechBase.INNER_SPHERE, true],
    ])('shows %s mode', (mode, techBase, isMixedTech) => {
      expect(getTechBaseModeBadge(mode)).toStrictEqual({
        techBase,
        isMixedTech,
      });
    });
  });
});
