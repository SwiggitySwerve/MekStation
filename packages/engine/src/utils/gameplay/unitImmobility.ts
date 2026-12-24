import type { IUnitGameState } from '@/types/gameplay';

import { isHeldByChainWhip } from './chainWhipHold';

export function representedUnitImmobileReason(
  unit: IUnitGameState | undefined,
): string | null {
  if (unit?.shutdown === true) return 'Unit is shut down and cannot move';
  if (unit?.pilotConscious === false) {
    return 'Pilot is unconscious and unit cannot move';
  }
  return null;
}

export function isRepresentedUnitImmobile(
  unit: IUnitGameState | undefined,
): boolean {
  return representedUnitImmobileReason(unit) !== null;
}

/**
 * Why a unit may not move. A chain whip holds a unit in place without making
 * it immobile to whoever shoots it (Mek.java:6251-6261).
 */
export function representedUnitMoveRefusal(
  unit: IUnitGameState | undefined,
): string | null {
  return (
    representedUnitImmobileReason(unit) ??
    (unit && isHeldByChainWhip(unit) ? 'Held by a chain whip' : null)
  );
}
