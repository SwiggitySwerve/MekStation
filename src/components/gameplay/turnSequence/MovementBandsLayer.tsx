import React from 'react';

import type {
  IMovementBandCell,
  MovementBandEdgeKind,
} from '@/lib/battle-session/planning/movementBands';

import { HEX_COLORS, HEX_SIZE } from '@/constants/hexMap';

import { projectMapPoint } from '../HexMapDisplay/projection';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  PublishMovementMarks,
  useTabletopOccupied,
  useTabletopProjection,
  useTabletopScale,
  useTabletopVisibleRect,
} from '../HexMapDisplay/TabletopContext';
import {
  placeThresholdMarks,
  sharedSide,
  type IMarkView,
} from './movementBandMarks';
import { cameraWorldSize, type IScreenSizeBounds } from './movementTraceModel';

const STROKE_CAP = HEX_SIZE * 0.2;

/** One contour: a backing line under a core line. Sizes are world units at
 * 1:1 with on-screen pixel bounds, so a phone zoom keeps them crisp and a
 * close zoom does not fatten them. */
interface IContourStyle {
  readonly core: number;
  readonly coreBounds: IScreenSizeBounds;
  readonly back: number;
  readonly backBounds: IScreenSizeBounds;
  readonly backColour: string;
  readonly backOpacity: number;
  readonly coreColour: string;
  readonly coreOpacity: number;
  /** Dash and gap as multiples of the core width; absent draws solid. */
  readonly dash?: readonly [number, number];
}

const CONTOUR: Readonly<Record<MovementBandEdgeKind, IContourStyle>> = {
  // Pale inset line on a dark backing: reads on light and dark ground.
  walk: {
    core: 2,
    coreBounds: { min: 2, max: 3, maxWorld: STROKE_CAP },
    back: 3.5,
    backBounds: { min: 4, max: 5.5, maxWorld: STROKE_CAP * 1.8 },
    backColour: HEX_COLORS.movementBandEvasionEdge,
    backOpacity: 0.7,
    coreColour: HEX_COLORS.movementBandWalkEdge,
    coreOpacity: 1,
  },
  // Deeper teal dashes over a continuous pale keyline.
  run: {
    core: 2.75,
    coreBounds: { min: 2.25, max: 3.5, maxWorld: STROKE_CAP },
    back: 4.5,
    backBounds: { min: 4, max: 6, maxWorld: STROKE_CAP * 1.8 },
    backColour: HEX_COLORS.movementBandKeyline,
    backOpacity: 0.6,
    coreColour: HEX_COLORS.movementBandRunEdge,
    coreOpacity: 1,
    dash: [2, 2.2],
  },
  // Fine solid near-black threshold with a faint pale keyline.
  evasion: {
    core: 1.75,
    coreBounds: { min: 1.5, max: 2.5, maxWorld: STROKE_CAP },
    back: 3.5,
    backBounds: { min: 3.5, max: 5, maxWorld: STROKE_CAP * 1.8 },
    backColour: HEX_COLORS.movementBandKeyline,
    backOpacity: 0.5,
    coreColour: HEX_COLORS.movementBandEvasionEdge,
    coreOpacity: 0.95,
  },
};

const MARK_FONT = 11;
const MARK_FONT_BOUNDS: IScreenSizeBounds = {
  min: 11,
  max: 13,
  maxWorld: HEX_SIZE * 0.8,
};

const fmt = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Ground contours for the selected unit's legal movement: a walk perimeter,
 * the outer run perimeter and nearly black evasion thresholds with +N marks.
 * Band tints stay on the existing cell fill; this layer only strokes the
 * boundaries between cells and never takes pointer events.
 */
