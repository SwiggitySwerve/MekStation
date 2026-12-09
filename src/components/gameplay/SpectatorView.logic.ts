import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { hexTerrainFromGrid } from '@/engine/GameEngine.helpers';
import {
  GameSide,
  type IGameSession,
  type IHexTerrain,
  type IUnitToken,
} from '@/types/gameplay';

import { unitStateToToken } from './SpectatorViewPanels';

export type SpectatorSpeed = 1 | 2 | 4;

type UnitInfoLookup = Record<string, { name: string; side: GameSide }>;

export function buildUnitInfoLookup(
  session: IGameSession | null,
): UnitInfoLookup {
  if (!session) return {};

  const lookup: UnitInfoLookup = {};
  for (const unit of session.units) {
    lookup[unit.id] = { name: unit.name, side: unit.side };
  }
  return lookup;
}

export function buildSpectatorTokens(
  session: IGameSession | null,
  unitInfoLookup: UnitInfoLookup,
): IUnitToken[] {
  if (!session) return [];

  return Object.entries(session.currentState.units).map(([unitId, state]) => {
    const unitInfo = unitInfoLookup[unitId] ?? {
      name: 'Unknown',
      side: GameSide.Player,
    };
    return unitStateToToken(unitId, state, unitInfo);
  });
}

export function terrainForInteractiveSession(
  interactiveSession: IGameplaySessionPort | null,
): readonly IHexTerrain[] {
  return interactiveSession
    ? hexTerrainFromGrid(interactiveSession.getGrid())
    : [];
}
