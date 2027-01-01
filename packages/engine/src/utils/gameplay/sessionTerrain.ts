import type { IBattlefieldRecipe } from '@/types/battlefield/Battlefield';
import type { IImportedBoard } from '@/types/encounter';
import type {
  IGameCreatedPayload,
  IGameSession,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { TerrainPreset } from '@/types/encounter';
import { GameEventType } from '@/types/gameplay';
import {
  TerrainType,
  type IHexTerrain,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';

import { hasConvoyRoad } from './battlefield/convoyWay';
import { rowOfSide, startRowsOf } from './battlefield/crossing';
import { prepareBattlefield } from './battlefield/prepare';
import { boardOfBattle, hexagonOf, type IBoardSize } from './boardShape';
import { convoyDeployRow, convoyRoad } from './convoy/convoy';
import { createHexGrid } from './hexGrid';
import { coordToKey } from './hexMath';
import { assertMissionFits } from './objectives/missionCondition';
import { presetGround } from './presetGround';
import {
  hasFeatureMetadata,
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from './terrainEncoding';
import { applyTerrainOverridesToGrid } from './terrainState';

/** A hexagon of plain ground. */
export function createMinimalGrid(radius: number): IHexGrid {
  return createHexGrid({ radius });
}

/**
 * The hexagon of a preset, the same for each radius and map number. Only a new
 * battle and its preview call this; a battle that has opened reads its record.
 */
export function createGridFromTerrainPreset(
  radius: number,
  preset: string | TerrainPreset | undefined,
  mapNumber?: number,
): IHexGrid {
  const grid = createMinimalGrid(radius);
  const ground = presetGround(
    [...grid.hexes.values()],
    radius,
    preset,
    mapNumber,
  );
  if (!ground) return grid;
  return {
    ...grid,
    hexes: new Map(
      Array.from(grid.hexes, ([key, hex]) => [
        key,
        { ...hex, ...ground.get(key) },
      ]),
    ),
  };
}

/** `createGridWithTerrain` for a place that knows no board but the hexagon. */
export const createGridFromHexTerrain = (
  radius: number,
  terrain: readonly IHexTerrain[],
): IHexGrid => createGridWithTerrain(hexagonOf(radius), terrain);

/**
 * The board a battle recorded, as it was when the battle opened. A battle that
 * is restored and every detached projection rebuild it here.
 */
export const openingGrid = ({
  config,
  hexTerrain,
}: Pick<IGameCreatedPayload, 'config' | 'hexTerrain'>): IHexGrid =>
  createGridWithTerrain(boardOfBattle(config), hexTerrain ?? []);

/** Plain ground of this size with the tiles laid on it. Tiles off it are left out. */
export function createGridWithTerrain(
  size: IBoardSize,
  terrain: readonly IHexTerrain[],
): IHexGrid {
  const grid = createHexGrid(size);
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

/** What `createEncounterGrid` makes a grid from. */
type EncounterGridSource = {
  readonly radius: number;
  /** Hexes from the middle to a side; absent for a hexagon. */
  readonly halfWidth?: number;
  readonly terrain?: string | TerrainPreset;
  readonly mapNumber?: number;
  readonly board?: IImportedBoard | null;
  readonly mission?: EncounterMission;
} & (
  | {
      readonly recipe: IBattlefieldRecipe;
      /**
       * The row the sides start on where the battle records one, said even when
       * it does not: a generated map is made for it.
       */
      readonly deployRow: number | undefined;
    }
  | {
      readonly recipe?: undefined;
      /** The row the sides start on, where the battle does not use the usual one. */
      readonly deployRow?: number;
    }
);

/**
 * The grid an encounter is fought on: its loaded board, else the generated map
 * of its recipe, else its preset. A generated map is made with the convoy's
 * road, and a board that has that road already keeps it. Any other board or
 * preset has the road laid over it. A rectangle is a loaded board or plain
 * ground: a preset, a generated map or a convoy on one is refused.
 */
export function createEncounterGrid({
  radius,
  halfWidth,
  terrain,
  mapNumber,
  board,
  recipe,
  mission,
  deployRow = convoyDeployRow(mission, radius),
}: EncounterGridSource): IHexGrid {
  if (board && board.halfWidth !== halfWidth)
    throw new Error('The board has another shape than the map of the battle.');
  if (halfWidth !== undefined) {
    const size = { radius, halfWidth };
    assertMissionFits(mission, size);
    if (!board && (recipe || (terrain && terrain !== TerrainPreset.Clear)))
      throw new Error('This terrain needs a hexagonal map.');
    return createGridWithTerrain(size, board?.hexes ?? []);
  }
  if (recipe && !board) {
    const { hexes } = prepareBattlefield(
      { kind: 'generated', recipe },
      { radius, mission, rows: startRowsOf(hexagonOf(radius), deployRow) },
    );
    return createGridFromHexTerrain(radius, hexes);
  }
  const grid = board
    ? createGridFromHexTerrain(radius, board.hexes)
    : createGridFromTerrainPreset(radius, terrain, mapNumber);
  if (mission?.kind !== 'convoy') return grid;
  // A stored map of a generated convoy has its road.
  const rows = startRowsOf(hexagonOf(radius), deployRow);
  if (
    board &&
    hasConvoyRoad(
      hexTerrainFromGrid(grid),
      radius,
      rowOfSide(rows, mission.attacker),
    )
  )
    return grid;
  const hexes = new Map(grid.hexes);
  const road = convoyRoad(
    mission.attacker,
    radius,
    (hex) => hexes.get(coordToKey(hex))?.elevation,
    deployRow,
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
    openingGrid({
      config: session.config,
      hexTerrain: initialSessionTerrain(session),
    }),
    session.currentState.terrainOverrides,
  );
}

/**
 * A detached board can be recovered only when the session recorded terrain or
 * the half width of a rectangle, whose plain ground is recorded without terrain.
 * Older boardless callers keep their limited forecast. Fogged matches must
 * still supply the authoritative grid before visibility can be established.
 */
export function recordedSessionGrid(session: ICombatLog): IHexGrid | undefined {
  if (!session.config) return undefined;
  const { radius, halfWidth } = boardOfBattle(session.config);
  if (session.config.fogOfWar || !Number.isSafeInteger(radius) || radius < 0) {
    return undefined;
  }
  if (
    halfWidth === undefined &&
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
