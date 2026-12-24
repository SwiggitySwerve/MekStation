import type {
  IAttackResolvedPayload,
  IGameState,
  IHexAttackDeclaredPayload,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { isBombing, withBombDropped, withBombingRun } from '../aerospace/bombs';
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
 * bomb is gone.
 */
export function applyHexAttackResolved(
  state: IGameState,
  { attackerId, weaponId, shotsFired, targetKind }: IHexAttackResolvedPayload,
): IGameState {
  if (isBombing(targetKind))
    return updateUnitState(state, attackerId, (unit) =>
      withBombDropped(unit, weaponId),
    );
  return spendPpcCharge(
    applyShotsFired(state, { attackerId, weaponId, shotsFired }),
    attackerId,
    weaponId,
  );
}

/**
 * The declaration of a shot changes nothing: the lock that follows it does. A
 * bombing run counts from here.
 */
export function applyHexAttackDeclared(
  state: IGameState,
  { attackerId, targetKind }: IHexAttackDeclaredPayload,
): IGameState {
  return isBombing(targetKind)
    ? updateUnitState(state, attackerId, (unit) =>
        withBombingRun(unit, targetKind),
      )
    : state;
}
