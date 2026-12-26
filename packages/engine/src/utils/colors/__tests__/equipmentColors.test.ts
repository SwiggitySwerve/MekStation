import { EquipmentCategory } from '@/types/equipment';
import {
  EQUIPMENT_CATEGORY_COLORS,
  HEATSINK_COLORS,
  MISSILE_AMMO_COLORS,
  BALLISTIC_AMMO_COLORS,
  detectAmmoSubType,
  getAmmoColors,
  getCategoryIndicatorClass,
  getCategoryAccentClass,
  getEquipmentAccentClasses,
} from '@/utils/colors/equipmentColors';

describe('EquipmentColors Utility', () => {
  describe('detectAmmoSubType', () => {
    it('should detect missile ammo', () => {
      expect(detectAmmoSubType('LRM 20 Ammo')).toBe('missile');
      expect(detectAmmoSubType('SRM 6 Ammo')).toBe('missile');
      expect(detectAmmoSubType('Streak SRM Ammo')).toBe('missile');
      expect(detectAmmoSubType('MML Ammo')).toBe('missile');
    });

    it('should detect ballistic ammo', () => {
      expect(detectAmmoSubType('AC/20 Ammo')).toBe('ballistic');
      expect(detectAmmoSubType('Gauss Rifle Ammo')).toBe('ballistic');
      expect(detectAmmoSubType('Machine Gun Ammo')).toBe('ballistic');
      expect(detectAmmoSubType('LB 10-X Ammo')).toBe('ballistic');
    });

    it('should return generic for unknown ammo types', () => {
      expect(detectAmmoSubType('Unknown Ammo')).toBe('generic');
    });
  });

  describe('getAmmoColors', () => {
    it('should return correct colors for ammo types', () => {
      expect(getAmmoColors('LRM 20 Ammo')).toBe(MISSILE_AMMO_COLORS);
      expect(getAmmoColors('AC/20 Ammo')).toBe(BALLISTIC_AMMO_COLORS);
      expect(getAmmoColors('Unknown Ammo')).toBe(
        EQUIPMENT_CATEGORY_COLORS[EquipmentCategory.AMMUNITION],
      );
    });
  });

  describe('getCategoryIndicatorClass', () => {
    it('should return indicator class', () => {
      expect(getCategoryIndicatorClass(EquipmentCategory.ENERGY_WEAPON)).toBe(
        'bg-yellow-300',
      );
    });
  });

  describe('accent classes', () => {
    it('gives every category a literal left-border accent class', () => {
      for (const category of Object.values(EquipmentCategory)) {
        expect(getCategoryAccentClass(category)).toMatch(
          /^border-l-[a-z]+-\d{3}(\/\d{2})?$/,
        );
      }
    });

    it('keeps Energy and Ammo accents off the app selection accent amber/yellow', () => {
      const selectionAccents = ['border-l-amber-400', 'border-l-yellow-400'];
      for (const category of [
        EquipmentCategory.ENERGY_WEAPON,
        EquipmentCategory.AMMUNITION,
      ]) {
        expect(selectionAccents).not.toContain(
          getCategoryAccentClass(category),
        );
      }
      expect(getCategoryAccentClass(EquipmentCategory.ENERGY_WEAPON)).toBe(
        'border-l-yellow-300',
      );
      expect(getCategoryAccentClass(EquipmentCategory.AMMUNITION)).toBe(
        'border-l-slate-300',
      );
    });

    it('keeps Energy, Ammo, Ballistic, Missile and heat sink accents distinct', () => {
      const accents = [
        getCategoryAccentClass(EquipmentCategory.ENERGY_WEAPON),
        getCategoryAccentClass(EquipmentCategory.AMMUNITION),
        getCategoryAccentClass(EquipmentCategory.BALLISTIC_WEAPON),
        getCategoryAccentClass(EquipmentCategory.MISSILE_WEAPON),
        HEATSINK_COLORS.accentBorder,
      ];
      expect(new Set(accents).size).toBe(accents.length);
    });

    it('uses the heat sink accent for heat sinks regardless of category', () => {
      expect(
        getEquipmentAccentClasses(
          EquipmentCategory.MISC_EQUIPMENT,
          'Heat Sink',
        ),
      ).toBe(HEATSINK_COLORS.accentBorder);
    });

    it('uses the category accent for other equipment', () => {
      expect(
        getEquipmentAccentClasses(EquipmentCategory.BALLISTIC_WEAPON, 'AC/20'),
      ).toBe('border-l-red-500');
    });
  });
});
