/**
 * What attaching and coming off do to the battle state. A swarming squad
 * names its host and the host names the squad (MegaMek 48fcb2f64,
 * SwarmAttackHandler.java:71-73); the squad stands where its host does
 * (MovePathHandler.java:2029-2033).
 */

import type {
  IGameState,
  ISwarmAttachedPayload,
  ISwarmDismountedPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { removePlatoonSwarmState, removeSquadSwarmState } from '../attackLinks';

/** Break the link between an attached squad and its host. */
export function releaseSwarm(
  units: IGameState['units'],
  squadId: string,
): IGameState['units'] {
  const squad = units[squadId];
  if (!squad) return units;
  const { combatState } = squad;
  const next: Record<string, IUnitGameState> = {
    ...units,
    [squadId]: {
      ...squad,
      isSwarming: false,
      ...(combatState?.kind === 'squad'
        ? {
            combatState: {
              ...combatState,
              state: removeSquadSwarmState(combatState.state),
            },
          }
        : {}),
      ...(combatState?.kind === 'platoon'
        ? {
            combatState: {
              ...combatState,
              state: removePlatoonSwarmState(combatState.state),
            },
          }
        : {}),
    },
  };
  for (const [id, unit] of Object.entries(next)) {
    if (unit.swarmedByUnitId === squadId) {
      next[id] = { ...unit, swarmedByUnitId: undefined };
    }
  }
  return next;
}

export function applySwarmAttached(
  state: IGameState,
  { unitId, targetUnitId }: ISwarmAttachedPayload,
): IGameState {
  const squad = state.units[unitId];
  const host = state.units[targetUnitId];
  const combat = squad?.combatState;
  if (!squad || !host || !combat) return state;
  if (combat.kind !== 'squad' && combat.kind !== 'platoon') return state;
  const combatState =
    combat.kind === 'squad'
      ? {
          ...combat,
          state: { ...combat.state, swarmingUnitId: targetUnitId },
        }
      : {
          ...combat,
          state: { ...combat.state, swarmingUnitId: targetUnitId },
        };
  return {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...squad,
        isSwarming: true,
        position: host.position,
        combatState,
      },
      [targetUnitId]: { ...host, swarmedByUnitId: unitId },
    },
  };
}

/**
 * Infantry thrown off, or that let go, does nothing more this turn
 * (Entity.java:10972-10978, :2383); a destroyed host gives it back its turn
 * (TWGameManager.java:24061-24064).
 */
export function applySwarmDismounted(
  state: IGameState,
  { unitId, cause }: ISwarmDismountedPayload,
): IGameState {
  const units = releaseSwarm(state.units, unitId);
  const unit = units[unitId];
  if (!unit) return state;
  return {
    ...state,
    units:
      cause === 'target_destroyed'
        ? units
        : { ...units, [unitId]: { ...unit, cameOffHost: true } },
  };
}

/** Move every attached squad to the hex its host is in now. */
export function followSwarmHosts(state: IGameState): IGameState {
  let units: Record<string, IUnitGameState> | undefined;
  for (const host of Object.values(state.units)) {
    if (host.swarmedByUnitId === undefined) continue;
    const squad = state.units[host.swarmedByUnitId];
    if (
      !squad ||
      (squad.position.q === host.position.q &&
        squad.position.r === host.position.r)
    ) {
      continue;
    }
    units ??= { ...state.units };
    units[squad.id] = { ...squad, position: host.position };
  }
  return units ? { ...state, units } : state;
}
