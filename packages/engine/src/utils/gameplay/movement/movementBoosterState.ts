import {
  GamePhase,
  GameStatus,
  LockState,
  type IGameSession,
  type IUnitGameState,
  type MovementEnhancementActivationKind,
} from '@/types/gameplay';

import { isMASCName, isSuperchargerName } from './movementEnhancementFailure';

type BoosterUnit = Pick<IUnitGameState, 'hasMASC' | 'hasSupercharger'> &
  Partial<
    Pick<
      IUnitGameState,
      'criticalSlotManifest' | 'destroyedEquipment' | 'destroyedLocations'
    >
  >;

/** Whether the unit has a MASC that still works. */
export function hasWorkingMASC(unit: BoosterUnit): boolean {
  return unit.hasMASC === true && !isLost(unit, isMASCName);
}

/** Whether the unit has a Supercharger that still works. */
export function hasWorkingSupercharger(unit: BoosterUnit): boolean {
  return unit.hasSupercharger === true && !isLost(unit, isSuperchargerName);
}

/**
 * One hit slot destroys the whole booster, and so does the loss of the
 * location it sits in (MegaMek 48fcb2f64 Entity.getMPBoosters, 18952-18970,
 * skips an inoperable one).
 */
function isLost(
  unit: BoosterUnit,
  isBooster: (componentName: string) => boolean,
): boolean {
  if (unit.destroyedEquipment?.some(isBooster)) return true;
  return Object.entries(unit.criticalSlotManifest ?? {}).some(
    ([location, slots]) =>
      slots.some(
        (slot) =>
          slot.componentType === 'equipment' &&
          isBooster(slot.componentName) &&
          (slot.destroyed ||
            unit.destroyedLocations?.some((lost) => lost === location)),
      ),
  );
}

/** Whether the unit may arm this booster now. */
export function mayOrderMovementEnhancement(
  session: IGameSession,
  unitId: string | null | undefined,
  enhancement: MovementEnhancementActivationKind,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  if (
    status !== GameStatus.Active ||
    phase !== GamePhase.Movement ||
    !unit ||
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.lockState === LockState.Locked
  ) {
    return false;
  }

  return enhancement === 'MASC'
    ? hasWorkingMASC(unit) && !unit.activeMASC
    : hasWorkingSupercharger(unit) && !unit.activeSupercharger;
}
