import type {
  IGameState,
  IUnitOrderGivenPayload,
  IWeaponJamChangedPayload,
} from '@/types/gameplay';

import { withWeaponJam } from '../autocannonJam';
import {
  isDemolitionOrder,
  stateAfterDemolitionOrder,
} from '../demolitionState';
import { unitAfterOrder } from '../unitOrders';
import { updateUnitState } from './unitStatePatch';

export function applyUnitOrderGiven(
  state: IGameState,
  { unitId, order, charge }: IUnitOrderGivenPayload,
): IGameState {
  return isDemolitionOrder(order)
    ? stateAfterDemolitionOrder(state, unitId, order, charge)
    : updateUnitState(state, unitId, (unit) => unitAfterOrder(unit, order));
}

export function applyWeaponJamChanged(
  state: IGameState,
  { unitId, ...jam }: IWeaponJamChangedPayload,
): IGameState {
  return updateUnitState(state, unitId, (unit) => withWeaponJam(unit, jam));
}
