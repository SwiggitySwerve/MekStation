/**
 * DeploymentZonePreview
 *
 * The map of the battle being set up, as `createEncounterGrid` builds it (the
 * function the battle builds its grid with), with its key. It marks where each
 * side starts: the hexes of the units when told, else their start rows.
 * `BattlefieldPicture` draws the hexes.
 */

import { useCallback, useId, useMemo, useRef, useState } from 'react';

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
import { titleWords } from '@/utils/formatting/titleWords';
import { type PreviewGround } from '@/utils/gameplay/battlefield/previewGround';
import {
  hexesText,
  type IBoardSize,
  sizeOfGrid,
  storedSize,
} from '@/utils/gameplay/boardShape';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { soloHiddenOpening } from '@/utils/gameplay/hiddenInformation';
import { createEncounterGrid } from '@/utils/gameplay/sessionTerrain';

import {
  BattlefieldPicture,
  InspectedHex,
  KeySample,
  useZoneColors,
  type IInspectedHex,
  type SampleSwatch,
} from './BattlefieldPicture';
import { frameOf } from './battlefieldPicture.geometry';
import {
  GROUND_COLORS,
  pictureOf,
  type IKeyEntry,
} from './battlefieldPicture.model';
import { rowHexes, useLaidOutSize } from './battlefieldPicture.starts';
import { edgeName } from './HexMapDisplay/projection';
import { useBoardSize } from './useBoardSize';

// =============================================================================
// Public Props
// =============================================================================

/** Where the units of a battle about `mission` start on a map. */
export type StartsOnMap = (
  grid: IHexGrid,
  mission: EncounterMission | undefined,
) => readonly { readonly side: GameSide; readonly position: IHexCoordinate }[];

export interface DeploymentZonePreviewProps {
  /** The size of the map, and of `board` where one is given. */
  size: IBoardSize;
  /** Terrain preset selected by the user. */
  preset: TerrainPreset;
  /** Another map of that terrain; absent: the usual one. */
  mapNumber?: number;
  /** Shows a button that asks for another map; open ground has only one. */
  onNewMap?: (mapNumber: number) => void;
  disabled?: boolean;
  /** A loaded board file, drawn instead of the preset. */
  board?: IImportedBoard | null;
  /** A finished map, drawn as it is instead of the preset or a board. */
  made?: IHexGrid;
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
  /**
   * Stands between the map and the key; where the key is beside the map, above
   * the key.
   */
  beside?: React.ReactNode;
  /**
   * Where the key is under the map, it opens with a button; `first` puts that
   * right under the map, before `beside`.
   */
  foldKey?: boolean | 'first';
  /** The other side is the enemy of a mission, not another player. */
  enemy?: boolean;
  /**
   * The sandbox's: the reader is the player, and the size is chosen beside
   * the map, so its line says the levels alone.
   */
  sandbox?: boolean;
  /** The map drawn is not yet the one chosen: it is dimmed. */
  stale?: boolean;
  /** What clear ground looks like here; absent: grass. */
  ground?: PreviewGround;
  /** A line under the map about the battle on it. */
  note?: string;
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
  sandbox: boolean,
  enemy: boolean,
  size: IBoardSize,
): Record<'player' | 'opponent', string> {
  const word = exact ? 'Start' : 'Start Row';
  if (sandbox) return { player: `Your ${word}`, opponent: `Enemy ${word}` };
  return compass
    ? {
        player: `${titleWords(edgeName('south', size))} ${word}`,
        opponent: `${titleWords(edgeName('north', size))} ${word}`,
      }
    : {
        player: `Player ${word}`,
        opponent: `${enemy ? 'Enemy' : 'Opponent'} ${word}`,
      };
}

/** A level number in digits smaller than this, in pixels, is not readable. */
const SMALLEST_DIGITS = 8;
/** The size of a level number in the units of the picture. */
const NUMBER_SIZE = 12;

/** What the levels of the map are, after its size. */
function levelRange(levels: readonly { readonly level: number }[]): string {
  const lowest = levels[0]?.level ?? 0;
  const highest = levels.at(-1)?.level ?? 0;
  if (lowest !== highest) return `Levels ${lowest} to ${highest}`;
  return lowest === 0 ? 'All Level 0' : `Level ${lowest}`;
}

