/**
 * The picture of a map. The fill says the height and a small mark the ground;
 * a line with ticks on the low side marks each step down; fords, ice, the
 * starts of both sides and, when asked for, the level numbers lie on top.
 * It does not respond to clicks and shares no state with the battle map.
 * @spec docs/features/playing-a-battle.md
 */
import { memo, useMemo } from 'react';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { GameSide } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import {
  corner,
  frameOf,
  HEX_SIZE,
  hexPoints,
  lowerThirdPoints,
} from './battlefieldPicture.geometry';
import { StillGround, UNDER_ICE } from './battlefieldPicture.ground';
import {
  FordDots,
  GroundMark,
  StartMark,
  TRENCH_BELOW,
  WorksMark,
} from './battlefieldPicture.marks';
import {
  edgeStep,
  hexName,
  type EdgeStep,
  type IMapPicture,
  type IPictureHex,
  type KeySwatch,
} from './battlefieldPicture.model';
import { useSideLook } from './battleSidesContext';
import { type ISideLook } from './sideLook';
import { tabletopDirectionForEdge } from './tabletop/TabletopTile.model';

export type PictureZone = 'player' | 'opponent';

export interface BattlefieldPictureProps {
  /** `pictureOf` the map; the caller keeps it, so it is worked out once. */
  picture: IMapPicture;
  /** Where each side starts: hexes keyed as `q,r`, and what to call them. */
  zones?: Readonly<
    Record<
      PictureZone,
      { readonly hexes: ReadonlySet<string>; readonly name: string }
    >
  >;
  showLevels?: boolean;
  /** The hexes are laid out small, so the start marks are drawn larger. */
  smallHexes?: boolean;
  /** What the picture is called. */
  label: string;
  /**
   * One of many small pictures: no hex has words or answers the pointer, and
   * the picture is laid out and painted only while in view.
   */
  still?: boolean;
  /** The pointer entered a hex (its side and what it is) or left it. */
  onHoverZone?: (zone: PictureZone | null, hex: IInspectedHex | null) => void;
}

/** The hex under the pointer: its words and where it lies. */
export interface IInspectedHex {
  readonly words: string;
  readonly q: number;
  readonly r: number;
}

/** A thicker line is a harder step, so the three differ without colour too. */
const EDGE_LINES: Readonly<
  Record<EdgeStep, { readonly stroke: string; readonly width: number }>
> = {
  1: { stroke: '#5c4326', width: 1.3 },
  2: { stroke: '#3f2306', width: 3.4 },
  3: { stroke: '#000', width: 5.6 },
};
/** Where along an edge the two ticks of a step leave it. */
const TICKS_AT = [0.3, 0.7] as const;
const TICK_LENGTH = 3.2;
const START_OUTLINE_WIDTH = 2.8;
/** The white under a start outline, which shows as a thin line either side. */
const START_CASING_WIDTH = START_OUTLINE_WIDTH + 2;

/** Magenta: no ground, step or side is drawn in it. */
const INSPECTED = '#d500f9';

const ZONE_COLORS = {
  allied: { outline: 'rgb(59, 130, 246)' },
  opposing: { outline: 'rgb(239, 68, 68)' },
};

/** The colours of each side's start hexes, as the viewer sees the sides. */
export function useZoneColors(): Record<
  PictureZone,
  (typeof ZONE_COLORS)[keyof typeof ZONE_COLORS]
> {
  const colors = (tone: ISideLook['tone']) =>
    tone === 'allied' ? ZONE_COLORS.allied : ZONE_COLORS.opposing;
  return {
    player: colors(useSideLook(GameSide.Player).tone),
    opponent: colors(useSideLook(GameSide.Opponent).tone),
  };
}

export type SampleSwatch =
  | KeySwatch
  | { readonly kind: 'start'; readonly outline: string };

