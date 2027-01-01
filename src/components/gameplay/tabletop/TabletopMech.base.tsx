/**
 * Ground layer under a tabletop mech: selection ring, dark plinth with a
 * team rim and side shape, and contact shadow. The heading paints last.
 * Drawn in screen-aligned (upright) units and clipped where foreground high
 * ground overlaps it; the figure itself is never clipped.
 *
 */

import React from 'react';

import { TABLETOP_DEPTH } from '@/components/gameplay/HexMapDisplay/projection';
import {
  POINT_EDGE_SLOPE,
  projectTabletopVertex,
} from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_HEIGHT, HEX_SIZE } from '@/constants/hexMap';

/** Base outline: round for the player, hex for the opponent, square for a
 * third side or later. */
export enum TabletopBaseShape {
  Round = 'round',
  Hex = 'hex',
  Square = 'square',
}

export interface ITabletopMechBaseProps {
  readonly clipId: string;
  /** Lowest visible y before foreground ground covers the base. */
  readonly clearance: number;
  /** The same for the right and left half where the hex stands on a point. */
  readonly halves?: readonly [right: number, left: number] | null;
  readonly radius: number;
  readonly shape: TabletopBaseShape;
  readonly cameraSteps: number;
  readonly rim: string;
  readonly fill: string;
  readonly keyline: string;
  readonly selected: boolean;
  /** Dashed neutral rim for fogged contacts. */
  readonly neutral?: boolean;
}

const PLINTH = 3.2;
export const SELECTION_COLOR = '#fbbf24';
const CLIP_HALF_WIDTH = 120;
const CLIP_TOP = -240;

/**
 * What the two hexes in front of a hex on its point leave clear of it, as SVG
 * `points`. The far edge of a higher one rises from the middle line to its own
 * far corner. One that is no higher covers nothing of a base.
 */
function clearOfTops([right, left]: readonly [number, number]): string {
  const level = TABLETOP_DEPTH * HEX_SIZE;
  const apart = HEX_HEIGHT / 2;
  const side = (foot: number, sign: 1 | -1): string[] => {
    const far = foot < level ? foot - POINT_EDGE_SLOPE * apart : foot;
    return [
      `0,${foot}`,
      `${sign * apart},${far}`,
      `${sign * CLIP_HALF_WIDTH},${far}`,
      `${sign * CLIP_HALF_WIDTH},${CLIP_TOP}`,
    ];
  };
  return [...side(right, 1), ...side(left, -1).reverse()].join(' ');
}

function groundPoints(
  pts: ReadonlyArray<readonly [number, number]>,
  steps: number,
  drop = 0,
): string {
  return pts
    .map(([x, y]) => {
      const p = projectTabletopVertex(x, y, 0, steps);
      return `${Math.round(p.x * 100) / 100},${Math.round((p.y + drop) * 100) / 100}`;
    })
    .join(' ');
}

function outline(shape: TabletopBaseShape, r: number): Array<[number, number]> {
  const [sides, offset] = {
    [TabletopBaseShape.Round]: [28, 0],
    [TabletopBaseShape.Hex]: [6, Math.PI / 6],
    [TabletopBaseShape.Square]: [4, Math.PI / 4],
  }[shape];
  return Array.from({ length: sides }, (_, i) => {
    const a = offset + (i * 2 * Math.PI) / sides;
    return [r * Math.cos(a), r * Math.sin(a)] as [number, number];
  });
}

/** Slide the whole dart back along its heading when the next tile would
 * cover the point. The label layout reserves the unconstrained outline. */
export function tabletopWedge(
  radius: number,
  headingSteps: number,
  clearance?: number,
  facesForegroundUnit = false,
  onPoint = false,
): readonly ReturnType<typeof projectTabletopVertex>[] {
  // On a crowded column the foreground helmet can cover the rear rim.
  // Centre the dart on the boots without moving the unit or its hit area.
  const length = 14;
  let reach = facesForegroundUnit ? length / 2 : radius + 12;
  if (clearance !== undefined) {
    const axis = projectTabletopVertex(0, -1, 0, headingSteps);
    // Leave room for the outline on both the top and cliff.
    const rim = HEX_HEIGHT / 2 - 1.5;
    // In front of a hex on its point the cover rises to both sides.
    const down = onPoint
      ? axis.y + POINT_EDGE_SLOPE * Math.abs(axis.x)
      : axis.y;
    const cliff = down > 0 ? (clearance - 1) / down : Infinity;
    reach = Math.min(reach, rim, cliff);
  }
  return [
    [0, -reach],
    [8, length - reach],
    [0, 9.5 - reach],
    [-8, length - reach],
  ].map(([x, y]) => projectTabletopVertex(x, y, 0, headingSteps));
}

export function TabletopMechBase({
  clipId,
  clearance,
  halves,
  radius,
  shape,
  cameraSteps,
  rim,
  fill,
  keyline,
  selected,
  neutral = false,
}: ITabletopMechBaseProps): React.ReactElement {
  const vertical = -projectTabletopVertex(0, 0, 1, 0).y;
  const drop = PLINTH * vertical;
  const edge = outline(shape, radius);
  return (
    <>
      <defs>
        <clipPath id={clipId}>
          {halves ? (
            <polygon points={clearOfTops(halves)} />
          ) : (
            <rect
              x={-CLIP_HALF_WIDTH}
              y={CLIP_TOP}
              width={CLIP_HALF_WIDTH * 2}
              height={clearance - CLIP_TOP}
            />
          )}
        </clipPath>
      </defs>
      <g data-testid="tabletop-mech-ground" clipPath={`url(#${clipId})`}>
        {selected && (
          <polygon
            data-testid="tabletop-mech-selection-ring"
            points={groundPoints(outline(shape, radius + 5), cameraSteps)}
            fill="none"
            stroke={SELECTION_COLOR}
            strokeWidth={2.6}
            strokeLinejoin="round"
            pointerEvents="none"
            aria-hidden="true"
          />
        )}
        <g data-testid="tabletop-mech-base">
          <polygon
            points={groundPoints(edge, cameraSteps, drop)}
            fill={keyline}
            stroke={keyline}
            strokeWidth={1.2}
            strokeLinejoin="round"
          />
          <polygon
            points={groundPoints(edge, cameraSteps)}
            fill={fill}
            stroke={rim}
            strokeWidth={2.4}
            strokeLinejoin="round"
            strokeDasharray={neutral ? '4 3' : undefined}
          />
        </g>
        <polygon
          points={groundPoints(
            outline(TabletopBaseShape.Round, radius * 0.62),
            0,
          )}
          fill="#000"
          opacity={neutral ? 0.18 : 0.36}
          pointerEvents="none"
          aria-hidden="true"
        />
      </g>
    </>
  );
}
