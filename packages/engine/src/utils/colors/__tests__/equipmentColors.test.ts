import { EquipmentCategory } from '@/types/equipment';
import {
  EQUIPMENT_CATEGORY_COLORS,
  HEATSINK_COLORS,
  MISSILE_AMMO_COLORS,
  BALLISTIC_AMMO_COLORS,
  detectAmmoSubType,
  getAmmoColors,
  getCategoryColors,
  getCategoryBadgeVariant,
  getCategoryLabel,
  getCategorySlotClasses,
  getCategoryIndicatorClass,
  getCategoryAccentClass,
  getEquipmentAccentClasses,
  classifyEquipmentByName,
  getEquipmentSlotClassesByName,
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

  describe('getCategoryColors', () => {
    it('should return colors for a category', () => {
      const colors = getCategoryColors(EquipmentCategory.ENERGY_WEAPON);
      expect(colors.label).toBe('Energy');
      expect(colors.slotBg).toContain('yellow');
    });
  });

  describe('getCategoryBadgeVariant', () => {
    it('should return correct badge variant', () => {
      expect(getCategoryBadgeVariant(EquipmentCategory.ENERGY_WEAPON)).toBe(
        'yellow',
      );
      expect(getCategoryBadgeVariant(EquipmentCategory.BALLISTIC_WEAPON)).toBe(
        'red',
      );
    });
  });

  describe('getCategoryLabel', () => {
    it('should return correct label', () => {
      expect(getCategoryLabel(EquipmentCategory.ENERGY_WEAPON)).toBe('Energy');
      expect(getCategoryLabel(EquipmentCategory.AMMUNITION)).toBe('Ammo');
    });
  });

  describe('getCategorySlotClasses', () => {
    it('should return slot classes', () => {
      const classes = getCategorySlotClasses(EquipmentCategory.ENERGY_WEAPON);
      expect(classes).toContain('bg-yellow-600');
      expect(classes).toContain('text-black');
    });
  });

  describe('getCategoryIndicatorClass', () => {
    it('should return indicator class', () => {
      expect(getCategoryIndicatorClass(EquipmentCategory.ENERGY_WEAPON)).toBe(
        'bg-yellow-300',
      );
    });
  });

  describe('classifyEquipmentByName', () => {
    it.each([
      ['Medium Laser', EquipmentCategory.ENERGY_WEAPON],
      ['ER Large Laser', EquipmentCategory.ENERGY_WEAPON],
      ['Small Pulse Laser', EquipmentCategory.ENERGY_WEAPON],
      ['PPC', EquipmentCategory.ENERGY_WEAPON],
      ['ER PPC', EquipmentCategory.ENERGY_WEAPON],
      ['Heavy PPC', EquipmentCategory.ENERGY_WEAPON],
      ['AC/10', EquipmentCategory.BALLISTIC_WEAPON],
      ['Ultra AC/5', EquipmentCategory.BALLISTIC_WEAPON],
      ['LB 10-X Autocannon', EquipmentCategory.BALLISTIC_WEAPON],
      ['LRM 10', EquipmentCategory.MISSILE_WEAPON],
      ['SRM 6', EquipmentCategory.MISSILE_WEAPON],
      ['MRM 20', EquipmentCategory.MISSILE_WEAPON],
      ['Gauss Rifle', EquipmentCategory.BALLISTIC_WEAPON],
      ['Light Gauss Rifle', EquipmentCategory.BALLISTIC_WEAPON],
      ['Machine Gun', EquipmentCategory.BALLISTIC_WEAPON],
      ['Heavy Machine Gun', EquipmentCategory.BALLISTIC_WEAPON],
      ['Flamer', EquipmentCategory.ENERGY_WEAPON],
      ['Heavy Flamer', EquipmentCategory.ENERGY_WEAPON],
      ['AC/10 Ammo', EquipmentCategory.AMMUNITION],
      ['LRM Ammo', EquipmentCategory.AMMUNITION],
      ['Machine Gun Ammunition', EquipmentCategory.AMMUNITION],
      ['Tracer rounds', EquipmentCategory.AMMUNITION],
      ['Laser Ammo', EquipmentCategory.AMMUNITION],
      ['Heat Sink', 'heatsink'],
      ['Double Heat Sink', 'heatsink'],
      ['Clan Double Heatsink', 'heatsink'],
      ['Targeting Computer', EquipmentCategory.ELECTRONICS],
      ['C3 Computer', EquipmentCategory.ELECTRONICS],
      ['Guardian ECM Suite', EquipmentCategory.ELECTRONICS],
      ['Angel ECM', EquipmentCategory.ELECTRONICS],
      ['Beagle Active Probe', EquipmentCategory.ELECTRONICS],
      ['BAP', EquipmentCategory.ELECTRONICS],
      ['C3 Master', EquipmentCategory.ELECTRONICS],
      ['C3 Slave', EquipmentCategory.ELECTRONICS],
      ['Hatchet', EquipmentCategory.PHYSICAL_WEAPON],
      ['Sword', EquipmentCategory.PHYSICAL_WEAPON],
      ['Claws', EquipmentCategory.PHYSICAL_WEAPON],
      ['Jump Jet', EquipmentCategory.MOVEMENT],
      ['Improved Jump Jets', EquipmentCategory.MOVEMENT],
      ['MASC', EquipmentCategory.MOVEMENT],
      ['Clan MASC', EquipmentCategory.MOVEMENT],
      ['Supercharger', EquipmentCategory.MOVEMENT],
      ['Endo Steel', EquipmentCategory.STRUCTURAL],
      ['Endo-Steel', EquipmentCategory.STRUCTURAL],
      ['Ferro-Fibrous Armor', EquipmentCategory.STRUCTURAL],
      ['Light Ferro-Fibrous', EquipmentCategory.STRUCTURAL],
      ['Unknown Widget', EquipmentCategory.MISC_EQUIPMENT],
      ['Custom Equipment', EquipmentCategory.MISC_EQUIPMENT],
    ])('classifies %s', (name, category) => {
      expect(classifyEquipmentByName(name)).toBe(category);
    });

    it('should classify equipment correctly', () => {
      expect(classifyEquipmentByName('Medium Laser')).toBe(
        EquipmentCategory.ENERGY_WEAPON,
      );
      expect(classifyEquipmentByName('AC/20')).toBe(
        EquipmentCategory.BALLISTIC_WEAPON,
      );
      expect(classifyEquipmentByName('LRM 20')).toBe(
        EquipmentCategory.MISSILE_WEAPON,
      );
      expect(classifyEquipmentByName('Heat Sink')).toBe('heatsink');
      expect(classifyEquipmentByName('ECM Suite')).toBe(
        EquipmentCategory.ELECTRONICS,
      );
      expect(classifyEquipmentByName('Jump Jet')).toBe(
        EquipmentCategory.MOVEMENT,
      );
      expect(classifyEquipmentByName('Endo Steel')).toBe(
        EquipmentCategory.STRUCTURAL,
      );
    });

    it('should return MISC for unknown equipment', () => {
      expect(classifyEquipmentByName('Random Widget')).toBe(
        EquipmentCategory.MISC_EQUIPMENT,
      );
    });
  });

  describe('getEquipmentSlotClassesByName', () => {
    it('should return correct classes for heat sinks', () => {
      const classes = getEquipmentSlotClassesByName('Heat Sink');
      expect(classes).toContain(HEATSINK_COLORS.slotBg);
    });

    it('should return correct classes for weapons', () => {
      const classes = getEquipmentSlotClassesByName('Medium Laser');
      expect(classes).toContain('bg-yellow-600');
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
