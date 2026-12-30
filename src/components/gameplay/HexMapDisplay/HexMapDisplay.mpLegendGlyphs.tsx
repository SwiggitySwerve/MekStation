import React from 'react';

import { HEX_COLORS } from '@/constants/hexMap';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import {
  CHEVRON_PATH,
  chevronOffsets,
} from '../turnSequence/movementTraceModel';
import { RouteFlow } from '../turnSequence/RouteFlow';
import { hexPath } from './renderHelpers';
import { useMapFillStrengths } from './useMapFillStrengths';

/** Key chevrons are the map arrow's chevron at half size. */
const KEY_CHEVRON_SCALE = 0.5;

/* Drawing primitives for the map movement key (HexMapDisplay.mpLegend):
 * band tiles, the evasion contour and pending/locked route samples, all
 * drawn from the shared HEX_COLORS tokens the map itself uses. */

/** A key tile: ground bands read apart by edge (solid walk, dashed run) and
 * route chevrons; jump and blocked keep their hatches. */
export interface ILegendTile {
  readonly fill: string;
  readonly edge?: { readonly colour: string; readonly dashed: boolean };
  readonly chevrons: number;
  readonly hatch?: { readonly colour: string; readonly paths: string[] };
}

export const INK = HEX_COLORS.movementBandEvasionEdge;
const KEYLINE = HEX_COLORS.movementBandKeyline;
const ROUTE = HEX_COLORS.movementRangeWalk;

export const BLOCKED_TILE: ILegendTile = {
  fill: HEX_COLORS.movementRangeUnreachable,
  chevrons: 0,
  hatch: { colour: KEYLINE, paths: ['M3 3L13 9', 'M13 3L3 9'] },
};

