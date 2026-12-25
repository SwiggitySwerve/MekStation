import type {
  IAttackResolvedPayload,
  IGameState,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { isBombing, withBombDropped, withBombingRun } from '../aerospace/bombs';
import { withStrafing } from '../aerospace/strafing';
import { chargesAfterBlast } from '../demolitionState';
import { spendPpcCharge } from './switchedEquipmentState';
import { updateUnitState } from './unitStatePatch';

/** The attacker's fired weapons, one entry per shot the event reports. */
export function applyShotsFired(
  state: IGameState,
  {
    attackerId,
    weaponId,
    shotsFired,
  }: Pick<IAttackResolvedPayload, 'attackerId' | 'weaponId' | 'shotsFired'>,
): IGameState {
  const attacker = state.units[attackerId];
  if (shotsFired === undefined || !attacker) return state;

  return {
    ...state,
    units: {
      ...state.units,
      [attackerId]: {
        ...attacker,
        weaponsFiredThisTurn: [
          ...(attacker.weaponsFiredThisTurn ?? []),
          ...Array.from({ length: shotsFired }, () => weaponId),
        ],
      },
    },
  };
}

/**
 * A shot at a hex marks its weapon fired and spends a charged capacitor; a
 * bomb or a demolition charge that went off is gone.
 */
export function applyHexAttackResolved(
  state: IGameState,
  {
    attackerId,
    weaponId,
    shotsFired,
    targetKind,
    hex,
  }: IHexAttackResolvedPayload,
): IGameState {
  if (isBombing(targetKind))
    return updateUnitState(state, attackerId, (unit) =>
      withBombDropped(unit, weaponId),
    );
  return chargesAfterBlast(
    spendPpcCharge(
      applyShotsFired(state, { attackerId, weaponId, shotsFired }),
      attackerId,
      weaponId,
    ),
    weaponId,
    hex,
  );
}

/**
 * The declaration of a shot changes nothing: the lock that follows it does. A
 * bombing run counts from here, and so does a strafing run, the only other way
 * an aircraft in flight shoots at a hex.
 */
export function applyHexAttackDeclared(
  state: IGameState,
  { attackerId, targetKind }: IHexAttackDeclaredPayload,
): IGameState {
  return isBombing(targetKind)
    ? updateUnitState(state, attackerId, (unit) =>
        withBombingRun(unit, targetKind),
      )
    : updateUnitState(state, attackerId, (unit) => withStrafing(unit));
}
