/**
 * Weapon Utilities Tests
 *
 * Tests for the weapon catalog lookup.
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
];

// Mock the EquipmentLoaderService
jest.mock('@/services/equipment/EquipmentLoaderService', () => ({
  getEquipmentLoader: jest.fn(() => ({
    getIsLoaded: jest.fn(() => true),
    getWeaponById: jest.fn(
      (id: string) => mockWeapons.find((w) => w.id === id) ?? null,
    ),
  })),
}));

// Import after mock is set up
import { getWeaponById } from '@/utils/equipment/weapons/utilities';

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
  });
});
