import React from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { HEX_SIZE } from '@/constants/hexMap';
import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';
import { coordToKey } from '@/utils/gameplay/hexMath';

import {
  overlayGroundPoint,
  useOverlayTabletopProjection,
} from '../HexMapDisplay/Overlays.tabletopAnchor';
import { hexToPixel } from '../HexMapDisplay/renderHelpers';
import {
  useFlatProjection,
  useTabletopProjection,
  useTabletopScale,
} from '../HexMapDisplay/TabletopContext';
import { LAST_WAYPOINT_RADIUS } from '../overlays/waypointBadge';
import {
  CHEVRON_PATH,
  GAIT_CHEVRONS,
  MADE_SETBACK,
  type IMovementTrace,
  type MovementTraceGait,
  ARROW_OUTLINE_WIDTH,
  BACKWARD_DASH,
  BACKWARD_MARK_RADIUS,
  backwardMark,
  backwardMarks,
  distinctPoints,
  movementArrowScale,
  movementArrowTip,
  chevronOffsets,
  movementTraceGait,
  traceColour,
} from './movementTraceModel';
import { RouteFlow } from './RouteFlow';

interface IPoint {
  readonly x: number;
  readonly y: number;
}

const OUTLINE = '#102034';
/** Dark flow dots read on both light route colours (allied cyan, enemy rose). */
const FLOW_INK = OUTLINE;
/** Over the translucent shaft this is as dark as 0.85 inside it would be. */
const FLOW_OPACITY = 0.75;

/** Pending flow rhythm per gait. Walks pulse slowly with single dots, runs
 * faster with paired dots, so the two read apart even while moving. */
const FLOW: Readonly<
  Record<
    MovementTraceGait,
    { readonly dash: readonly number[]; readonly seconds: number }
  >
> = {
  walk: { dash: [2, 14], seconds: 1.2 },
  run: { dash: [2, 4, 2, 12], seconds: 0.6 },
  jump: { dash: [1, 11], seconds: 0.9 },
  undecided: { dash: [6, 10], seconds: 1.6 },
};

/** Sideways reach of the lock badge from the first leg's midpoint: past the
 * hex corner, so it clears miniature bases on both hexes of the leg. */
const LOCK_OFFSET = HEX_SIZE * 0.62;

const fmt = (n: number) => Number(n.toFixed(2));
const pointList = (points: readonly IPoint[]) =>
  points.map((p) => fmt(p.x) + ',' + fmt(p.y)).join(' ');
