/** What the attacker is doing that bars every physical attack. */
import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  PhysicalAttackInvalidReason,
} from './types';

export function blocked(
  reason: string,
  reasonCode: PhysicalAttackInvalidReason,
): IPhysicalAttackRestriction {
  return { allowed: false, reason, reasonCode };
}

export function attackerPhysicalStateRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (
    input.attackerBoardId !== undefined &&
    input.targetBoardId !== undefined &&
    input.attackerBoardId !== input.targetBoardId
  ) {
    return blocked(
      'Physical attacks require attacker and target on the same board',
      'DifferentBoard',
    );
  }

  if (input.attackerEvading) {
    return blocked(
      'Physical attacks cannot be made while evading',
      'AttackerEvading',
    );
  }

  // Entity.java:12087: no physical attack after sprinting.
  if (input.attackerSprinted) {
    return blocked(
      'Physical attacks cannot be made after sprinting',
      'AttackerSprinted',
    );
  }

  // QuadVee.java:557-563 and LandAirMek.java:985-987. A charge is declared as a
  // move, and what flies too fast to charge has a gate of its own.
  if (input.attackerOutOfMekMode && input.attackType !== 'charge') {
    return blocked(
      "Physical attacks need a unit in its 'Mech mode",
      'AttackerConverted',
    );
  }

  if (input.attackerLoadingOrUnloadingCargo) {
    return blocked(
      'Physical attacks cannot be made while loading or unloading cargo',
      'AttackerCargoInteraction',
    );
  }

  return undefined;
}
