import type { WeaponFireMode } from '@/types/gameplay';

import {
  isAirborneGameUnit,
  type AirborneGameUnitInput,
} from '../groundToGround';
import { isIndirectFireCapable } from '../indirectFire';

export const INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION =
  'Indirect-fire weapons cannot engage airborne targets';

export function isGroundToAirAerospaceAttack(
  attacker: AirborneGameUnitInput,
  target: AirborneGameUnitInput,
): boolean {
  return !isAirborneGameUnit(attacker) && isAirborneGameUnit(target);
}

export function groundToAirIndirectWeaponBlockedReason(
  attacker: AirborneGameUnitInput,
  target: AirborneGameUnitInput,
  weapon: {
    readonly id?: string;
    readonly weaponId?: string;
    readonly name?: string;
    readonly weaponName?: string;
    readonly mode?: WeaponFireMode;
  },
): string | undefined {
  const weaponId = weapon.id ?? weapon.weaponId;
  if (
    !weaponId ||
    weapon.mode !== 'Indirect' ||
    !isIndirectFireCapable(weaponId, weapon.weaponName ?? weapon.name) ||
    !isGroundToAirAerospaceAttack(attacker, target)
  ) {
    return undefined;
  }

  return INDIRECT_FIRE_AIRBORNE_TARGET_REJECTION;
}
