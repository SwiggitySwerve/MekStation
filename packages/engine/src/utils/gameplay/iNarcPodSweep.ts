/**
 * A vehicle crew picks the iNarc pods off as a turn ends if the vehicle stood
 * still and fired nothing and the crew is not stunned
 * (TWGameManager.java:31421-31444, MegaMek 48fcb2f64a1b). A BattleMech brushes
 * its pods off with a physical attack instead (BrushOffAttackAction.java:143).
 */
import type { IGameEvent, IGameState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { deriveTurnWeaponUsageForAllUnits } from './attackResolutionLifecycle';

/** The vehicles that lose their pods as `turn` ends. */
export function vehiclesSweepingINarcPods(
  state: IGameState,
  events: readonly IGameEvent[],
  turn: number,
): readonly string[] {
  const podded = Object.entries(state.units).filter(
    ([, unit]) =>
      unit.combatState?.kind === 'vehicle' && (unit.iNarcPods?.length ?? 0) > 0,
  );
  if (!podded.length) return [];
  const { byUnit } = deriveTurnWeaponUsageForAllUnits(events, turn);
  return podded
    .filter(([id, unit]) => {
      const { combatState } = unit;
      return (
        !unit.destroyed &&
        unit.pilotConscious &&
        (unit.movementThisTurn ?? MovementType.Stationary) ===
          MovementType.Stationary &&
        combatState?.kind === 'vehicle' &&
        combatState.state.motive.crewStunnedPhases === 0 &&
        !byUnit[id]?.effectiveWeaponsFiredThisTurn.length
      );
    })
    .map(([id]) => id);
}

export function sweepINarcPods(
  state: IGameState,
  unitIds: readonly string[] | undefined,
): IGameState {
  if (!unitIds?.length) return state;
  const units = { ...state.units };
  for (const id of unitIds) {
    if (units[id]) units[id] = { ...units[id], iNarcPods: [] };
  }
  return { ...state, units };
}
