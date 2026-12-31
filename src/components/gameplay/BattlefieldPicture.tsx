/**
 * The picture of a map: shaded hexes, a line on each step down, fords, ice,
 * the start hexes of both sides and, when asked for, the level of each hex.
 * It does not respond to clicks and shares no state with the battle map.
 * @spec docs/features/playing-a-battle.md
 */
import { useMemo } from 'react';

import { hexToPixel } from '@/constants/hexMap';
import { GameSide, type IHexGrid } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';

import {
  edgeStep,
  hexName,
  pictureOf,
  type EdgeStep,
  type IPictureHex,
  type KeySwatch,
} from './battlefieldPicture.model';
import { useSideLook } from './battleSidesContext';
import { type ISideLook } from './sideLook';

export type PictureZone = 'player' | 'opponent';

export interface BattlefieldPictureProps {
  grid: IHexGrid;
  /** The start hexes of each side, keyed as `q,r`. */
  zones?: Readonly<Record<PictureZone, ReadonlySet<string>>>;
  showLevels?: boolean;
  /** What the picture is called. */
  label: string;
  /** The pointer entered a hex (its side and its words) or left it. */
  onHoverZone?: (zone: PictureZone | null, hex: string | null) => void;
}

/** Pixel size for the preview hexes (smaller than the main map). */
const HEX_SIZE = 14;

/** A thicker line is a harder step, so the three differ without colour too. */
const EDGE_LINES: Readonly<
  Record<EdgeStep, { readonly stroke: string; readonly width: number }>
> = {
  1: { stroke: '#5c3a17', width: 1.3 },
  2: { stroke: '#4a2a0c', width: 3 },
  3: { stroke: '#120901', width: 4.6 },
};

/** White dots round the middle of a ford, clear of the level number. */
const FORD_DOTS = [
  [-8, 3],
  [8, 3],
  [0, -8.5],
] as const;
const FORD_DOT_EDGE = '#1e3a5f';
const ICE_EDGE = '#1d4ed8';

