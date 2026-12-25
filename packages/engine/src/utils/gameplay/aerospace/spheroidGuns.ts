/**
 * Which guns of a spheroid reach a target. It stands on its tail in the air
 * and on the ground, so its nose points up and its aft down: height decides,
 * and its nose and aft guns turn all the way round (SmallCraft.java:741-748).
 * MegaMek 48fcb2f64, ComputeToHitIsImpossible.java:866-938.
 */
import type { IHexCoordinate } from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import type { AirborneGameUnitInput } from '../groundToGround';

import { isInDeadZone } from './flightAttack';

type Aloft = AirborneGameUnitInput & { readonly position: IHexCoordinate };

/** 0 for whatever is on the ground, as MegaMek counts it. */
function altitudeOf({ combatState }: AirborneGameUnitInput): number {
  return combatState?.kind === 'aero' ? combatState.state.altitude : 0;
}

/** Why this gun of a spheroid cannot reach `target`, or nothing. */
export function spheroidGunBlockedReason(
  attacker: Aloft | undefined,
  target: Aloft | undefined,
  gun: { readonly location?: string; readonly mode?: WeaponFireMode },
): string | undefined {
  if (
    !target ||
    attacker?.combatState?.kind !== 'aero' ||
    !attacker.combatState.state.spheroid
  )
    return undefined;
  const above = altitudeOf(target) - altitudeOf(attacker);
  if (/^aft$/i.test(gun.location ?? ''))
    return above < 0
      ? undefined
      : "A spheroid's aft guns reach only a lower target";
  if (above < 0) return 'Only its aft guns reach a lower target';
  const nose = /^nose$/i.test(gun.location ?? '');
  if (nose && above === 0 && gun.mode !== 'Indirect')
    return "A spheroid's nose guns reach only a higher target";
  return !nose && above > 0 && isInDeadZone(attacker, target)
    ? 'Only its nose guns reach a target so steeply above'
    : undefined;
}
