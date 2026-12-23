import type { IGameState, IUnitOrderGivenPayload } from '@/types/gameplay';

import { unitAfterOrder } from '../unitOrders';
import { updateUnitState } from './unitStatePatch';

export function applyUnitOrderGiven(
  state: IGameState,
  { unitId, order }: IUnitOrderGivenPayload,
): IGameState {
  return updateUnitState(state, unitId, (unit) => unitAfterOrder(unit, order));
}
