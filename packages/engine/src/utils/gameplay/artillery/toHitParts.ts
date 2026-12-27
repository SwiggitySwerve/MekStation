/** The parts that the to-hit numbers of artillery and bombs have in common. */
import type {
  IAttackerState,
  ITargetState,
  IToHitModifier,
} from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

/** A hex that cannot move gives neither a bonus nor a penalty. */
export const STILL_TARGET: ITargetState = {
  movementType: MovementType.Stationary,
  hexesMoved: 0,
  prone: false,
  immobile: false,
  partialCover: false,
};

/** The fields of each modifier that an attack records. */
export function recordedModifiers(
  modifiers: readonly IToHitModifier[],
): IToHitModifier[] {
  return modifiers.map(({ name, value, source, description }) => ({
    name,
    value,
    source,
    description,
  }));
}

/**
 * The shooter's gunnery, abilities, quirks and weapon facts, without heat or
 * damage, moving as given.
 */
export function shooterAlone(
  attacker: IAttackerState,
  movementType: MovementType,
): IAttackerState {
  return {
    gunnery: attacker.gunnery,
    abilities: attacker.abilities,
    unitQuirks: attacker.unitQuirks,
    weaponQuirks: attacker.weaponQuirks,
    weaponType: attacker.weaponType,
    weaponCategory: attacker.weaponCategory,
    designatedWeaponType: attacker.designatedWeaponType,
    designatedWeaponCategory: attacker.designatedWeaponCategory,
    movementType,
    heat: 0,
    damageModifiers: [],
  };
}