/** The small hex beside a key entry, drawn as the map draws it. */
export function KeySample({
  swatch,
  clear = TERRAIN_COLORS[TerrainType.Clear],
}: {
  swatch: SampleSwatch;
  /** Clear ground, under the sample of a step or a start. */
  clear?: string;
}): React.ReactElement {
  const ground =
    swatch.kind === 'edge' || swatch.kind === 'start' ? clear : swatch.color;
  return (
    <svg
      viewBox="-15 -13.5 30 27"
      className="h-[18px] w-5 shrink-0"
      aria-hidden
    >
      <polygon
        points={hexPoints(0, 0)}
        fill={ground}
        stroke="#6b7280"
        strokeWidth={0.8}
      />
      {swatch.kind === 'iceWater' && (
        <polygon points={lowerThirdPoints(0, 0)} fill={UNDER_ICE} />
      )}
      {swatch.kind === 'start' && (
        <>
          <polygon
            points={hexPoints(0, 0, HEX_SIZE - 1)}
            fill="none"
            stroke="#fff"
            strokeWidth={START_CASING_WIDTH}
          />
          <polygon
            points={hexPoints(0, 0, HEX_SIZE - 1)}
            fill="none"
            stroke={swatch.outline}
            strokeWidth={START_OUTLINE_WIDTH}
          />
          <StartMark x={0} y={0} color={swatch.outline} />
        </>
      )}
      {'mark' in swatch && swatch.mark && (
        <GroundMark mark={swatch.mark} x={0} y={0} under={ground} />
      )}
      {swatch.kind === 'works' && (
        <WorksMark works={swatch.works} x={0} y={0} />
      )}
      {swatch.kind === 'ford' && <FordDots x={0} y={0} />}
      {swatch.kind === 'edge' && (
        <g>
          <line x1={-10} x2={10} y1={-1} y2={-1} {...edgeInk(swatch.step)} />
          {TICKS_AT.map((at) => (
            <line
              key={at}
              x1={-10 + 20 * at}
              x2={-10 + 20 * at}
              y1={-1}
              y2={-1 + EDGE_LINES[swatch.step].width / 2 + TICK_LENGTH}
              stroke={EDGE_LINES[swatch.step].stroke}
              strokeWidth={1}
            />
          ))}
        </g>
      )}
    </svg>
  );
}

/** The line of a step, as SVG attributes. */
const edgeInk = (step: EdgeStep) => ({
  stroke: EDGE_LINES[step].stroke,
  strokeWidth: EDGE_LINES[step].width,
  strokeLinecap: 'round' as const,
});

/**
 * The box of a map, which takes its `aspectRatio` beside it. No taller than
 * the window, so both starts are seen at once; with the key under it, short
 * enough to leave the key in the window too.
 */
export const PICTURE_BOX =
  'bg-surface-raised rounded-tag border-edge-box relative max-h-[max(16rem,calc(100dvh-26rem))] w-full overflow-hidden border @2xl:max-h-[calc(100dvh-14rem)]';

