/**
 * Flipping a 'Mech's arms to the rear: who may, the order that does it, and how
 * it and a torso twist end each other. MegaMek 48fcb2f64. The arc the flipped
 * arms fire into is in `weaponMountFiringArc.ts`.
 */
import type {
  IEquipmentOrder,
  IGameSession,
  IUnitGameState,
} from '@/types/gameplay';

import { ActuatorType } from '@/types/construction/MechConfigurationSystem';

import { declaredWeaponIdsForTurn } from './attackLegality';
import { attackerSupportsTorsoTwist } from './weaponMountFiringArc';

/** The `weaponId` of the order; `on` says which way the arms go. */
export const ARM_FLIP_ORDER_ID = 'flip_arms';

type Flipper = Pick<
  IUnitGameState,
  | 'armsFlipped'
  | 'combatState'
  | 'criticalSlotManifest'
  | 'isQuad'
  | 'prone'
  | 'unitQuirks'
  | 'unitType'
>;

/**
 * A 'Mech with arms, standing, that was built with no lower arm and no hand
 * actuator in either arm, or has Hyper-Extending Actuators
 * (MekWithArms.java:66-85). A destroyed actuator keeps its slot and still
 * counts (Entity.java:6526-6535).
 */
export function canFlipArms(unit: Flipper): boolean {
  if (
    unit.isQuad ||
    !attackerSupportsTorsoTwist({
      prone: unit.prone,
      unitType: unit.unitType,
      combatStateKind: unit.combatState?.kind,
    })
  )
    return false;
  if (unit.unitQuirks?.includes('hyper_actuator')) return true;
  const slots = [
    ...(unit.criticalSlotManifest?.left_arm ?? []),
    ...(unit.criticalSlotManifest?.right_arm ?? []),
  ];
  // A unit whose arm slots are unknown has none to show.
  return (
    slots.some((slot) => slot.actuatorType === ActuatorType.SHOULDER) &&
    !slots.some(
      (slot) =>
        slot.actuatorType === ActuatorType.LOWER_ARM ||
        slot.actuatorType === ActuatorType.HAND,
    )
  );
}

/** The flip, or the way back, until the unit has declared any fire. */
export function armFlipOrders(
  unit: Flipper,
  declared: readonly string[],
): readonly IEquipmentOrder[] {
  if (declared.length > 0 || !canFlipArms(unit)) return [];
  const on = !unit.armsFlipped;
  return [
    {
      weaponId: ARM_FLIP_ORDER_ID,
      on,
      label: on ? 'Flip Arms to the Rear' : 'Arms Forward',
      detail: on
        ? 'Arm weapons fire into the rear arc this turn. No punch, push or brush-off, and no torso twist with it.'
        : 'Arm weapons fire forward again.',
    },
  ];
}

/**
 * The unit after the order. Flipping turns a twisted torso forward, as
 * MegaMek's firing screen does (FiringDisplay.java:2316-2332).
 */
export function withArmsFlipped(
  unit: IUnitGameState,
  on: boolean,
): IUnitGameState {
  if (!on) return { ...unit, armsFlipped: undefined };
  return {
    ...unit,
    armsFlipped: true,
    ...(unit.secondaryFacing !== undefined
      ? { secondaryFacing: unit.facing }
      : {}),
    ...(unit.torsoTwist !== undefined ? { torsoTwist: undefined } : {}),
  };
}

/**
 * A twist would turn flipped arms forward again, which fire already declared
 * from them does not allow.
 */
export function armsHoldTorso(session: IGameSession, unitId: string): boolean {
  return (
    session.currentState.units[unitId]?.armsFlipped === true &&
    declaredWeaponIdsForTurn(session, unitId).length > 0
  );
}

/** A torso twist brings flipped arms forward (FiringDisplay.java:362-370). */
export function armsAfterTwist(
  unit: Pick<IUnitGameState, 'armsFlipped' | 'facing'>,
  secondaryFacing: number | undefined,
): { readonly armsFlipped?: undefined } {
  return unit.armsFlipped &&
    secondaryFacing !== undefined &&
    secondaryFacing !== unit.facing
    ? { armsFlipped: undefined }
    : {};
}

/** What the order reads as in the event log. */
export function armFlipOrderText(on: boolean): string {
  return on ? 'flips its arms to the rear' : 'turns its arms forward';
}
