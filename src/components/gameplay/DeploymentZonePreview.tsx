/**
 * DeploymentZonePreview
 *
 * The map of the battle being set up, as `createEncounterGrid` builds it (the
 * function the battle builds its grid with), with its key. When told where
 * units start, it marks the hexes of each side using the same perspective as
 * the map. `BattlefieldPicture` draws the hexes.
 */

import { useMemo, useState } from 'react';

import type { EncounterMission } from '@/types/scenario/BattleMission';

import { Button, Card, IconButton, pressedTint } from '@/components/ui';
import {
  TerrainPreset,
  type IImportedBoard,
  type IMapConfiguration,
} from '@/types/encounter';
import { GameSide, type IHexCoordinate, type IHexGrid } from '@/types/gameplay';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { plural } from '@/utils/formatting/plural';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import {
  BattlefieldPicture,
  KeySample,
  useZoneColors,
} from './BattlefieldPicture';
import { pictureOf } from './battlefieldPicture.model';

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
// Helpers
// =============================================================================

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
  const picture = useMemo(() => pictureOf(grid), [grid]);
  const zones = useMemo(() => {
    const starts = startsOn?.(grid, mission);
    return (
      starts && {
        player: hexesOf(GameSide.Player, starts),
        opponent: hexesOf(GameSide.Opponent, starts),
      }
    );
  }, [startsOn, grid, mission]);
  const zoneColors = useZoneColors();
  const [showLevels, setShowLevels] = useState(false);
  /** The words of the hex under the pointer. */
  const [inspected, setInspected] = useState<string | null>(null);

  const preview = (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          {/* Alone, the map stands in a section that already names it. */}
          {zones && (
            <h3 className="text-text-theme-secondary text-sm font-normal">
              Deployment Preview
            </h3>
          )}
          <span className="text-text-theme-muted text-xs">
            Radius {radius} · {plural(picture.hexes.length, 'hex', 'hexes')}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <IconButton
            icon="layers"
            label="Levels"
            aria-pressed={showLevels}
            className={`border-edge-press border ${pressedTint}`}
            onClick={() => setShowLevels((shown) => !shown)}
          />
          {onNewMap && !board && preset !== TerrainPreset.Clear && (
            <Button
              type="button"
              variant="secondary"
              className="whitespace-nowrap"
              disabled={disabled}
              onClick={() => onNewMap(newMapNumber())}
            >
              New Map
            </Button>
          )}
        </div>
      </div>
      {/* The line keeps its height, so the map stays put under the finger. */}
      <div className="mb-2 min-h-8 text-xs @md:min-h-4">
        {inspected && (
          <p
            className="text-text-theme-primary"
            data-testid="deployment-zone-tooltip"
          >
            {inspected}
          </p>
        )}
      </div>

      {/* The key stands beside the map only where the map stays large. */}
      <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-[1fr_auto]">
        <div className="min-w-0 space-y-2">
          <BattlefieldPicture
            grid={grid}
            zones={zones}
            showLevels={showLevels}
            label={zones ? 'Deployment zone preview' : 'Map preview'}
            onHoverZone={(_, hex) => setInspected(hex)}
          />
          {showLevels && (
            <div
              className="text-text-theme-secondary flex flex-wrap items-center gap-1 text-xs"
              data-testid="legend-levels"
            >
              <span className="mr-1">Levels</span>
              {picture.levels.map(({ level, fill }) => (
                <span
                  key={level}
                  className="rounded-tag border-edge-box inline-flex h-6 min-w-6 items-center justify-center border px-1 font-semibold text-gray-900"
                  style={{ backgroundColor: fill }}
                >
                  {level}
                </span>
              ))}
            </div>
          )}
        </div>

        <aside
          className="text-text-theme-secondary text-xs"
          data-testid="deployment-zone-legend"
        >
          <p className="text-text-theme-muted mb-2 font-normal uppercase">
            Legend
          </p>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-1 @lg:grid-cols-3 @2xl:grid-cols-1">
            {picture.key.map((entry) => (
              <li
                key={entry.id}
                className="flex items-center gap-2"
                data-testid={`legend-${entry.id}`}
              >
                <KeySample swatch={entry.swatch} />
                <span>{entry.label}</span>
              </li>
            ))}
            {zones &&
              (['player', 'opponent'] as const).map((side) => (
                <li
                  key={side}
                  className="flex items-center gap-2"
                  data-testid={`legend-zone-${side}`}
                >
                  <span
                    className="rounded-tag inline-block h-4 w-4 shrink-0 border"
                    style={{
                      backgroundColor: zoneColors[side].overlay,
                      borderColor: zoneColors[side].outline,
                    }}
                  />
                  <span>
                    {side === 'player' ? 'Player' : 'Opponent'} Deployment
                  </span>
                </li>
              ))}
          </ul>
        </aside>
      </div>
    </>
  );
  return zones ? (
    <Card className="mb-6" data-testid="deployment-zone-preview">
      <div className="@container p-4">{preview}</div>
    </Card>
  ) : (
    <div className="@container">{preview}</div>
  );
}
