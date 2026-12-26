/**
 * DeploymentZonePreview
 *
 * Non-interactive hex grid preview for the pre-battle setup screen. Colors
 * each hex with the terrain `createEncounterGrid` gives it (the function the
 * battle builds its grid with), and marks, when told where units start, the
 * hexes of each side (Player blue, Opponent red).
 *
 * The preview is intentionally simple: it does not load tokens, its map does
 * not respond to clicks, and it uses a self-contained SVG so it can sit
 * beside the main `HexMapDisplay` without sharing interactive state.
 */

import { useMemo, useState } from 'react';

import type { EncounterMission } from '@/types/scenario/BattleMission';

import { Button, Card } from '@/components/ui';
import { hexToPixel as layoutHexToPixel } from '@/constants/hexMap';
import { TERRAIN_COLORS } from '@/constants/terrain';
import {
  TerrainPreset,
  type IImportedBoard,
  type IMapConfiguration,
} from '@/types/encounter';
import { GameSide, type IHexCoordinate, type IHexGrid } from '@/types/gameplay';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { plural } from '@/utils/formatting/plural';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';
import { getPrimaryTerrainFeatureFromTerrainTag } from '@/utils/gameplay/terrainMovementCost';

// =============================================================================
// Public Props
// =============================================================================

/** Where the units of a battle about `mission` start on a map. */
export type StartsOnMap = (
  grid: IHexGrid,
  mission: EncounterMission | undefined,
) => readonly { readonly side: GameSide; readonly position: IHexCoordinate }[];

export interface DeploymentZonePreviewProps {
  /** Map radius in hexes (5/8/12/17 per `MAP_RADIUS_OPTIONS`). */
  radius: number;
  /** Terrain preset selected by the user. */
  preset: TerrainPreset;
  /** Another map of that terrain; absent: the usual one. */
  mapNumber?: number;
  /** Shows a button that asks for another map; open ground has only one. */
  onNewMap?: (mapNumber: number) => void;
  disabled?: boolean;
  /** A loaded board file, drawn instead of the preset. */
  board?: IImportedBoard | null;
  /** Absent: the map only. Another function draws the start hexes again. */
  startsOn?: StartsOnMap;
  /** What the battle is about; a convoy has a road and its own start rows. */
  mission?: EncounterMission;
  /** With it the sides may start on another row, and a convoy's road with them. */
  hiddenInformation?: IMapConfiguration['hiddenInformation'];
}

// =============================================================================
// Constants
// =============================================================================

/** Pixel size for the preview hexes (smaller than the main map). */
const HEX_SIZE = 14;

/** Player overlay color (blue) per spec § Zone Overlay. */
const PLAYER_OVERLAY = 'rgba(59, 130, 246, 0.35)';
/** Opponent overlay color (red) per spec § Zone Overlay. */
const OPPONENT_OVERLAY = 'rgba(239, 68, 68, 0.35)';
/** Solid zone outlines, so a zone stays visible over dark terrain. */
const PLAYER_OUTLINE = 'rgb(59, 130, 246)';
const OPPONENT_OUTLINE = 'rgb(239, 68, 68)';

// =============================================================================
// Helpers
// =============================================================================

/** Generate the SVG `points` attribute for a flat-top hexagon. */
function hexPolygonPoints(cx: number, cy: number): string {
  const points: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angleRad = (Math.PI / 180) * (60 * i);
    const x = cx + HEX_SIZE * Math.cos(angleRad);
    const y = cy + HEX_SIZE * Math.sin(angleRad);
    points.push(`${x.toFixed(2)},${y.toFixed(2)}`);
  }
  return points.join(' ');
}

/** The hexes of one side, keyed like the hexes below. */
const hexesOf = (side: GameSide, starts: ReturnType<StartsOnMap>) =>
  new Set(
    starts
      .filter((unit) => unit.side === side)
      .map(({ position }) => coordToKey(position)),
  );

// =============================================================================
// Component
// =============================================================================

