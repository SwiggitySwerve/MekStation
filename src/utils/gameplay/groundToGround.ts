import type { IUnitGameState, IUnitToken } from '@/types/gameplay';

import { TokenUnitType } from '@/types/gameplay';
import { normalizedKey } from '@/utils/unit/mekUnitTypeTokens';

import { isRepresentedAerospaceAirborne } from './combatAirborne';

export type AirborneGameUnitInput = Pick<IUnitGameState, 'combatState'> &
  Partial<
    Pick<IUnitGameState, 'destroyed' | 'isAirborne' | 'unitType' | 'motionType'>
  >;

const NORMALIZED_AEROSPACE_UNIT_TYPES = new Set([
  'aerospace',
  'aerospacefighter',
  'conventionalfighter',
  'smallcraft',
  'dropship',
  'jumpship',
  'warship',
  'spacestation',
]);

const NORMALIZED_AEROSPACE_MOTION_TYPES = new Set([
  'aerodyne',
  'spheroid',
  'airship',
]);

export function hasAerospaceUnitType(unitType: string | undefined): boolean {
  return NORMALIZED_AEROSPACE_UNIT_TYPES.has(normalizedKey(unitType));
}

/**
 * MegaMek `Entity.isAirborne()` (`48fcb2f64:Entity.java:15944-15948`) applies
 * to airborne aerospace units, NOT airborne VTOL/WiGE (`Entity.java:14126-14146`).
 * `Compute.isGroundToGround` (`Compute.java:7214-7216`) and
 * `Compute.isGroundToAir` (`Compute.java:7210-7212`) both read `isAirborne()`.
 *
 * Precedence:
 * 1. Represented `combatState.kind === 'aero'` is authoritative (delegating to
 *    `isRepresentedAerospaceAirborne` so stale `isAirborne` flags never override).
 * 2. Any other represented `combatState` (including VTOL/WiGE `vehicle`) is
 *    never aerospace-airborne, even if `isAirborne === true`.
 * 3. Legacy unrepresented units (`combatState === undefined`) honor
 *    `isAirborne === true` (while not destroyed) only when neither `unitType`
 *    nor `motionType` contradicts aerospace (excluding VTOL/WiGE/ground types).
 */
export function isAirborneCombatToken(token: IUnitToken): boolean {
  return token.unitType === TokenUnitType.Aerospace && token.altitude > 0;
}

export function isAirborneGameUnit(unit: AirborneGameUnitInput): boolean {
  if (unit.combatState !== undefined) {
    if (unit.combatState.kind === 'aero') {
      return isRepresentedAerospaceAirborne(unit) === true;
    }
    return false;
  }

  if (unit.isAirborne !== true || unit.destroyed === true) {
    return false;
  }

  const normalizedMotion = normalizedKey(unit.motionType);
  if (
    normalizedMotion.length > 0 &&
    !NORMALIZED_AEROSPACE_MOTION_TYPES.has(normalizedMotion)
  ) {
    return false;
  }

  const normalizedUnitType = normalizedKey(unit.unitType);
  if (
    normalizedUnitType.length > 0 &&
    !NORMALIZED_AEROSPACE_UNIT_TYPES.has(normalizedUnitType)
  ) {
    return false;
  }

  return true;
}

export function isGroundToGroundTokenAttack(
  attacker: IUnitToken,
  target: IUnitToken,
): boolean {
  return !isAirborneCombatToken(attacker) && !isAirborneCombatToken(target);
}

export function isGroundToGroundGameAttack(
  attacker: AirborneGameUnitInput,
  target: AirborneGameUnitInput,
): boolean {
  return !isAirborneGameUnit(attacker) && !isAirborneGameUnit(target);
}
