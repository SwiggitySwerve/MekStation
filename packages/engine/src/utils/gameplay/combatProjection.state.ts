import type { IGameEvent, IGameState } from '@/types/gameplay';

import type { ICombatProjectionInput } from './combatProjection.types';

import { attackingUnitIdsForState } from './attackResolutionLifecycle';
import { hydrateC3NetworkStateFromGameState } from './c3Network';
import { recordedFiringFacts } from './recordedFiringFacts';

const hydratedCombatStateCache = new WeakMap<IGameState, IGameState>();

/**
 * Return a `combatState` whose `c3State` is hydrated from `c3Network` when
 * needed, memoized per immutable `IGameState` snapshot so shared combat
 * projection caching (`deriveSharedCombatRangeHexes`) keeps object identity
 * across callers.
 */
export function combatStateForProjection<
  T extends IGameState | null | undefined,
>(combatState: T): T {
  if (!combatState || combatState.c3State || !combatState.c3Network) {
    return combatState;
  }

  const cached = hydratedCombatStateCache.get(combatState);
  if (cached) return cached as T;

  const hydratedC3State = hydrateC3NetworkStateFromGameState(combatState);
  const resolved =
    hydratedC3State !== undefined
      ? { ...combatState, c3State: hydratedC3State }
      : combatState;
  hydratedCombatStateCache.set(combatState, resolved);
  return resolved as T;
}

export { combatStateWithRosterUnitTypes } from './unitRosterTypes';

/** Read firing history before C3 or roster hydration creates a new state object. */
export function combatProjectionStateInputs(
  state: IGameState | undefined | null,
  events?: readonly IGameEvent[],
): Pick<
  ICombatProjectionInput,
  'combatState' | 'firingFactsByUnit' | 'attackingUnitIds'
> {
  return {
    combatState: combatStateForProjection(state),
    firingFactsByUnit: recordedFiringFacts(state, events),
    attackingUnitIds: state
      ? attackingUnitIdsForState(state, events)
      : undefined,
  };
}