export function DeploymentZonePreview({
  radius,
  preset,
  mapNumber,
  onNewMap,
  disabled,
  board,
  startsOn,
  mission: given,
  hiddenInformation,
}: DeploymentZonePreviewProps): React.ReactElement {
  // A page may hand over a new object for the same mission at every render.
  const kind = given?.kind;
  const attacker = given?.attacker;
  const mission = useMemo(
    () => (kind && attacker ? { kind, attacker } : undefined),
    [kind, attacker],
  );
  // Recompute everything when radius, preset or board changes — this guarantees
  // the spec's "preview updates within the same frame" requirement holds.
  const grid = useMemo(
    () =>
      createEncounterGrid({
        radius,
        terrain: preset,
        mapNumber,
        board,
        mission,
        deployRow: soloHiddenOpening(hiddenInformation, radius)?.deployRow,
      }),
    [radius, preset, mapNumber, board, mission, hiddenInformation],
  );
  const hexes = useMemo(
    () =>
      // A hex of a board can stack terrain; draw the topmost.
      Array.from(grid.hexes.values(), (hex) => ({
        ...hex.coord,
        terrain:
          getPrimaryTerrainFeatureFromTerrainTag(hex.terrain)?.type ??
          TerrainType.Clear,
      })),
    [grid],
  );
  const zones = useMemo(() => {
    const starts = startsOn?.(grid, mission);
    return (
      starts && {
        player: hexesOf(GameSide.Player, starts),
        opponent: hexesOf(GameSide.Opponent, starts),
      }
    );
  }, [startsOn, grid, mission]);
  // Terrain types on this map, in `TerrainType` declaration order.
  const terrains = useMemo(() => {
    const present = new Set(hexes.map((hex) => hex.terrain));
    return Object.values(TerrainType).filter((type) => present.has(type));
  }, [hexes]);

  const [hoveredZone, setHoveredZone] = useState<'player' | 'opponent' | null>(
    null,
  );

  // Compute viewport bounds to frame the entire grid with padding.
  const { viewBox, width, height } = useMemo(() => {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const hex of hexes) {
      const { x, y } = layoutHexToPixel(hex.q, hex.r, HEX_SIZE);
      minX = Math.min(minX, x - HEX_SIZE);
      minY = Math.min(minY, y - HEX_SIZE);
      maxX = Math.max(maxX, x + HEX_SIZE);
      maxY = Math.max(maxY, y + HEX_SIZE);
    }
    const padding = HEX_SIZE;
    const w = maxX - minX + padding * 2;
    const h = maxY - minY + padding * 2;
    return {
      viewBox: `${minX - padding} ${minY - padding} ${w} ${h}`,
      width: w,
      height: h,
    };
  }, [hexes]);

  const playerHexCount = zones?.player.size ?? 0;
  const opponentHexCount = zones?.opponent.size ?? 0;

  // Build the legend list: each terrain type present on the map, then the
  // deployment zones.
  const legendEntries = useMemo(() => {
    const entries = terrains.map((terrain) => ({
      label: prettyTerrainLabel(terrain),
      color: TERRAIN_COLORS[terrain],
      key: `terrain-${terrain}`,
    }));
    if (!zones) return entries;
    entries.push(
      {
        label: 'Player Deployment',
        color: PLAYER_OVERLAY,
        key: 'zone-player',
      },
      {
        label: 'Opponent Deployment',
        color: OPPONENT_OVERLAY,
        key: 'zone-opponent',
      },
    );
    return entries;
  }, [terrains, zones]);

  const preview = (
    <>
      <div className="mb-3 flex items-center justify-between gap-2">
        {/* Alone, the map stands in a section that already names it. */}
        {zones && (
          <h3 className="text-text-theme-secondary text-sm font-medium">
            Deployment Preview
          </h3>
        )}
        <span className="text-text-theme-muted text-xs">
          Radius {radius} · {plural(hexes.length, 'hex', 'hexes')}
        </span>
        {onNewMap && !board && preset !== TerrainPreset.Clear && (
          <Button
            type="button"
            variant="secondary"
            className="shrink-0 whitespace-nowrap"
            disabled={disabled}
            onClick={() => onNewMap(newMapNumber())}
          >
            New Map
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-[1fr_auto]">
        <div
          className="bg-surface-raised relative w-full overflow-hidden rounded border border-gray-700"
          data-testid="deployment-zone-svg-container"
          style={{ aspectRatio: `${width} / ${height}` }}
        >
          <svg
            viewBox={viewBox}
            role="img"
            aria-label={zones ? 'Deployment zone preview' : 'Map preview'}
            className="h-full w-full"
            data-testid="deployment-zone-svg"
          >
            {hexes.map((hex) => {
              const { x, y } = layoutHexToPixel(hex.q, hex.r, HEX_SIZE);
              const key = `${hex.q},${hex.r}`;
              const inPlayerZone = !!zones?.player.has(key);
              const inOpponentZone = !!zones?.opponent.has(key);
              const overlayColor = inPlayerZone
                ? PLAYER_OVERLAY
                : inOpponentZone
                  ? OPPONENT_OVERLAY
                  : null;
              const zoneText = inPlayerZone
                ? `Player deployment (${plural(playerHexCount, 'hex', 'hexes')})`
                : inOpponentZone
                  ? `Opponent deployment (${plural(opponentHexCount, 'hex', 'hexes')})`
                  : `Hex (${hex.q}, ${hex.r})`;
              const tooltip = `${prettyTerrainLabel(hex.terrain)} · ${zoneText}`;

              return (
                <g
                  key={key}
                  onMouseEnter={() =>
                    setHoveredZone(
                      inPlayerZone
                        ? 'player'
                        : inOpponentZone
                          ? 'opponent'
                          : null,
                    )
                  }
                  onMouseLeave={() => setHoveredZone(null)}
                  data-testid={`hex-${hex.q}-${hex.r}`}
                  data-terrain={hex.terrain}
                >
                  <polygon
                    points={hexPolygonPoints(x, y)}
                    fill={TERRAIN_COLORS[hex.terrain]}
                    stroke="#374151"
                    strokeWidth={0.5}
                  >
                    <title>{tooltip}</title>
                  </polygon>
                  {overlayColor && (
                    <polygon
                      points={hexPolygonPoints(x, y)}
                      fill={overlayColor}
                      stroke={inPlayerZone ? PLAYER_OUTLINE : OPPONENT_OUTLINE}
                      strokeWidth={1}
                      pointerEvents="none"
                    />
                  )}
                </g>
              );
            })}
          </svg>
        </div>

        <aside
          className="text-text-theme-secondary text-xs"
          data-testid="deployment-zone-legend"
        >
          <p className="text-text-theme-muted mb-2 font-medium uppercase">
            Legend
          </p>
          <ul className="space-y-1">
            {legendEntries.map((entry) => (
              <li
                key={entry.key}
                className="flex items-center gap-2"
                data-testid={`legend-${entry.key}`}
              >
                <span
                  className="inline-block h-3 w-3 rounded-sm border border-gray-600"
                  style={{ backgroundColor: entry.color }}
                />
                <span>{entry.label}</span>
              </li>
            ))}
          </ul>
          {hoveredZone && (
            <p
              className="mt-3 rounded border border-gray-700 bg-gray-800 p-2"
              data-testid="deployment-zone-tooltip"
            >
              {hoveredZone === 'player'
                ? `Player deployment · ${plural(playerHexCount, 'hex', 'hexes')}`
                : `Opponent deployment · ${plural(opponentHexCount, 'hex', 'hexes')}`}
            </p>
          )}
        </aside>
      </div>
    </>
  );
  return zones ? (
    <Card className="mb-6" data-testid="deployment-zone-preview">
      <div className="p-4">{preview}</div>
    </Card>
  ) : (
    <div>{preview}</div>
  );
}

/**
 * Convert a `TerrainType` to a human-readable legend label.
 */
function prettyTerrainLabel(terrain: TerrainType): string {
  switch (terrain) {
    case TerrainType.Clear:
      return 'Clear';
    case TerrainType.LightWoods:
      return 'Light Woods';
    case TerrainType.HeavyWoods:
      return 'Heavy Woods';
    case TerrainType.Building:
      return 'Urban / Buildings';
    case TerrainType.Rough:
      return 'Rough';
    case TerrainType.Road:
      return 'Road';
    case TerrainType.Pavement:
      return 'Pavement';
    default:
      return terrain
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