function Glyph({
  width,
  height,
  children,
}: {
  readonly width: number;
  readonly height: number;
  readonly children: React.ReactNode;
}): React.ReactElement {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

export function TileGlyph({
  tile,
}: {
  readonly tile: ILegendTile;
}): React.ReactElement {
  const { chevrons, edge, hatch } = tile;
  return (
    <Glyph width={16} height={12}>
      <rect
        data-tile=""
        x={1}
        y={1}
        width={14}
        height={10}
        rx={2}
        fill={tile.fill}
        fillOpacity={0.85}
        stroke={edge?.colour ?? INK}
        strokeOpacity={edge ? 1 : 0.4}
        strokeWidth={edge ? 1.75 : 1}
        strokeDasharray={edge?.dashed ? '2.5 1.5' : undefined}
      />
      {hatch?.paths.map((d) => (
        <path key={d} data-hatch="" d={d} stroke={hatch.colour} />
      ))}
      <Chevrons count={chevrons} x={8} y={6} />
    </Glyph>
  );
}

export function bandEdgeFor(tile: ILegendTile): string | undefined {
  if (!tile.edge) return undefined;
  return tile.edge.dashed ? 'dashed' : 'solid';
}

/** The fine dark contour drawn where the target modifier steps up, keyed
 * with the generic "+N" its marks carry. Values come from the map itself
 * (shared TMM brackets), so the key repeats no thresholds. Visually hidden
 * on phones except in the key the player opened. Where the key
 * lists the map's own +N mark, this names the line alone, so the two do not
 * read as one mark. */
export function EvasionKeyItem({
  inMapKey,
  markListed = false,
}: {
  readonly inMapKey?: boolean;
  readonly markListed?: boolean;
}): React.ReactElement {
  const contour = 'M2 9L6 1L10 9';
  return (
    <span
      className={`flex items-center gap-1 ${inMapKey ? '' : 'sr-only sm:not-sr-only'}`}
      data-testid="mp-legend-evasion"
      aria-label="Evasion threshold: fine black contour; +N target modifier counted from the start hex"
    >
      <Glyph width={12} height={10}>
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            data-keyline=""
            d={contour}
            stroke={KEYLINE}
            strokeWidth={3}
            strokeOpacity={0.5}
          />
          <path data-contour="" d={contour} stroke={INK} strokeWidth={1.25} />
        </g>
      </Glyph>
      {markListed ? (
        <span aria-hidden="true">Evasion Line From Start</span>
      ) : (
        <>
          <span aria-hidden="true" className="font-semibold">
            +N
          </span>
          <span aria-hidden="true">from start</span>
        </>
      )}
    </span>
  );
}

/** A short route sample matching the map's arrows: pending flows (or holds a
 * dash under reduced motion) toward an open ring; locked is steady toward a
 * filled marker. */
function RouteGlyph({
  locked,
  still,
}: {
  readonly locked: boolean;
  readonly still: boolean;
}): React.ReactElement {
  const flowing = !locked && !still;
  const state = locked ? 'locked' : 'pending';
  const shaft = {
    x1: 1,
    y1: 5,
    x2: 14,
    y2: 5,
    strokeLinecap: 'round',
  } as const;
  return (
    <span
      className="flex items-center gap-1"
      data-testid={`mp-legend-route-${state}`}
      data-state={state}
      data-motion={flowing ? 'flow' : 'static'}
      role="img"
      aria-label={
        locked
          ? 'Locked route: steady line, filled end marker'
          : 'Pending route: animated dashes, open end ring'
      }
    >
      <Glyph width={22} height={10}>
        <line {...shaft} stroke={INK} strokeWidth={3.5} />
        <line
          {...shaft}
          data-route-shaft=""
          stroke={ROUTE}
          strokeWidth={2}
          strokeDasharray={!locked && still ? '3 2' : undefined}
        />
        {flowing && (
          <RouteFlow
            points={[
              { x: shaft.x1, y: shaft.y1 },
              { x: shaft.x2, y: shaft.y2 },
            ]}
            dash={[1.5, 3.5]}
            seconds={0.9}
            width={1}
            stroke={KEYLINE}
          />
        )}
        <circle
          data-end-marker={locked ? 'solid' : 'open'}
          cx={17.5}
          cy={5}
          r={3.25}
          fill={locked ? ROUTE : 'none'}
          stroke={locked ? INK : ROUTE}
          strokeWidth={1.25}
          strokeDasharray={locked ? undefined : '1.5 1.25'}
        />
      </Glyph>
      <span aria-hidden="true">{locked ? 'Locked' : 'Pending'}</span>
    </span>
  );
}

/** The opened map key wraps between routes. On the board itself, the
 * arrows carry their own labels on small screens. */
export function RouteKeyItem({
  inMapKey,
}: {
  readonly inMapKey?: boolean;
}): React.ReactElement {
  const still = usePrefersReducedMotion();
  return (
    <span
      className={
        inMapKey ? 'contents' : 'sr-only flex items-center gap-1 md:not-sr-only'
      }
      data-testid="mp-legend-route"
      role="group"
      aria-label="Route state"
    >
      <RouteGlyph locked={false} still={still} />
      <RouteGlyph locked still={still} />
    </span>
  );
}

/** Open ground as the map shows it, under the tint of a zone. */
const OPEN_GROUND = '#849b6c';
/** Each zone's tint and outline (`MovementBandsLayer`). */
const ZONES = {
  walk: {
    fill: HEX_COLORS.movementRangeWalk,
    back: HEX_COLORS.movementBandEvasionEdge,
    edge: HEX_COLORS.movementBandWalkEdge,
    dash: undefined,
  },
  run: {
    fill: HEX_COLORS.movementRangeRun,
    back: HEX_COLORS.movementBandKeyline,
    edge: HEX_COLORS.movementBandRunEdge,
    dash: '3 3',
  },
};

/** The route chevrons of a gait, centred on a key tile. */
function Chevrons({
  count,
  x,
  y,
}: {
  readonly count: number;
  readonly x: number;
  readonly y: number;
}): React.ReactNode {
  return chevronOffsets(count).map((dx) => (
    <path
      key={dx}
      data-chevron=""
      d={CHEVRON_PATH}
      transform={`translate(${x + dx * KEY_CHEVRON_SCALE} ${y}) scale(${KEY_CHEVRON_SCALE})`}
      fill="none"
      stroke={INK}
      strokeWidth={1.4 / KEY_CHEVRON_SCALE}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  ));
}

/** One hex of the zone, in the colours the map mixes for it, with the
 * chevrons its routes carry. */
export function ZoneSwatch({
  zone,
  chevrons,
}: {
  readonly zone: keyof typeof ZONES;
  readonly chevrons: number;
}): React.ReactElement {
  const { movement } = useMapFillStrengths();
  const { fill, back, edge, dash } = ZONES[zone];
  const outline = hexPath(0, 0, 8);
  return (
    <svg
      data-zone={zone}
      width={20}
      height={16}
      viewBox="-10 -8 20 16"
      className="shrink-0"
      aria-hidden="true"
    >
      <path d={outline} fill={OPEN_GROUND} stroke={back} strokeWidth={2.5} />
      <path
        data-band=""
        d={outline}
        fill={fill}
        fillOpacity={movement}
        stroke={edge}
        strokeWidth={2}
        strokeDasharray={dash}
      />
      <Chevrons count={chevrons} x={0} y={0} />
    </svg>
  );
}
