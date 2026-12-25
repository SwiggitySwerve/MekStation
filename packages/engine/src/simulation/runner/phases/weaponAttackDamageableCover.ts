import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type ITerrainChangedPayload,
} from '@/types/gameplay';
import { shelterBlows } from '@/utils/gameplay/buildingShelter';
import { computeDamageableCoverTerrainChange } from '@/utils/gameplay/damageableCover';
import { applyTerrainChanged } from '@/utils/gameplay/gameState/terrainReducer';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { resolveGroundedDropshipCoverHit } from '@/utils/gameplay/nativeAttackHitEvents';

import { applyNativeRunnerEvents } from '../SimulationRunner.nativeUnits';
import { createGameEvent } from './utils';

export function applyDamageableCoverProviderHit(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  attackerId: string;
  provider: ILOSDamageableCoverProvider | undefined;
  grid: IHexGrid | undefined;
  damage: number;
  d6Roller: () => number;
}): IGameState {
  const { attackerId, damage, events, gameId, grid, provider } = options;
  if (provider?.kind === 'grounded-dropship' && provider.unitId) {
    const resolved = resolveGroundedDropshipCoverHit({
      currentState: options.currentState,
      history: events,
      gameId,
      attackerId,
      targetId: provider.unitId,
      damage,
      d6Roller: options.d6Roller,
    });
    return applyNativeRunnerEvents(options.currentState, events, resolved);
  }
  const payload = computeDamageableCoverTerrainChange({
    grid,
    provider,
    attackerId,
    damage,
  });
  return recordRunnerTerrainChange(
    options.currentState,
    events,
    { gameId, grid, attackerId, phase: GamePhase.WeaponAttack },
    payload,
  );
}

/** Log one hex's change and put it on the runner's board and state. */
function recordRunnerTerrainChange(
  state: IGameState,
  events: IGameEvent[],
  context: {
    readonly gameId: string;
    readonly grid: IHexGrid | undefined;
    readonly attackerId: string;
    readonly phase: GamePhase;
  },
  payload: ITerrainChangedPayload | undefined,
): IGameState {
  const { attackerId, gameId, grid, phase } = context;
  if (!payload || !grid) return state;

  const key = coordToKey(payload.hex);
  const hex = grid.hexes.get(key);
  if (!hex) return state;

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.TerrainChanged,
      state.turn,
      phase,
      payload,
      attackerId,
    ),
  );
  grid.hexes.set(key, { ...hex, terrain: payload.terrain });
  return applyTerrainChanged(state, payload);
}

/**
 * `shelterBlows` in the simulator: what reaches a unit inside a building, with
 * the building's loss logged.
 */
export function shelterRunnerBlows(options: {
  readonly state: IGameState;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly grid: IHexGrid | undefined;
  readonly phase: GamePhase;
  readonly attackerId: string;
  readonly targetId: string;
  readonly physicalAttack?: string;
  readonly damages: readonly number[];
}): { readonly state: IGameState; readonly damages: readonly number[] } {
  const { attackerId, events, grid, phase, physicalAttack, state } = options;
  const { damages, change } = shelterBlows(
    { events, turn: state.turn, phase, units: state.units, board: grid },
    {
      targetId: options.targetId,
      damages: options.damages,
      // A physical attack is shielded even from inside the same building.
      ...(physicalAttack === undefined ? { attackerId } : { physicalAttack }),
    },
  );
  return {
    damages,
    state: recordRunnerTerrainChange(
      state,
      events,
      { gameId: options.gameId, grid, attackerId, phase },
      change,
    ),
  };
}