export const MovementBands = React.memo(function MovementBands({
  cells,
  traces,
}: {
  readonly traces?: IMarkView['traces'];
  readonly cells: readonly IMovementBandCell[];
}): React.ReactElement | null {
  const projection = useTabletopProjection();
  const scale = useTabletopScale();
  const viewport = useTabletopVisibleRect();
  const occupied = useTabletopOccupied();
  const publish = React.useContext(PublishMovementMarks);
  const center = projection?.center ?? hexToPixel;
  const markFont = cameraWorldSize(MARK_FONT, scale, MARK_FONT_BOUNDS);
  const markSize = React.useCallback(
    (evasion: number) => ({
      width: markFont * (0.62 * ('+' + evasion).length + 0.7),
      height: markFont * 1.1,
    }),
    [markFont],
  );
  const marks = React.useMemo(
    () =>
      placeThresholdMarks(cells, {
        center,
        scale,
        occupied,
        markSize,
        traces,
        viewport,
        ...(projection ? { rotationStep: projection.rotationStep } : {}),
      }).map(({ at, key, evasion }) => {
        // Round once for both the SVG and the screen-space keepout.
        const { width, height } = markSize(evasion);
        return {
          key,
          evasion,
          at: { x: fmt(at.x), y: fmt(at.y) },
          rect: {
            x: fmt(-width / 2),
            y: fmt(-height / 2),
            width: fmt(width),
            height: fmt(height),
            rx: fmt(height / 2),
          },
        };
      }),
    [cells, center, scale, occupied, markSize, traces, viewport, projection],
  );
  const stroke = fmt(markFont * 0.1);
  // The overlay and headings are siblings. Share precisely the rendered
  // positions before paint, including the keyline and a small clear margin.
  React.useLayoutEffect(() => {
    if (!publish || !projection || !marks.length) return;
    publish(
      marks.map(({ at, rect }) => {
        const xy = projectMapPoint(at, 'tabletop', projection.rotationStep);
        const inset = (stroke * scale) / 2 + 2;
        return {
          x: (xy.x + rect.x) * scale - inset,
          y: (xy.y + rect.y) * scale - inset,
          width: rect.width * scale + 2 * inset,
          height: rect.height * scale + 2 * inset,
        };
      }),
    );
    return () => publish([]);
  }, [publish, projection, marks, scale, stroke]);
  if (!cells.length) return null;
  const width = (kind: MovementBandEdgeKind) => {
    const style = CONTOUR[kind];
    return {
      core: cameraWorldSize(style.core, scale, style.coreBounds),
      back: cameraWorldSize(style.back, scale, style.backBounds),
    };
  };
  const widths = {
    walk: width('walk'),
    run: width('run'),
    evasion: width('evasion'),
  };
  // Walk edges sit inside their cell by at least the two backings' half
  // widths, so where walk and run perimeters coincide both stay visible.
  const walkInset =
    1 -
    Math.min(
      HEX_SIZE * 0.25,
      Math.max(HEX_SIZE * 0.12, (widths.run.back + widths.walk.back) / 2),
    ) /
      HEX_SIZE;
  const INSET: Readonly<Record<MovementBandEdgeKind, number>> = {
    walk: walkInset,
    run: 1,
    evasion: 1,
  };
  const paths: Record<MovementBandEdgeKind, string[]> = {
    walk: [],
    run: [],
    evasion: [],
  };
  for (const cell of cells) {
    const middle = center(cell.hex);
    for (const edge of cell.edges) {
      const [p, q] = sharedSide(
        cell.hex,
        edge.neighbor,
        middle,
        INSET[edge.kind],
      );
      paths[edge.kind].push(`M${fmt(p.x)} ${fmt(p.y)}L${fmt(q.x)} ${fmt(q.y)}`);
    }
  }
  const d = (kind: MovementBandEdgeKind) => paths[kind].join('');
  return (
    <g
      data-testid="movement-bands"
      pointerEvents="none"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {(['evasion', 'run', 'walk'] as const).map((kind) => {
        if (!paths[kind].length) return null;
        const style = CONTOUR[kind];
        const { core, back } = widths[kind];
        return (
          <React.Fragment key={kind}>
            <path
              d={d(kind)}
              fill="none"
              stroke={style.backColour}
              strokeWidth={fmt(back)}
              opacity={style.backOpacity}
            />
            <path
              data-testid={`movement-band-${kind}`}
              d={d(kind)}
              fill="none"
              stroke={style.coreColour}
              strokeWidth={fmt(core)}
              opacity={style.coreOpacity}
              strokeDasharray={
                style.dash
                  ? style.dash.map((n) => fmt(n * core)).join(' ')
                  : undefined
              }
            />
          </React.Fragment>
        );
      })}
      {marks.map((mark) => {
        const label = '+' + mark.evasion;
        return (
          <g
            key={mark.evasion}
            data-testid="movement-band-mark"
            data-evasion={mark.evasion}
            data-hex={mark.key}
            transform={`translate(${mark.at.x} ${mark.at.y})${projection ? ' ' + projection.upright : ''}`}
          >
            <rect
              {...mark.rect}
              fill={HEX_COLORS.movementBandKeyline}
              fillOpacity={1}
              stroke={HEX_COLORS.movementBandEvasionEdge}
              strokeOpacity={1}
              strokeWidth={stroke}
            />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={fmt(markFont)}
              fontWeight={700}
              fill={HEX_COLORS.movementBandEvasionEdge}
            >
              {label}
            </text>
          </g>
        );
      })}
    </g>
  );
});
