/**
 * Fixtures shared by the BV adapter and record sheet weapon resolution tests.
 */

import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';

import { type InfantryStateLike } from '../infantryBVAdapter';

export function state(
  overrides: Partial<InfantryStateLike>,
): InfantryStateLike {
  return {
    infantryMotive: InfantryMotive.FOOT,
    platoonComposition: { squads: 4, troopersPerSquad: 7 },
    armorKit: InfantryArmorKit.NONE,
    hasAntiMechTraining: false,
    primaryWeapon: 'Rifle',
    primaryWeaponId: 'inf-rifle',
    secondaryWeaponCount: 0,
    fieldGuns: [],
    ...overrides,
  };
}

export function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}
