import type { IUnitGameState } from '@/types/gameplay';

import { isRepresentedUnitImmobile } from './unitImmobility';

/**
 * Whether attacks treat the unit as immobile: a unit that is shut down, has an
 * unconscious crew, or is a vehicle whose motive system or engine is gone
 * (MegaMek 48fcb2f64 Tank.java:718-743). That vehicle may still jump, so its
 * movement reads its MP instead.
 */
export function isRepresentedTargetImmobile(
  unit: IUnitGameState | undefined,
): boolean {
  return (
    isRepresentedUnitImmobile(unit) ||
    (unit?.combatState?.kind === 'vehicle' &&
      unit.combatState.state.motive.immobilized)
  );
}
