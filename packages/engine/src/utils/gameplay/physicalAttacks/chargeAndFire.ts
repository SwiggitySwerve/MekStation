/**
 * A unit does not both shoot and charge, or shoot and make a jump attack, in
 * one turn. MegaMek makes either one part of the movement, so such a unit is
 * not eligible to fire (Entity.java:11896-11902) or to TAG
 * (Entity.java:11971-11974), and gets no firing turn in which to order a spot
 * (TWGameManager.java:10434). Automatic anti-missile fire is not its own shot.
 */
import type { IUnitGameState } from '@/types/gameplay';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackRestriction,
  PhysicalAttackType,
} from './types';

import { blocked } from './restrictionValidationShared';

/** A charge or a jump attack: the two that are made by moving. */
export function isMovementAttack(type: PhysicalAttackType): boolean {
  return type === 'charge' || type === 'dfa';
}

/** The unit as a declaration of `type` leaves it; any other attack changes nothing. */
export function withDeclaredMovementAttack(
  unit: IUnitGameState,
  type: PhysicalAttackType,
): IUnitGameState {
  return isMovementAttack(type)
    ? { ...unit, madeMovementAttackThisTurn: true }
    : unit;
}

/** Why a unit that fired or spotted may not declare a charge or a jump attack. */
export function firedMovementAttackRestriction(
  input: IPhysicalAttackInput,
): IPhysicalAttackRestriction | undefined {
  if (!input.attackerFiredThisTurn && !input.attackerSpotting) return undefined;
  const name = input.attackType === 'dfa' ? 'make a jump attack' : 'charge';
  return blocked(
    `Cannot ${name} after firing or spotting this turn`,
    'AttackerFiredThisTurn',
  );
}

/** Why a unit that charged or jumped onto a target has no weapon fire. */
export function chargingAttackerAttackDetails(attackerId: string): string {
  return `Attacker '${attackerId}' is charging or jumping onto a target and cannot fire ranged weapons`;
}
