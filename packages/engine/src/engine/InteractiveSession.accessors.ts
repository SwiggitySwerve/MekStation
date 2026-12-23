import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type { IIndirectFireResolution } from '@/types/gameplay/IndirectFireInterfaces';

import { attackingUnitIdsForState } from '@/utils/gameplay/attackResolutionLifecycle';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement';

import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';
import type { IAvailableActions } from './types';

import { computeIndirectFireContext as computeIndirectFireContextImpl } from './InteractiveSession.indirectFire';
import { getAvailableActionsForState } from './InteractiveSession.queries';

export function getInteractiveSessionState(
  context: IInteractiveSessionRuntimeContext,
): IGameState {
  return context.getSession().currentState;
}

export function getInteractiveSessionSession(
  context: IInteractiveSessionRuntimeContext,
): IGameSession {
  return context.getSession();
}

/**
 * Surface the cached engine weapons for a unit so display surfaces (record
 * sheet weapons table, valid-target derivation) can read the same catalog
 * data the resolvers use. Empty array for unknown ids.
 */
export function getInteractiveSessionUnitWeapons(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): readonly IWeapon[] {
  return context.weaponsByUnit.get(unitId) ?? [];
}

export function getInteractiveSessionMovementCapability(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): IMovementCapability | null {
  const capability = context.movementByUnit.get(unitId);
  if (!capability) return null;
  const unit = context.getSession().currentState.units[unitId];
  return unit
    ? (resolveRuntimeMovementCapability(unit, capability) ?? capability)
    : capability;
}

export function getInteractiveSessionGrid(
  context: IInteractiveSessionRuntimeContext,
): IHexGrid {
  return context.grid;
}

export function getInteractiveSessionAvailableActions(
  context: IInteractiveSessionRuntimeContext,
  unitId: string,
): IAvailableActions {
  return getAvailableActionsForState(
    context.getSession().currentState,
    unitId,
    context.weaponsByUnit,
  );
}

export function computeInteractiveSessionIndirectFireContext(
  context: IInteractiveSessionRuntimeContext,
  attackerId: string,
  weaponId: string,
  targetHex: IHexCoordinate,
): IIndirectFireResolution {
  const session = context.getSession();
  return computeIndirectFireContextImpl({
    attackerId,
    weaponId,
    weaponName: context.weaponsByUnit
      .get(attackerId)
      ?.find((weapon) => weapon.id === weaponId)?.name,
    targetHex,
    gameState: session.currentState,
    attackingUnitIds: attackingUnitIdsForState(
      session.currentState,
      session.events,
    ),
    grid: context.grid,
    rosterUnits: session.units,
    optionalRules: session.config.optionalRules,
  });
}
