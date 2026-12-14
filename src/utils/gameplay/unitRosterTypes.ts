import type {
  IGameSession,
  IGameState,
  IGameUnit,
  IUnitGameState,
} from '@/types/gameplay';

/** Read-only rule inputs. Never replace the session's event-derived state. */
export function sessionCombatState(
  session: Pick<IGameSession, 'currentState' | 'units'>,
): IGameState {
  return combatStateWithRosterUnitTypes(session.currentState, session.units);
}

/**
 * Fill any missing `unitType` on `combatState.units` from session roster
 * bindings without allocating when every unit already carries its `unitType`.
 */
export function combatStateWithRosterUnitTypes(
  combatState: IGameState,
  rosterUnits?: readonly Pick<IGameUnit, 'id' | 'unitType'>[],
): IGameState {
  if (!rosterUnits || rosterUnits.length === 0) return combatState;

  let patchedUnits: Record<string, IUnitGameState> | undefined;
  for (const rosterUnit of rosterUnits) {
    if (rosterUnit.unitType === undefined) continue;
    const stateUnit = combatState.units[rosterUnit.id];
    if (!stateUnit || stateUnit.unitType !== undefined) continue;
    if (!patchedUnits) {
      patchedUnits = { ...combatState.units };
    }
    patchedUnits[rosterUnit.id] = {
      ...stateUnit,
      unitType: rosterUnit.unitType,
    };
  }

  return patchedUnits ? { ...combatState, units: patchedUnits } : combatState;
}