const ZONE_COLORS = {
  allied: { overlay: 'rgba(59, 130, 246, 0.35)', outline: 'rgb(59, 130, 246)' },
  opposing: { overlay: 'rgba(239, 68, 68, 0.35)', outline: 'rgb(239, 68, 68)' },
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

/** Corner `index` of a flat-top hex, counted clockwise from the right. */
function corner(cx: number, cy: number, size: number, index: number) {
  const angle = (Math.PI / 3) * index;
  return {
    x: cx + size * Math.cos(angle),
    y: cy + size * Math.sin(angle),
  };
}

/** The SVG `points` of a flat-top hexagon. */
function hexPoints(cx: number, cy: number, size = HEX_SIZE): string {
  return Array.from({ length: 6 }, (_, index) => {
    const { x, y } = corner(cx, cy, size, index);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
}

/** The small sample beside a key entry, drawn as the map draws it. */
export function KeySample({
  swatch,
}: {
  swatch: KeySwatch;
}): React.ReactElement {
  return (
    <svg viewBox="-10 -10 20 20" className="h-4 w-4 shrink-0" aria-hidden>
      <rect
        x={-9}
        y={-9}
        width={18}
        height={18}
        rx={3}
        fill={swatch.kind === 'edge' ? '#f0fdf4' : swatch.color}
        stroke={swatch.kind === 'iceWater' ? ICE_EDGE : '#6b7280'}
        strokeWidth={swatch.kind === 'iceWater' ? 3 : 1}
      />
      {swatch.kind === 'ford' &&
        [-5, 0, 5].map((x) => (
          <circle
            key={x}
            cx={x}
            cy={0}
            r={2.4}
            fill="#fff"
            stroke={FORD_DOT_EDGE}
            strokeWidth={0.8}
          />
        ))}
      {swatch.kind === 'edge' && (
        <line
          x1={-7}
          x2={7}
          y1={0}
          y2={0}
          stroke={EDGE_LINES[swatch.step].stroke}
          strokeWidth={EDGE_LINES[swatch.step].width * 1.4}
        />
      )}
    </svg>
  );
}

export function BattlefieldPicture({
  grid,
  zones,
  showLevels,
  label,
  onHoverZone,
}: BattlefieldPictureProps): React.ReactElement {
  const { hexes } = useMemo(() => pictureOf(grid), [grid]);
  const zoneColors = useZoneColors();

  // Where each hex lies, and a viewport that frames them all with padding.
  const { placed, viewBox, width, height } = useMemo(() => {
    const placed = hexes.map((hex) => ({
      hex,
      ...hexToPixel(hex.q, hex.r, HEX_SIZE),
    }));
    const xs = placed.map(({ x }) => x);
    const ys = placed.map(({ y }) => y);
    const padding = HEX_SIZE * 2;
    const minX = Math.min(...xs) - padding;
    const minY = Math.min(...ys) - padding;
    const width = Math.max(...xs) + padding - minX;
    const height = Math.max(...ys) + padding - minY;
    return {
      placed,
      viewBox: `${minX} ${minY} ${width} ${height}`,
      width,
      height,
    };
  }, [hexes]);

  const zoneOf = (hex: IPictureHex): PictureZone | null => {
    const key = `${hex.q},${hex.r}`;
    if (zones?.player.has(key)) return 'player';
    return zones?.opponent.has(key) ? 'opponent' : null;
  };
  const words = (hex: IPictureHex, zone: PictureZone | null) => {
    const size = zone ? (zones?.[zone].size ?? 0) : 0;
    const place = zone
      ? `${zone === 'player' ? 'Player' : 'Opponent'} deployment (${plural(size, 'hex', 'hexes')})`
      : `Hex (${hex.q}, ${hex.r})`;
    return `${hexName(hex)} · Level ${hex.level} · ${place}`;
  };

  return (
    <div
      className="bg-surface-raised rounded-tag border-edge-box relative w-full overflow-hidden border"
      data-testid="deployment-zone-svg-container"
      style={{ aspectRatio: `${width} / ${height}` }}
    >
      <svg
        viewBox={viewBox}
        role="img"
        aria-label={label}
        className="h-full w-full"
        data-testid="deployment-zone-svg"
      >
        {placed.map(({ hex, x, y }) => {
          const zone = zoneOf(hex);
          const tooltip = words(hex, zone);
          return (
            <g
              key={`${hex.q},${hex.r}`}
              onMouseEnter={() => onHoverZone?.(zone, tooltip)}
              onMouseLeave={() => onHoverZone?.(null, null)}
              data-testid={`hex-${hex.q}-${hex.r}`}
              data-terrain={hex.terrain}
            >
              <polygon
                points={hexPoints(x, y)}
                fill={hex.fill}
                stroke="#374151"
                strokeWidth={0.5}
              >
                <title>{tooltip}</title>
              </polygon>
              {hex.ice && hex.depth !== undefined && (
                <polygon
                  points={hexPoints(x, y, HEX_SIZE - 2)}
                  fill="none"
                  stroke={ICE_EDGE}
                  strokeWidth={1.6}
                  pointerEvents="none"
                />
              )}
              {zone && (
                <polygon
                  points={hexPoints(x, y)}
                  fill={zoneColors[zone].overlay}
                  stroke={zoneColors[zone].outline}
                  strokeWidth={1}
                  pointerEvents="none"
                />
              )}
            </g>
          );
        })}
        {/* Over all the hexes, so that no later hex covers a line or a mark. */}
        <g pointerEvents="none">
          {placed.map(({ hex, x, y }) => (
            <g key={`${hex.q},${hex.r}`}>
              {hex.drops.map((drop, edge) => {
                if (!drop) return null;
                const step = edgeStep(drop);
                const { stroke, width } = EDGE_LINES[step];
                // Inside the higher hex, so a thick line stays on its side.
                const inner = HEX_SIZE - width / 2;
                const from = corner(x, y, inner, edge);
                const to = corner(x, y, inner, edge + 1);
                return (
                  <line
                    key={edge}
                    data-testid={`edge-${step}`}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    stroke={stroke}
                    strokeWidth={width}
                    strokeLinecap="round"
                  />
                );
              })}
              {hex.ford &&
                FORD_DOTS.map(([dx, dy]) => (
                  <circle
                    key={`${dx},${dy}`}
                    cx={x + dx}
                    cy={y + dy}
                    r={2}
                    fill="#fff"
                    stroke={FORD_DOT_EDGE}
                    strokeWidth={0.6}
                  />
                ))}
              {showLevels && (
                <text
                  x={x}
                  y={y}
                  dy="0.35em"
                  textAnchor="middle"
                  fontSize={12}
                  fontWeight={700}
                  // Level 0 is the ground most hexes have: it steps back.
                  fill={hex.level === 0 ? '#6b7280' : '#111827'}
                  stroke="#fff"
                  strokeWidth={2.5}
                  paintOrder="stroke"
                >
                  {hex.level}
                </text>
              )}
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
