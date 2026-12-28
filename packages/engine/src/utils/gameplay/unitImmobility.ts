import type { IUnitGameState } from '@/types/gameplay';

import { chainWhipPartnerId, isHeldInGrapple } from './chainWhipHold';
import { legDamage } from './legDamage';

export function representedUnitImmobileReason(
  unit: IUnitGameState | undefined,
): string | null {
  if (unit?.shutdown === true) return 'Unit is shut down and cannot move';
  if (unit?.pilotConscious === false) {
    return 'Pilot is unconscious and unit cannot move';
  }
  return null;
}

/**
 * A 'Mech that lost two of two or three legs, or all four of four
 * (CoreRulesUnits.getDoesLegDestructionCauseImmobile).
 */
function isLegless(unit: IUnitGameState): boolean {
  if (unit.combatState) return false;
  const fourLegged = unit.isQuad === true;
  return legDamage(unit, fourLegged).lost.length >= (fourLegged ? 4 : 2);
}

/**
 * Whether nothing can move the unit. Under the Core house rule that takes in a
 * 'Mech without legs, which otherwise only has no MP.
 */
export function isRepresentedUnitImmobile(
  unit: IUnitGameState | undefined,
): boolean {
  return (
    representedUnitImmobileReason(unit) !== null ||
    (unit?.coreLeglessImmobile === true && isLegless(unit))
  );
}

/**
 * Why a unit may not move. A grapple holds a unit in place without making it
 * immobile to whoever shoots it (Mek.java:6250-6259).
 */
export function representedUnitMoveRefusal(
  unit: IUnitGameState | undefined,
): string | null {
  const held =
    unit && isHeldInGrapple(unit)
      ? chainWhipPartnerId(unit) === undefined
        ? 'Held in a grapple'
        : 'Held by a chain whip'
      : null;
  return representedUnitImmobileReason(unit) ?? held;
}
