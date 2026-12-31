/**
 * DeploymentZonePreview
 *
 * The map of the battle being set up, as `createEncounterGrid` builds it (the
 * function the battle builds its grid with), with its key. It marks where each
 * side starts: the hexes of the units when told, else their start rows.
 * `BattlefieldPicture` draws the hexes.
 */

import { useCallback, useMemo, useState } from 'react';

import type { EncounterMission } from '@/types/scenario/BattleMission';

import {
  Button,
  Card,
  CardSection,
  IconButton,
  pressedTint,
} from '@/components/ui';
import {
  TerrainPreset,
  type IImportedBoard,
  type IMapConfiguration,
} from '@/types/encounter';
import { GameSide, type IHexCoordinate, type IHexGrid } from '@/types/gameplay';
import { newMapNumber } from '@/types/gameplay/BattleLimits';
import { plural } from '@/utils/formatting/plural';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import {
  BattlefieldPicture,
  KeySample,
  useZoneColors,
  type SampleSwatch,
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
  /**
   * The server opens this battle: its road keeps the usual row. `sides` names
   * the start rows by side, `compass` by their place while no side is taken,
   * and `none` marks none, as more than two sides start on a ring.
   */
  serverStarts?: 'sides' | 'compass' | 'none';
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

/** What the two starts are called. */
function startNames(
  exact: boolean,
  compass: boolean,
): Record<'player' | 'opponent', string> {
  const word = exact ? 'Start' : 'Start Row';
  return compass
    ? { player: `South ${word}`, opponent: `North ${word}` }
    : { player: `Player ${word}`, opponent: `Opponent ${word}` };
}

/** One titled part of the key. */
function KeyGroup({
  id,
  title,
  children,
}: {
  id: 'ground' | 'steps' | 'starts';
  title: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="mb-3 break-inside-avoid" data-testid={`key-group-${id}`}>
      <p className="text-text-theme-primary mb-1 font-semibold">{title}</p>
      {children}
    </div>
  );
}

/** One line of the key: the sample and its words. */
function KeyLine({
  id,
  label,
  swatch,
}: {
  id: string;
  label: string;
  swatch: SampleSwatch;
}): React.ReactElement {
  return (
    <li className="flex items-center gap-2" data-testid={`legend-${id}`}>
      <KeySample swatch={swatch} />
      <span>{label}</span>
    </li>
  );
}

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
  serverStarts,
}: DeploymentZonePreviewProps): React.ReactElement {
  // A page may hand over a new object for the same mission at every render.
  const kind = given?.kind;
  const attacker = given?.attacker;
  const mission = useMemo(
    () => (kind && attacker ? { kind, attacker } : undefined),
    [kind, attacker],
  );
  const hiddenRow = soloHiddenOpening(hiddenInformation, radius)?.deployRow;
  // The server builds its grid without the hidden row (matchUnitBootstrap).
  const roadRow = serverStarts ? undefined : hiddenRow;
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
        deployRow: roadRow,
      }),
    [radius, preset, mapNumber, board, mission, roadRow],
  );
  const picture = useMemo(() => pictureOf(grid), [grid]);
  const zones = useMemo(() => {
    const names = startNames(!!startsOn, serverStarts === 'compass');
    const starts = startsOn?.(grid, mission);
    if (!starts && serverStarts === 'none') return undefined;
    const hexesFor = (side: GameSide) => {
      if (starts) return hexesOf(side, starts);
      const row = hiddenRow ?? convoyDeployRow(mission, grid.config.radius);
      const r =
        side === GameSide.Player
          ? (row ?? startRowOf('player', grid.config.radius))
          : row === undefined
            ? startRowOf('opponent', grid.config.radius)
            : -row;
      return new Set(
        Array.from(grid.hexes.values())
          .filter((hex) => hex.coord.r === r)
          .map((hex) => coordToKey(hex.coord)),
      );
    };
    return {
      player: { hexes: hexesFor(GameSide.Player), name: names.player },
      opponent: { hexes: hexesFor(GameSide.Opponent), name: names.opponent },
    };
  }, [startsOn, grid, mission, serverStarts, hiddenRow]);
  const zoneColors = useZoneColors();
  const [showLevels, setShowLevels] = useState(false);
  /** The words of the hex under the pointer. */
  const [inspected, setInspected] = useState<string | null>(null);
  // One function for good, so the memoised picture is not drawn again.
  const inspect = useCallback(
    (_: unknown, hex: string | null) => setInspected(hex),
    [],
  );

  const grounds = picture.key.filter((entry) => entry.swatch.kind !== 'edge');
  const steps = picture.key.filter((entry) => entry.swatch.kind === 'edge');
  const flat = picture.levels.every(({ level }) => level === 0);

  const preview = (
    <>
      {/* Alone, the map stands in a section that already names it. */}
      {startsOn && <CardSection title="Deployment Preview" className="mb-1" />}
      <div className="mb-2 flex items-center justify-between gap-2">
        {/* The hex under the pointer takes the place of the map's size. */}
        <div className="flex min-h-8 min-w-0 flex-1 items-center text-xs">
          {inspected ? (
            <p
              className="text-text-theme-primary line-clamp-2"
              data-testid="deployment-zone-tooltip"
            >
              {inspected}
            </p>
          ) : (
            <span className="text-text-theme-muted">
              Radius {radius} · {plural(picture.hexes.length, 'Hex', 'Hexes')}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <IconButton
            icon="contours"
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

      {/* The key stands beside the map only where the map stays large. */}
      <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <BattlefieldPicture
            picture={picture}
            zones={zones}
            showLevels={showLevels}
            label={startsOn ? 'Deployment zone preview' : 'Map preview'}
            onHoverZone={inspect}
          />
        </div>

        <aside
          className="text-text-theme-secondary text-xs"
          data-testid="deployment-zone-legend"
        >
          <p className="text-text-theme-primary mb-2 text-sm font-semibold">
            Key
          </p>
          <div className="columns-2 gap-x-3 @lg:columns-3 @2xl:columns-1">
            <KeyGroup id="ground" title="Ground">
              <ul className="space-y-1">
                {grounds.map((entry) => (
                  <KeyLine key={entry.id} {...entry} />
                ))}
              </ul>
            </KeyGroup>
            <KeyGroup id="steps" title="Height Steps">
              <ul className="space-y-1">
                {steps.map((entry) => (
                  <KeyLine key={entry.id} {...entry} />
                ))}
              </ul>
              {flat ? (
                <p>All Level 0</p>
              ) : (
                <div
                  className="mt-1 flex items-center gap-1"
                  data-testid="legend-levels"
                >
                  <span>Low</span>
                  <span className="flex min-w-0">
                    {picture.levels.map(({ level, fill }) => (
                      <span
                        key={level}
                        className={`w-4 text-center font-semibold text-gray-950`}
                        style={{ backgroundColor: fill }}
                      >
                        {level}
                      </span>
                    ))}
                  </span>
                  <span>High</span>
                </div>
              )}
            </KeyGroup>
            {zones && (
              <KeyGroup id="starts" title="Starts">
                <ul className="space-y-1">
                  {(['player', 'opponent'] as const).map((side) => (
                    <KeyLine
                      key={side}
                      id={`zone-${side}`}
                      label={zones[side].name}
                      swatch={{ kind: 'start', ...zoneColors[side] }}
                    />
                  ))}
                </ul>
              </KeyGroup>
            )}
          </div>
        </aside>
      </div>
    </>
  );
  return startsOn ? (
    <Card className="mb-6" data-testid="deployment-zone-preview">
      <div className="@container p-4">{preview}</div>
    </Card>
  ) : (
    <div className="@container">{preview}</div>
  );
}
