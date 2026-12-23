import type { IGameSession, IGameUnit, IUnitGameState } from '@/types/gameplay';

/**
 * Per `add-interactive-combat-core-ui` task 2.4: derived projection
 * shape combining the config-side `IGameUnit` with the live
 * `IUnitGameState`. Returned by `useSelectedUnit` so consumers don't
 * need to re-derive by id from `currentState.units` + `session.units`
 * on every render.
 */
export interface ISelectedUnitProjection {
  readonly id: string;
  readonly unit: IGameUnit;
  readonly state: IUnitGameState;
}

/**
 * Project the currently-selected unit (or `null`) from the relevant
 * store fields. Pure helper so the hook wrapper can compose the three
 * Zustand selector reads (`id`, `session`, etc.) and combine them
 * outside of an effectful render.
 *
 * Returns `null` when:
 *   - no unit is selected,
 *   - the session is missing,
 *   - or the selected id no longer exists (e.g., unit destroyed and
 *     removed from `currentState.units`).
 */
export function projectSelectedUnit(
  id: string | null,
  session: IGameSession | null,
): ISelectedUnitProjection | null {
  if (!id || !session) return null;
  const unit = session.units.find((u) => u.id === id);
  const state = session.currentState.units[id];
  if (!unit || !state) return null;
  return { id, unit, state };
}