/** The entries of one kind of ground: the woods, or the water by depth. */
function familiesOf(entries: readonly IKeyEntry[]): IKeyEntry[][] {
  const families = new Map<string, IKeyEntry[]>();
  for (const entry of entries) {
    const family =
      entry.id === 'ford' || entry.id.startsWith('terrain-water')
        ? 'water'
        : entry.id.endsWith('_woods')
          ? 'woods'
          : entry.id;
    families.set(family, [...(families.get(family) ?? []), entry]);
  }
  return Array.from(families.values());
}

/** One titled part of the key. */
function KeyGroup({
  id,
  title,
  className = '',
  children,
}: {
  id: 'ground' | 'steps' | 'starts';
  title: string;
  className?: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div
      className={`mb-2 @md:mb-3 ${className}`}
      data-testid={`key-group-${id}`}
    >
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
  clear,
}: {
  id: string;
  label: string;
  swatch: SampleSwatch;
  clear: string;
}): React.ReactElement {
  return (
    <li className="flex items-center gap-2" data-testid={`legend-${id}`}>
      <KeySample swatch={swatch} clear={clear} />
      <span className="whitespace-nowrap">{label}</span>
    </li>
  );
}

// =============================================================================
// Component
// =============================================================================

export function DeploymentZonePreview({
  size: givenSize,
  preset,
  mapNumber,
  onNewMap,
  disabled,
  board,
  made,
  startsOn,
  mission: given,
  hiddenInformation,
  serverStarts,
  beside,
  foldKey = false,
  enemy = false,
  sandbox = false,
  stale = false,
  ground = 'grass',
  note,
}: DeploymentZonePreviewProps): React.ReactElement {
  const [keyOpen, setKeyOpen] = useState(false);
  const folded = !!foldKey && !keyOpen;
  // A page may hand over a new object for the same mission at every render.
  const kind = given?.kind;
  const attacker = given?.attacker;
  const mission = useMemo(
    () => (kind && attacker ? { kind, attacker } : undefined),
    [kind, attacker],
  );
  const boardSize = useBoardSize(givenSize);
  const { radius } = boardSize;
  const hiddenRow = soloHiddenOpening(hiddenInformation, radius)?.deployRow;
  // With Hidden Information the exact hexes would tell where the enemy starts.
  const exactStarts = hiddenRow === undefined ? startsOn : undefined;
  // The server builds its grid without the hidden row (matchUnitBootstrap).
  const roadRow = serverStarts ? undefined : hiddenRow;
  // Recompute everything when size, preset or board changes — this guarantees
  // the spec's "preview updates within the same frame" requirement holds.
  const grid = useMemo(
    () =>
      made ??
      createEncounterGrid({
        ...storedSize(boardSize),
        terrain: preset,
        mapNumber,
        board,
        mission,
        deployRow: roadRow,
      }),
    [made, boardSize, preset, mapNumber, board, mission, roadRow],
  );
  const picture = useMemo(() => pictureOf(grid, ground), [grid, ground]);
  const clear = GROUND_COLORS[ground].flat;
  const zones = useMemo(() => {
    const names = startNames(
      !!exactStarts,
      serverStarts === 'compass',
      sandbox,
      enemy,
      sizeOfGrid(grid),
    );
    const starts = exactStarts?.(grid, mission);
    if (!starts && serverStarts === 'none') return undefined;
    const hexesFor = (side: GameSide) => {
      if (starts) return hexesOf(side, starts);
      const row = hiddenRow ?? convoyDeployRow(mission, grid.config.radius);
      const r =
        side === GameSide.Player
          ? (row ?? startRowOf('player', sizeOfGrid(grid)))
          : row === undefined
            ? startRowOf('opponent', sizeOfGrid(grid))
            : -row;
      return rowHexes(grid, r);
    };
    return {
      player: { hexes: hexesFor(GameSide.Player), name: names.player },
      opponent: { hexes: hexesFor(GameSide.Opponent), name: names.opponent },
    };
  }, [exactStarts, grid, mission, serverStarts, hiddenRow, sandbox, enemy]);
  const zoneColors = useZoneColors();
  const [showLevels, setShowLevels] = useState(false);
  const [pointed, setPointed] = useState<{
    on: typeof picture;
    hex: IInspectedHex;
  } | null>(null);
  // The same function for as long as the map is, so that a hover does not
  // draw the memoised picture again.
  const inspect = useCallback(
    (_: unknown, hex: IInspectedHex | null) =>
      setPointed(hex && { on: picture, hex }),
    [picture],
  );
  // A hex of another map, an earlier one too, is not under the pointer.
  const inspected = pointed?.on === picture ? pointed.hex : undefined;
  const mapRef = useRef<HTMLDivElement>(null);
  const size = useLaidOutSize(mapRef);
  const frame = useMemo(() => frameOf(picture.hexes, picture.turn), [picture]);

  const grounds = picture.key.filter((entry) => entry.swatch.kind !== 'edge');
  const steps = picture.key.filter((entry) => entry.swatch.kind === 'edge');
  const flat = picture.levels.every(({ level }) => level === 0);
  /** Pixels for each unit of the picture; undefined until measured. */
  const scale = size?.width
    ? Math.min(size.width / frame.width, size.height / frame.height)
    : undefined;
  const tooSmall = scale !== undefined && NUMBER_SIZE * scale < SMALLEST_DIGITS;
  /** Why the Levels button cannot be used. */
  const noNumbers = flat
    ? 'All Level 0'
    : tooSmall
      ? 'Hexes Too Small for Numbers'
      : undefined;
  const numbered = showLevels && !noNumbers;
  const flatId = useId();
  const smallId = useId();
  const reasonId = flat ? flatId : tooSmall ? smallId : undefined;

  const key = (
    <aside
      className={`text-text-theme-secondary text-xs ${foldKey === 'first' ? '@2xl:order-last' : ''}`}
      data-testid="deployment-zone-legend"
    >
      {foldKey && (
        <Button
          type="button"
          variant="secondary"
          className="mb-2 @2xl:hidden"
          aria-expanded={keyOpen}
          onClick={() => setKeyOpen((open) => !open)}
        >
          Key
        </Button>
      )}
      <p
        className={`text-text-theme-primary mb-1 text-sm font-semibold @md:mb-2 ${foldKey ? 'hidden @2xl:block' : ''}`}
      >
        Key
      </p>
      {/* Starts first at every width. */}
      <div
        className={`${folded ? 'hidden' : 'grid'} grid-cols-1 gap-x-4 @md:grid-cols-2 @2xl:flex @2xl:w-64 @2xl:flex-col`}
      >
        {zones && (
          <KeyGroup id="starts" title="Starts">
            {/* Side by side on a phone, so the steps stay on screen. */}
            <ul className="grid grid-cols-2 gap-x-2 gap-y-1 @md:grid-cols-1">
              {(['player', 'opponent'] as const).map((side) => (
                <KeyLine
                  key={side}
                  id={`zone-${side}`}
                  label={zones[side].name}
                  swatch={{ kind: 'start', ...zoneColors[side] }}
                  clear={clear}
                />
              ))}
            </ul>
            {!exactStarts && (
              <p className="mt-1">
                {hiddenRow === undefined
                  ? 'Units start on or near this row.'
                  : 'Hidden Information starts both sides near the edge.'}
              </p>
            )}
          </KeyGroup>
        )}
        <KeyGroup id="steps" title="Height Steps">
          <ul className="space-y-1">
            {steps.map((entry) => (
              <KeyLine key={entry.id} {...entry} clear={clear} />
            ))}
          </ul>
          {flat ? (
            <p id={flatId}>All Level 0</p>
          ) : (
            <div
              className="mt-1 flex items-center gap-1"
              data-testid="legend-levels"
            >
              <span>Low</span>
              <span className="flex min-w-0 gap-0.5">
                {picture.levels.map(({ level, fill }) => (
                  <span
                    key={level}
                    className={`w-[22px] text-center font-semibold ${level <= -3 ? 'text-white' : 'text-gray-950'}`}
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
        <KeyGroup id="ground" title="Ground" className="@md:col-span-2">
          {/* Down the columns, with the woods and the waters unbroken. */}
          <ul
            className={`columns-2 gap-x-3 @md:columns-3 ${grounds.length > 6 ? '@2xl:columns-2' : '@2xl:columns-1'}`}
          >
            {familiesOf(grounds).map((family) => (
              <li key={family[0]!.id} className="mb-1 break-inside-avoid">
                <ul className="space-y-1">
                  {family.map((entry) => (
                    <KeyLine key={entry.id} {...entry} clear={clear} />
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </KeyGroup>
      </div>
    </aside>
  );

  // Alone or with choices beside it, the map stands in a section that names it.
  const isCard = !!startsOn && !beside;
  const preview = (
    <>
      {isCard && <CardSection title="Deployment Preview" className="mb-1" />}
      {/* The key stands beside the map only where the map stays large. */}
      <div className="grid grid-cols-1 gap-1 @md:gap-4 @2xl:grid-cols-[1fr_auto]">
        <div className="min-w-0" data-testid="map-column">
          {/* The buttons go under the size line where both do not fit. The
              text keeps one width, so a hovered hex never moves them. */}
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {/* The hex under the pointer takes the place of the map's size. */}
            <div className="flex min-h-8 min-w-[9.5rem] flex-1 items-center text-xs @md:min-w-[14.5rem]">
              {inspected ? (
                <p
                  className="text-text-theme-primary line-clamp-2"
                  data-testid="deployment-zone-tooltip"
                >
                  {inspected.words}
                </p>
              ) : (
                <span className="text-text-theme-muted" data-testid="map-size">
                  {sandbox ? (
                    levelRange(picture.levels)
                  ) : (
                    <>
                      {/* A phone has one row for this line and the buttons. */}
                      <span className="hidden @md:inline">{`${boardSize.halfWidth === undefined ? `Radius ${radius}` : hexesText(boardSize)} ·`}</span>{' '}
                      {`${plural(picture.hexes.length, 'Hex', 'Hexes')} · ${levelRange(picture.levels)}`}
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-2">
              <IconButton
                icon="contours"
                label={noNumbers ? `Levels: ${noNumbers}` : 'Levels'}
                aria-pressed={numbered}
                aria-describedby={reasonId}
                disabled={!!noNumbers}
                className={`border-edge-press border disabled:opacity-50 ${pressedTint}`}
                onClick={() => {
                  setShowLevels(!showLevels);
                  // The numbers are read with the key, which a phone folds.
                  if (!showLevels) setKeyOpen(true);
                }}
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
            {/* A flat map says so in the size line; a small one needs words. */}
            {tooSmall && !flat && (
              <p
                id={smallId}
                className="text-text-theme-muted w-full text-right text-xs"
                data-testid="levels-off"
              >
                Hexes Too Small for Numbers
              </p>
            )}
          </div>
          <div className={`relative ${stale ? 'opacity-40' : ''}`} ref={mapRef}>
            <BattlefieldPicture
              picture={picture}
              zones={zones}
              showLevels={numbered}
              smallHexes={scale !== undefined && scale < 1}
              label={startsOn ? 'Deployment zone preview' : 'Map preview'}
              onHoverZone={inspect}
            />
            {inspected && (
              <InspectedHex picture={picture} q={inspected.q} r={inspected.r} />
            )}
          </div>
          {note && (
            <p className="text-text-theme-secondary mt-2 text-xs">{note}</p>
          )}
        </div>

        {beside ? (
          <div className="flex min-w-0 flex-col gap-3 @2xl:w-96">
            {/* The key beside the map holds nothing to tab to, so its order on
                screen can differ there from the order read. */}
            {foldKey === 'first' && key}
            {beside}
            {foldKey !== 'first' && key}
          </div>
        ) : (
          key
        )}
      </div>
    </>
  );
  return isCard ? (
    // No wider than the map at the window's height and the key beside it.
    <div
      className="mx-auto mb-6"
      style={{
        maxWidth: `max(44rem, calc((100dvh - 14rem) * ${(frame.width / frame.height).toFixed(3)} + 22rem))`,
      }}
    >
      <Card data-testid="deployment-zone-preview">
        <div className="@container p-4">{preview}</div>
      </Card>
    </div>
  ) : (
    <div className="@container">{preview}</div>
  );
}
