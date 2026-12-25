import type {
  IGameCreatedPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { TerrainPreset, type IImportedBoard } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay';
import {
  TerrainType,
  type IHexTerrain,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import { convoyDeployRow, convoyRoad } from './convoy/convoy';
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

/** The board of a preset, the same for each radius: it takes no seed. */
export function createGridFromTerrainPreset(
  radius: number,
  preset: string | TerrainPreset | undefined,
): IHexGrid {
  const grid = createMinimalGrid(radius);
  const hexes = new Map(grid.hexes);

  for (const [key, hex] of Array.from(hexes.entries())) {
    const { q, r } = hex.coord;
    const ring = Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r));
    const stripe = Math.abs(q - r);
    let terrain = TerrainType.Clear;
    let elevation = 0;

    switch (preset) {
      case TerrainPreset.LightWoods:
        terrain =
          (q * 17 + r * 31 + radius) % 5 === 0
            ? TerrainType.LightWoods
            : TerrainType.Clear;
        elevation = ring % 4 === 0 ? 1 : 0;
        break;
      case TerrainPreset.HeavyWoods:
        terrain =
          (q * 13 + r * 19 + radius) % 3 === 0
            ? TerrainType.HeavyWoods
            : (q + r) % 4 === 0
              ? TerrainType.LightWoods
              : TerrainType.Clear;
        elevation = ring % 3 === 0 ? 1 : 0;
        break;
      case TerrainPreset.Urban:
        terrain =
          q === 0 || r === 0 || q + r === 0
            ? TerrainType.Road
            : stripe % 4 === 0
              ? TerrainType.Building
              : TerrainType.Pavement;
        elevation = terrain === TerrainType.Building ? 1 : 0;
        break;
      case TerrainPreset.Rough:
        terrain =
          ring % 2 === 0 || stripe % 5 === 0
            ? TerrainType.Rough
            : TerrainType.Clear;
        elevation = Math.min(3, Math.floor(ring / 3));
        break;
      case TerrainPreset.Clear:
      default:
        terrain = TerrainType.Clear;
        elevation = 0;
    }

    hexes.set(key, { ...hex, terrain, elevation });
  }

  return { config: { radius }, hexes };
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

/**
 * The grid an encounter is fought on: its loaded board, else its preset. A
 * convoy gets its road over either.
 */
export function createEncounterGrid({
  radius,
  terrain,
  board,
  mission,
}: {
  readonly radius: number;
  readonly terrain?: string | TerrainPreset;
  readonly board?: IImportedBoard | null;
  readonly mission?: EncounterMission;
}): IHexGrid {
  const grid = board
    ? createGridFromHexTerrain(radius, board.hexes)
    : createGridFromTerrainPreset(radius, terrain);
  if (mission?.kind !== 'convoy') return grid;
  const hexes = new Map(grid.hexes);
  const road = convoyRoad(
    mission.attacker,
    radius,
    (hex) => hexes.get(coordToKey(hex))?.elevation,
    convoyDeployRow(mission, radius),
  );
  for (const { hex, elevation } of road) {
    const key = coordToKey(hex);
    const tile = hexes.get(key);
    if (tile) hexes.set(key, { ...tile, terrain: TerrainType.Road, elevation });
  }
  return { ...grid, hexes };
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
 * Give it the battle's own board: a computer unit plans on a copy with the
 * other units marked, which is dropped after its move.
 */
export function applyChangedSessionTerrain(
  grid: IHexGrid | undefined,
  before: Pick<IGameSession, 'currentState'>,
  after: Pick<IGameSession, 'currentState'>,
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
