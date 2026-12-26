import type { IGameplaySessionPort } from '@/types/gameplay/GameplaySessionPort';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  GameSide,
  type IGameSession,
  type IHexTerrain,
  type IUnitToken,
} from '@/types/gameplay';
import { hexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { buildUnitInfoLookup as lookupRoster } from '@/utils/gameplay/viewerVisibility';

export type SpectatorSpeed = 1 | 2 | 4;

type UnitInfoLookup = ReturnType<typeof lookupRoster>;

export function buildUnitInfoLookup(
  session: IGameSession | null,
): UnitInfoLookup {
  return session ? lookupRoster(session.units) : {};
}

export function buildSpectatorTokens(
  session: IGameSession | null,
  unitInfoLookup: UnitInfoLookup,
): IUnitToken[] {
  if (!session) return [];

  return Object.entries(session.currentState.units).flatMap(
    ([unitId, state]) => {
      if (state.hasRetreated) return [];
      const unitInfo = unitInfoLookup[unitId] ?? {
        name: 'Unknown',
        side: GameSide.Player,
      };
      return [unitStateToToken(unitId, state, unitInfo)];
    },
  );
}

export function terrainForInteractiveSession(
  interactiveSession: IGameplaySessionPort | null,
): readonly IHexTerrain[] {
  return interactiveSession
    ? hexTerrainFromGrid(interactiveSession.getGrid())
    : [];
}
