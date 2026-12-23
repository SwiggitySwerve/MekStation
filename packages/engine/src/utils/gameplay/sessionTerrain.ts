import type {
  IGameCreatedPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType } from '@/types/gameplay';
import {
  TerrainType,
  type IHexTerrain,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import { createHexGrid } from './hexGrid';
import { coordToKey } from './hexMath';
import {
  hasFeatureMetadata,
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from './terrainEncoding';
import { applyTerrainOverridesToGrid } from './terrainState';

/** Rebuild the same board for a restored match and for detached projections. */
export function createMinimalGrid(radius: number): IHexGrid {
  return createHexGrid({ radius });
}

export function createGridFromHexTerrain(
  radius: number,
  terrain: readonly IHexTerrain[],
): IHexGrid {
  const grid = createMinimalGrid(radius);
  for (const tile of terrain) {
    const key = coordToKey(tile.coordinate);
    const existing = grid.hexes.get(key);
    if (!existing) continue;
    grid.hexes.set(key, {
      ...existing,
      terrain: terrainStringFromFeatures(tile.features),
      elevation: tile.elevation,
    });
  }
  return grid;
}

export function initialSessionTerrain(
  session: Pick<IGameSession, 'events'>,
): readonly IHexTerrain[] | undefined {
  const created = session.events?.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  return (created?.payload as IGameCreatedPayload | undefined)?.hexTerrain;
}

export function createRecoveredGridFromSession(session: ICombatLog): IHexGrid {
  return applyTerrainOverridesToGrid(
    createGridFromHexTerrain(
      session.config.mapRadius,
      initialSessionTerrain(session) ?? [],
    ),
    session.currentState.terrainOverrides,
  );
}

/**
 * A detached board can be recovered only when the session recorded terrain.
 * Older boardless callers keep their limited forecast. Fogged matches must
 * still supply the authoritative grid before visibility can be established.
 */
export function recordedSessionGrid(session: ICombatLog): IHexGrid | undefined {
  const radius = session.config?.mapRadius;
  if (session.config?.fogOfWar || !Number.isSafeInteger(radius) || radius < 0) {
    return undefined;
  }
  if (
    !initialSessionTerrain(session)?.length &&
    !Object.keys(session.currentState.terrainOverrides ?? {}).length
  ) {
    return undefined;
  }
  return createRecoveredGridFromSession(session);
}

/** Hexes are replaced on change. Give each battle its own mutable map. */
export function copySessionGrid(grid: IHexGrid): IHexGrid {
  return { ...grid, hexes: new Map(grid.hexes) };
}

/** Keep a live board aligned with the same folded overrides as cold recovery.
 * @spec openspec/specs/game-session-management/spec.md
 */
export function applyChangedSessionTerrain(
  grid: IHexGrid | undefined,
  before: IGameSession,
  after: IGameSession,
): void {
  const overrides = after.currentState.terrainOverrides;
  if (grid && overrides !== before.currentState.terrainOverrides) {
    applyTerrainOverridesToGrid(grid, overrides);
  }
}

/** Read the board as of this event, including prior hits in the same volley.
 * A supplied live board is owned by the engine until it commits the phase.
 */
export function effectiveSessionGrid(
  session: ICombatLog,
  grid?: IHexGrid,
): IHexGrid | undefined {
  if (!grid) return recordedSessionGrid(session);
  const overrides = session.currentState.terrainOverrides;
  if (!overrides || Object.keys(overrides).length === 0) return grid;
  return applyTerrainOverridesToGrid(copySessionGrid(grid), overrides);
}

export function terrainFeaturesAt(
  grid: IHexGrid | undefined,
  position: IHexCoordinate,
): readonly ITerrainFeature[] {
  return terrainFeaturesFromString(
    grid?.hexes.get(coordToKey(position))?.terrain ?? '',
  );
}

export function hexTerrainFromGrid(grid: IHexGrid): readonly IHexTerrain[] {
  return Array.from(grid.hexes.values()).map((hex) => {
    const features = terrainFeaturesFromString(hex.terrain);
    return {
      coordinate: hex.coord,
      elevation: hex.elevation,
      features: features.length
        ? features
        : [{ type: TerrainType.Clear, level: 0 }],
    };
  });
}

function isDefaultClearFeature(feature: ITerrainFeature): boolean {
  return (
    feature.type === TerrainType.Clear &&
    feature.level === 0 &&
    !hasFeatureMetadata(feature)
  );
}

export function seedHexTerrainFromGrid(grid: IHexGrid): readonly IHexTerrain[] {
  return hexTerrainFromGrid(grid).filter(
    (tile) =>
      tile.elevation !== 0 ||
      tile.features.some((feature) => !isDefaultClearFeature(feature)),
  );
}
