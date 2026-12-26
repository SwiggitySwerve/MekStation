import type { IUnitGameState } from '@/types/gameplay';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';

import { useGameplaySelector } from '@/stores/useGameplayStore';
import { isLandedAircraft } from '@/utils/gameplay/aerospace/takeOff';

/**
 * The orders drafted for `unit`, never those for another one, and a take-off
 * only while it is on the ground.
 */
export function useFlightDraft(
  unit: IUnitGameState | null | undefined,
): IAircraftOrders | null {
  const draft = useGameplaySelector((state) => state.flightOrders);
  if (!unit || !draft || draft.unitId !== unit.id) return null;
  const takesOff = draft.orders.takeOff !== undefined;
  return takesOff === isLandedAircraft(unit) ? draft.orders : null;
}
