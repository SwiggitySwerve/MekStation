import type { ILOSDamageableCoverProvider } from '@/utils/gameplay/lineOfSight';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
} from '@/types/gameplay';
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
  if (!payload || !grid) return options.currentState;

  const key = coordToKey(payload.hex);
  const hex = grid.hexes.get(key);
  if (!hex) return options.currentState;

  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.TerrainChanged,
      options.currentState.turn,
      GamePhase.WeaponAttack,
      payload,
      attackerId,
    ),
  );
  grid.hexes.set(key, { ...hex, terrain: payload.terrain });
  return applyTerrainChanged(options.currentState, payload);
}
