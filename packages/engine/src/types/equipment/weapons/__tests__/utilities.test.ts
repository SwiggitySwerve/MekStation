/**
 * Weapon Utilities Tests
 *
 * Tests for weapon catalog queries and filters.
 */

import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import {
  WeaponCategory,
  type IWeapon,
} from '@/types/equipment/weapons/interfaces';

// Mock weapon data
const mockWeapons: IWeapon[] = [
  {
    id: 'medium-laser',
    name: 'Medium Laser',
    category: WeaponCategory.ENERGY,
    subType: 'Laser',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 5,
    heat: 3,
    ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
    weight: 1,
    criticalSlots: 1,
    costCBills: 40000,
    battleValue: 46,
    introductionYear: 2300,
  },
  {
    id: 'small-laser',
    name: 'Small Laser',
    category: WeaponCategory.ENERGY,
    subType: 'Laser',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 3,
    heat: 1,
    ranges: { minimum: 0, short: 1, medium: 2, long: 3 },
    weight: 0.5,
    criticalSlots: 1,
    costCBills: 11250,
    battleValue: 9,
    introductionYear: 2300,
  },
  {
    id: 'large-laser',
    name: 'Large Laser',
    category: WeaponCategory.ENERGY,
    subType: 'Laser',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 8,
    heat: 8,
    ranges: { minimum: 0, short: 5, medium: 10, long: 15 },
    weight: 5,
    criticalSlots: 2,
    costCBills: 100000,
    battleValue: 124,
    introductionYear: 2316,
  },
  {
    id: 'ppc',
    name: 'PPC',
    category: WeaponCategory.ENERGY,
    subType: 'PPC',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 10,
    heat: 10,
    ranges: { minimum: 3, short: 6, medium: 12, long: 18 },
    weight: 7,
    criticalSlots: 3,
    costCBills: 200000,
    battleValue: 176,
    introductionYear: 2460,
  },
  {
    id: 'clan-er-large-laser',
    name: 'ER Large Laser (Clan)',
    category: WeaponCategory.ENERGY,
    subType: 'Laser',
    techBase: TechBase.CLAN,
    rulesLevel: RulesLevel.STANDARD,
    damage: 10,
    heat: 12,
    ranges: { minimum: 0, short: 8, medium: 15, long: 25 },
    weight: 4,
    criticalSlots: 1,
    costCBills: 200000,
    battleValue: 248,
    introductionYear: 2820,
  },
  {
    id: 'ac-10',
    name: 'Autocannon/10',
    category: WeaponCategory.BALLISTIC,
    subType: 'Autocannon',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 10,
    heat: 3,
    ranges: { minimum: 0, short: 5, medium: 10, long: 15 },
    weight: 12,
    criticalSlots: 7,
    costCBills: 200000,
    battleValue: 123,
    introductionYear: 2460,
  },
  {
    id: 'gauss-rifle',
    name: 'Gauss Rifle',
    category: WeaponCategory.BALLISTIC,
    subType: 'Gauss',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    damage: 15,
    heat: 1,
    ranges: { minimum: 2, short: 7, medium: 15, long: 22 },
    weight: 15,
    criticalSlots: 7,
    costCBills: 300000,
    battleValue: 320,
    introductionYear: 2590,
  },
  {
    id: 'lrm-10',
    name: 'LRM 10',
    category: WeaponCategory.MISSILE,
    subType: 'LRM',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 1,
    heat: 4,
    ranges: { minimum: 6, short: 7, medium: 14, long: 21 },
    weight: 5,
    criticalSlots: 2,
    costCBills: 100000,
    battleValue: 90,
    introductionYear: 2400,
  },
  {
    id: 'srm-4',
    name: 'SRM 4',
    category: WeaponCategory.MISSILE,
    subType: 'SRM',
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.INTRODUCTORY,
    damage: 2,
    heat: 3,
    ranges: { minimum: 0, short: 3, medium: 6, long: 9 },
    weight: 2,
    criticalSlots: 1,
    costCBills: 60000,
    battleValue: 39,
    introductionYear: 2370,
  },
];

// Mock the EquipmentLoaderService
jest.mock('@/services/equipment/EquipmentLoaderService', () => ({
  getEquipmentLoader: jest.fn(() => ({
    getIsLoaded: jest.fn(() => true),
    getAllWeapons: jest.fn(() => mockWeapons),
    getWeaponById: jest.fn(
      (id: string) => mockWeapons.find((w) => w.id === id) ?? null,
    ),
  })),
}));

// Import after mock is set up
import {
  getWeaponById,
  getWeaponsByCategory,
  getWeaponsByTechBase,
} from '@/utils/equipment/weapons/utilities';

describe('Weapon Utilities', () => {
  describe('Basic Query Functions', () => {
    it('should get weapon by ID', () => {
      const weapon = getWeaponById('medium-laser');
      expect(weapon).toBeDefined();
      expect(weapon?.name).toBe('Medium Laser');
    });

    it('should return undefined for unknown weapon ID', () => {
      const weapon = getWeaponById('unknown-weapon');
      expect(weapon).toBeUndefined();
    });

    it('should get weapons by category', () => {
      const energyWeapons = getWeaponsByCategory(WeaponCategory.ENERGY);
      expect(energyWeapons.length).toBeGreaterThan(0);
      expect(
        energyWeapons.every((w) => w.category === WeaponCategory.ENERGY),
      ).toBe(true);
    });

    it('should get weapons by tech base', () => {
      const clanWeapons = getWeaponsByTechBase(TechBase.CLAN);
      expect(clanWeapons.length).toBeGreaterThan(0);
      expect(clanWeapons.every((w) => w.techBase === TechBase.CLAN)).toBe(true);
    });
  });
});
