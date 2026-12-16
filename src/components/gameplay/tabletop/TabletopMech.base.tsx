/**
 * Ground layer under a tabletop mech: selection ring, dark plinth with a
 * team rim and side shape, and contact shadow. The heading paints last.
 * Drawn in screen-aligned (upright) units and clipped where foreground high
 * ground overlaps it; the figure itself is never clipped.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Side Tint and Selection Ring
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React from 'react';

import { projectTabletopVertex } from '@/components/gameplay/HexMapDisplay/tabletopProjection';
import { HEX_HEIGHT } from '@/constants/hexMap';

/** Base outline: a round puck for the player, a hex puck for the opponent. */
export enum TabletopBaseShape {
  Round = 'round',
  Hex = 'hex',
}

export interface ITabletopMechBaseProps {
  readonly clipId: string;
  /** Lowest visible y before foreground ground covers the base. */
  readonly clearance: number;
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
const SELECTION_COLOR = '#fbbf24';
const CLIP_HALF_WIDTH = 120;
const CLIP_TOP = -240;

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
  const sides = shape === TabletopBaseShape.Hex ? 6 : 28;
  const offset = shape === TabletopBaseShape.Hex ? Math.PI / 6 : 0;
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
  edge?: { readonly clearance: number; readonly shift: number },
): readonly ReturnType<typeof projectTabletopVertex>[] {
  let reach = radius + 12;
  if (edge) {
    const axis = projectTabletopVertex(0, -1, 0, headingSteps);
    // Each hex heading is normal to its edge. A horizontal stagger consumes
    // part of the apothem. Allow for the outline on both the top and cliff.
    const rim = HEX_HEIGHT / 2 - edge.shift * axis.x - 1.5;
    const cliff = axis.y > 0 ? (edge.clearance - 1) / axis.y : Infinity;
    reach = Math.min(reach, rim, cliff);
  }
  return [
    [0, -reach],
    [8, 14 - reach],
    [0, 9.5 - reach],
    [-8, 14 - reach],
  ].map(([x, y]) => projectTabletopVertex(x, y, 0, headingSteps));
}

export function TabletopMechBase({
  clipId,
  clearance,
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
          <rect
            x={-CLIP_HALF_WIDTH}
            y={CLIP_TOP}
            width={CLIP_HALF_WIDTH * 2}
            height={clearance - CLIP_TOP}
          />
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