/** Drawn again only when its props change: a hovered hex leaves it alone. */
export const BattlefieldPicture = memo(function BattlefieldPicture({
  picture,
  zones,
  showLevels,
  smallHexes,
  label,
  onHoverZone,
  still,
}: BattlefieldPictureProps): React.ReactElement {
  // An edge moves on one corner a turn.
  const { hexes, turn } = picture;
  const zoneColors = useZoneColors();

  const { placed, viewBox, width, height } = useMemo(
    () => frameOf(hexes, turn),
    [hexes, turn],
  );

  const zoneOf = (hex: IPictureHex): PictureZone | null => {
    const key = `${hex.q},${hex.r}`;
    if (zones?.player.hexes.has(key)) return 'player';
    return zones?.opponent.hexes.has(key) ? 'opponent' : null;
  };
  const words = (hex: IPictureHex, zone: PictureZone | null) => {
    const place = zone && zones ? zones[zone].name : `Hex (${hex.q}, ${hex.r})`;
    return `${hexName(hex)} · Level ${hex.level} · ${place}`;
  };
  /** The edges between a side's start hexes and the rest: closed loops. */
  const outlineOf = (zone: PictureZone) =>
    placed.flatMap(({ hex, x, y }) => {
      if (zoneOf(hex) !== zone) return [];
      const neighbors = hexNeighbors(hex);
      return Array.from({ length: 6 }, (_, edge) => edge)
        .filter(
          (edge) =>
            !zones?.[zone].hexes.has(
              coordToKey(neighbors[tabletopDirectionForEdge(edge)]!),
            ),
        )
        .map((edge) => {
          const from = corner(x, y, HEX_SIZE, edge + turn);
          const to = corner(x, y, HEX_SIZE, edge + turn + 1);
          return (
            <line
              key={`${hex.q},${hex.r},${edge}`}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
            />
          );
        });
    });

  return (
    <div
      className={`${PICTURE_BOX} ${still ? '[content-visibility:auto]' : ''}`}
      data-testid="deployment-zone-svg-container"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <svg
        viewBox={viewBox}
        role="img"
        aria-label={label}
        // A layer of its own: without it, drawing the inspected outline over
        // the map paints every hex again. A still picture has no outline.
        className={`h-full w-full ${still ? '' : 'will-change-transform'}`}
        data-testid="deployment-zone-svg"
      >
        {still ? (
          <StillGround placed={placed} turn={turn} />
        ) : (
          placed.map(({ hex, x, y }) => {
            const key = `${hex.q},${hex.r}`;
            const zone = zoneOf(hex);
            const tooltip = words(hex, zone);
            return (
              <g
                key={key}
                onMouseEnter={() =>
                  onHoverZone?.(zone, { words: tooltip, q: hex.q, r: hex.r })
                }
                onMouseLeave={() => onHoverZone?.(null, null)}
                data-testid={`hex-${hex.q}-${hex.r}`}
                data-terrain={hex.terrain}
              >
                <polygon
                  points={hexPoints(x, y, HEX_SIZE, turn)}
                  fill={hex.fill}
                  stroke="#374151"
                  strokeWidth={0.5}
                >
                  <title>{tooltip}</title>
                </polygon>
                {hex.frozen && hex.depth !== undefined && (
                  <polygon
                    data-testid="ice-water"
                    points={lowerThirdPoints(x, y, turn)}
                    fill={UNDER_ICE}
                    pointerEvents="none"
                  />
                )}
              </g>
            );
          })
        )}
        {/* Over all the hexes, so that no later hex covers a line or a mark. */}
        <g pointerEvents="none">
          {/* Under the steps, so that no start hides one. */}
          {zones &&
            (['player', 'opponent'] as const).map((zone) => (
              <g key={zone} strokeLinecap="round">
                <g
                  data-testid={`start-casing-${zone}`}
                  stroke="#fff"
                  strokeWidth={START_CASING_WIDTH}
                >
                  {outlineOf(zone)}
                </g>
                <g
                  data-testid={`start-outline-${zone}`}
                  stroke={zoneColors[zone].outline}
                  strokeWidth={START_OUTLINE_WIDTH}
                >
                  {outlineOf(zone)}
                </g>
              </g>
            ))}
          {placed.map(({ hex, x, y }) =>
            hex.drops.map((drop, edge) => {
              if (!drop) return null;
              const step = edgeStep(drop);
              const { stroke, width } = EDGE_LINES[step];
              // Inside the higher hex, so a thick line stays on its side.
              const inner = HEX_SIZE - width / 2;
              const from = corner(x, y, inner, edge + turn);
              const to = corner(x, y, inner, edge + turn + 1);
              // Ticks run from the edge into the lower hex.
              const a = corner(x, y, HEX_SIZE, edge + turn);
              const b = corner(x, y, HEX_SIZE, edge + turn + 1);
              const out = corner(0, 0, TICK_LENGTH, edge + turn + 0.5);
              const lower = hexNeighbors(hex)[tabletopDirectionForEdge(edge)]!;
              return (
                <g
                  key={`${hex.q},${hex.r},${edge}`}
                  data-testid={`step-${hex.q},${hex.r}-${lower.q},${lower.r}`}
                >
                  <line
                    data-testid={`edge-${step}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    {...edgeInk(step)}
                  />
                  {TICKS_AT.map((at) => {
                    const tx = a.x + (b.x - a.x) * at;
                    const ty = a.y + (b.y - a.y) * at;
                    return (
                      <line
                        key={at}
                        data-testid="tick"
                        x1={tx}
                        y1={ty}
                        x2={tx + out.x}
                        y2={ty + out.y}
                        stroke={stroke}
                        strokeWidth={1}
                      />
                    );
                  })}
                </g>
              );
            }),
          )}
          {placed.map(
            ({ hex, x, y }) =>
              hex.works && (
                <WorksMark
                  key={`${hex.q},${hex.r}`}
                  works={hex.works}
                  x={x}
                  y={y}
                  aboveTrench={hex.trench}
                />
              ),
          )}
          {/* A numbered hex shows its number, not its ground. */}
          {placed.map(
            ({ hex, x, y }) =>
              hex.mark &&
              !(showLevels && hex.level !== 0) && (
                <GroundMark
                  key={`${hex.q},${hex.r}`}
                  mark={hex.mark}
                  x={x}
                  y={y}
                  level={hex.level}
                  under={hex.fill}
                  aboveTrench={hex.trench}
                />
              ),
          )}
          {placed.map(
            ({ hex, x, y }) =>
              hex.trench && (
                <GroundMark
                  key={`${hex.q},${hex.r}`}
                  mark={TerrainType.Trench}
                  x={x}
                  y={hex.mark || hex.works ? y + TRENCH_BELOW : y}
                />
              ),
          )}
          {placed.map(({ hex, x, y }) => {
            const zone = zoneOf(hex);
            const numbered = showLevels && hex.level !== 0;
            if (!zone && !hex.ford && !numbered) return null;
            return (
              <g key={`${hex.q},${hex.r}`}>
                {zone && (
                  <StartMark
                    data-testid={`start-mark-${zone}`}
                    data-row={hex.r}
                    x={x}
                    y={y}
                    color={zoneColors[zone].outline}
                    large={smallHexes}
                  />
                )}
                {hex.ford && !numbered && <FordDots x={x} y={y} />}
                {numbered && (
                  <text
                    x={x}
                    // Higher in a start hex, clear of its mark.
                    y={zone ? y - 1.5 : y}
                    dy="0.35em"
                    textAnchor="middle"
                    fontSize={12}
                    fontWeight={700}
                    fill="#111827"
                    stroke="#fff"
                    strokeWidth={2.5}
                    paintOrder="stroke"
                  >
                    {hex.level}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
});

/**
 * The outline of the hex under the pointer, on a layer of its own over the
 * picture, so that moving the pointer does not draw the picture again.
 */
export function InspectedHex({
  picture,
  q,
  r,
}: {
  picture: IMapPicture;
  q: number;
  r: number;
}): React.ReactElement {
  const { viewBox } = useMemo(
    () => frameOf(picture.hexes, picture.turn),
    [picture],
  );
  const { x, y } = frameOf([{ q, r }], picture.turn).placed[0]!;
  return (
    // Inside the picture's 1px border, to lie exactly on its hexes.
    <svg
      viewBox={viewBox}
      className="pointer-events-none absolute top-px left-px h-[calc(100%-2px)] w-[calc(100%-2px)]"
      aria-hidden
    >
      <polygon
        points={hexPoints(x, y, HEX_SIZE, picture.turn)}
        fill="none"
        stroke="#fff"
        strokeWidth={5.5}
      />
      <polygon
        data-testid="inspected-outline"
        points={hexPoints(x, y, HEX_SIZE, picture.turn)}
        fill="none"
        stroke={INSPECTED}
        strokeWidth={3}
      />
    </svg>
  );
}