const angleOf = (a: IPoint, b: IPoint) =>
  (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

/** The sign beside a leg walked backwards. */
function BackwardMark({
  at,
  k,
  colour,
  upright = '',
}: {
  readonly at: IPoint;
  readonly k: number;
  readonly colour: string;
  readonly upright?: string;
}): React.ReactElement {
  return (
    <g
      data-backward-mark=""
      transform={
        'translate(' +
        fmt(at.x) +
        ' ' +
        fmt(at.y) +
        ')' +
        upright +
        ' scale(' +
        k +
        ')'
      }
    >
      <circle r={BACKWARD_MARK_RADIUS} fill={OUTLINE} />
      <AppIcon
        name="backwards"
        size="inline"
        x={-8}
        y={-8}
        style={{ color: colour }}
      />
    </g>
  );
}

/**
 * Only those signs, for the 3D view, which draws the routes itself. It writes
 * no price that could say "backwards", so a whole route has them too.
 */
export function BackwardMarks({
  traces,
}: {
  readonly traces: readonly IMovementTrace[];
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const k = movementArrowScale(useTabletopScale());
  return (
    <g pointerEvents="none" data-testid="backward-marks">
      {traces.flatMap((trace) =>
        (trace.backwardLegs ?? []).map((leg) => {
          const hex = trace.path[leg];
          const to = hexToPixel(hex);
          const mark = backwardMark(hexToPixel(trace.path[leg - 1]), to);
          const offset = { x: mark.x - to.x, y: mark.y - to.y };
          return (
            <BackwardMark
              key={`${trace.id}-${leg}`}
              at={overlayGroundPoint(projection, hex, offset)}
              k={k}
              colour={traceColour(trace)}
            />
          );
        }),
      )}
    </g>
  );
}

/** The arrowhead sits just outside the miniature's base. A fine dark
 * edge keeps the shaft readable over both ice and tree canopies.
 * Pending routes flow forward (or show a static dash under reduced motion);
 * locked routes hold steady and close on a filled end marker. */
function GroundArrow({
  trace,
  still,
}: {
  readonly trace: IMovementTrace;
  readonly still: boolean;
}): React.ReactElement | null {
  const projection = useTabletopProjection();
  const flat = useFlatProjection();
  // The tabletop draws these marks on the ground, as the arrow is.
  const upright = flat ? ' ' + flat.upright : '';
  const k = movementArrowScale(useTabletopScale());
  const w = (n: number) => fmt(n * k);
  const dashOf = (pattern: readonly number[]) => pattern.map(w).join(' ');
  const points = distinctPoints(
    trace.path.map(projection?.center ?? hexToPixel),
  );
  if (points.length < 2) return null;
  const start = points[0],
    end = points[points.length - 1],
    previous = points[points.length - 2];
  const x = end.x - previous.x,
    y = end.y - previous.y;
  const length = Math.hypot(x, y);
  const pending = trace.draft === true;
  // The draft ends at a small waypoint. Committed routes end at a base.
  const clearance = pending ? LAST_WAYPOINT_RADIUS + 5 * k : MADE_SETBACK;
  const setback = Math.min(length * 0.43, clearance);
  const tip = movementArrowTip(trace, points, setback);
  const drawn = [...points.slice(0, -1), tip];
  const line = pointList(drawn);
  const backward = new Set(trace.backwardLegs);
  const legs = drawn.slice(1).map((b, i) => ({ a: drawn[i], b }));
  const colour = traceColour(trace);
  const gait = movementTraceGait(trace);
  const flowing = pending && !still && !backward.size;
  const from = coordToKey(trace.path[0]),
    to = coordToKey(trace.path[trace.path.length - 1]);
  const shaftDash =
    gait === 'jump'
      ? dashOf([3, 8])
      : pending && still
        ? dashOf([9, 7])
        : undefined;
  const chevrons = chevronOffsets(GAIT_CHEVRONS[gait]);
  // One run of shaft per leg only when a leg is walked backwards.
  const shafts = backward.size
    ? legs.map(({ a, b }, i) => ({
        leg: backward.has(i + 1) ? 'backward' : 'forward',
        points: pointList([a, b]),
        dash: backward.has(i + 1) ? dashOf(BACKWARD_DASH) : shaftDash,
      }))
    : [{ leg: undefined, points: line, dash: shaftDash }];
  // A mark needs room for its chevrons twice over, or it is clutter.
  // On a leg walked backwards they would hide its dashes.
  const marks = legs.filter(
    ({ a, b }, i) =>
      !backward.has(i + 1) && Math.hypot(b.x - a.x, b.y - a.y) >= 10 * k,
  );
  const flow = FLOW[gait];
  const lift = Math.min(
    Math.hypot(tip.x - start.x, tip.y - start.y) * 0.35,
    HEX_SIZE,
  );
  const chord = Math.hypot(tip.x - start.x, tip.y - start.y) || 1;
  const control = {
    x: (start.x + tip.x) / 2 + (lift * (tip.y - start.y)) / chord,
    y: (start.y + tip.y) / 2 - (lift * (tip.x - start.x)) / chord,
  };
  // A short locked route has little shaft to read, so it carries a padlock
  // beside its first leg, at the shared hex corner clear of both bases.
  const routeLength = points
    .slice(1)
    .reduce(
      (s, p, i) => s + Math.hypot(p.x - points[i].x, p.y - points[i].y),
      0,
    );
  const first = points[1];
  const legLength = Math.hypot(first.x - start.x, first.y - start.y);
  const lockAt =
    !pending && routeLength < HEX_SIZE * 3.6
      ? {
          x:
            (start.x + first.x) / 2 +
            (LOCK_OFFSET * (first.y - start.y)) / legLength,
          y:
            (start.y + first.y) / 2 -
            (LOCK_OFFSET * (first.x - start.x)) / legLength,
        }
      : null;
  const label =
    (trace.friendly ? 'Allied' : 'Enemy') +
    ' ' +
    (gait === 'undecided' ? 'move' : gait) +
    (backward.size === 0
      ? ''
      : backward.size < legs.length
        ? ' backwards in part'
        : ' backwards') +
    (pending ? ' (pending)' : ' (locked)') +
    ' from ' +
    from +
    ' to ' +
    to;
  const arrow = (
    <g
      data-testid="movement-arrow"
      data-from={from}
      data-to={to}
      data-side={trace.friendly ? 'ally' : 'enemy'}
      data-unit-id={trace.id}
      data-draft={pending || undefined}
      data-state={pending ? 'pending' : 'locked'}
      data-mode={gait}
      data-motion={flowing ? 'flow' : 'static'}
      role="img"
      aria-label={label}
      pointerEvents="none"
      strokeLinejoin="round"
      strokeLinecap="round"
      opacity={pending ? 0.82 : 0.96}
    >
      <g fill="none">
        {shafts.map((shaft, i) => (
          <polyline
            key={i}
            points={shaft.points}
            strokeDasharray={shaft.dash}
            strokeLinecap={shaft.leg === 'backward' ? 'butt' : undefined}
            stroke={OUTLINE}
            strokeWidth={w(ARROW_OUTLINE_WIDTH)}
          />
        ))}
        {shafts.map((shaft, i) => (
          <polyline
            key={i}
            data-leg={shaft.leg}
            points={shaft.points}
            strokeDasharray={shaft.dash}
            strokeLinecap={shaft.leg === 'backward' ? 'butt' : undefined}
            stroke={colour}
            strokeWidth={w(3.5)}
          />
        ))}
      </g>
      {gait === 'jump' && (
        <path
          data-jump-arc=""
          d={
            'M ' +
            fmt(start.x) +
            ' ' +
            fmt(start.y) +
            ' Q ' +
            fmt(control.x) +
            ' ' +
            fmt(control.y) +
            ' ' +
            fmt(tip.x) +
            ' ' +
            fmt(tip.y)
          }
          fill="none"
          stroke={colour}
          strokeWidth={w(1.75)}
          strokeDasharray={dashOf([2, 5])}
          opacity={0.9}
        />
      )}
      {chevrons.length > 0 &&
        marks.map(({ a, b }, i) => (
          <g
            key={i}
            data-gait-mark=""
            transform={
              'translate(' +
              fmt((a.x + b.x) / 2) +
              ' ' +
              fmt((a.y + b.y) / 2) +
              ') rotate(' +
              fmt(angleOf(a, b)) +
              ') scale(' +
              fmt(k) +
              ')'
            }
          >
            {chevrons.map((dx) => (
              <path
                key={dx}
                data-chevron=""
                d={CHEVRON_PATH}
                transform={'translate(' + dx + ' 0)'}
                fill="none"
                stroke={OUTLINE}
                strokeWidth={1.6}
              />
            ))}
          </g>
        ))}
      {backwardMarks(trace, points).map((at, i) => (
        <BackwardMark key={i} at={at} k={k} colour={colour} upright={upright} />
      ))}
      <circle
        cx={start.x}
        cy={start.y}
        r={w(6)}
        stroke={OUTLINE}
        strokeWidth={w(6)}
        fill={OUTLINE}
      />
      <circle
        cx={start.x}
        cy={start.y}
        r={w(6)}
        stroke={colour}
        strokeWidth={w(3)}
        fill="none"
      />
      {pending ? (
        <circle
          data-end-marker="open"
          cx={end.x}
          cy={end.y}
          r={setback}
          stroke={colour}
          strokeWidth={w(1.75)}
          strokeDasharray={dashOf([4, 4])}
          opacity={0.8}
          fill="none"
        />
      ) : (
        <g data-end-marker="solid">
          <circle
            cx={end.x}
            cy={end.y}
            r={setback}
            stroke={colour}
            strokeWidth={w(2.5)}
            fill="none"
          />
          <circle
            cx={end.x}
            cy={end.y}
            r={w(3.5)}
            stroke={OUTLINE}
            strokeWidth={w(1.5)}
            fill={colour}
          />
        </g>
      )}
      {lockAt && (
        <g
          data-lock-marker=""
          transform={
            'translate(' +
            fmt(lockAt.x) +
            ' ' +
            fmt(lockAt.y) +
            ')' +
            upright +
            ' scale(' +
            fmt(k) +
            ')'
          }
        >
          <circle r={6.5} fill={OUTLINE} stroke={colour} strokeWidth={1.5} />
          <path
            d="M -1.8 -0.5 V -2.4 A 1.8 1.8 0 0 1 1.8 -2.4 V -0.5"
            fill="none"
            stroke={colour}
            strokeWidth={1.3}
          />
          <rect x={-3} y={-0.8} width={6} height={4.4} rx={0.8} fill={colour} />
        </g>
      )}
      {/* Its marker ends a drafted leg walked backwards; on a leg of one hex a
          head would cover all of its dashes. */}
      {!(pending && backward.has(legs.length)) && (
        <path
          data-arrow-tip=""
          transform={
            'translate(' +
            fmt(tip.x) +
            ' ' +
            fmt(tip.y) +
            ') rotate(' +
            fmt(angleOf(previous, tip)) +
            ') scale(' +
            fmt(k) +
            ')'
          }
          d="M 4 0 L -12 -8 L -8 0 L -12 8 Z"
          stroke={OUTLINE}
          strokeWidth={2}
          fill={colour}
        />
      )}
    </g>
  );
  if (!flowing) return arrow;
  // The dashes run after the translucent group, not inside it: there they
  // would split the whole arrow into layers and soften it. They stop where the
  // start disc and the arrowhead begin.
  return (
    <>
      {arrow}
      <RouteFlow
        points={drawn}
        dash={flow.dash.map(w)}
        seconds={flow.seconds}
        width={w(1.75)}
        trim={w(9)}
        stroke={FLOW_INK}
        opacity={FLOW_OPACITY}
      />
    </>
  );
}

/** `reducedMotion` overrides the viewer's media preference (scripted surfaces). */
export function MovementTraces({
  traces,
  reducedMotion,
}: {
  readonly traces: readonly IMovementTrace[];
  readonly reducedMotion?: boolean;
}): React.ReactElement | null {
  const prefersStill = usePrefersReducedMotion();
  if (!traces.length) return null;
  const still = reducedMotion ?? prefersStill;
  return (
    <g pointerEvents="none" data-testid="movement-arrows">
      {traces.map((trace) => (
        <GroundArrow key={trace.id} trace={trace} still={still} />
      ))}
    </g>
  );
}
