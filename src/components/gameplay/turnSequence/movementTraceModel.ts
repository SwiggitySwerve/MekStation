import { HEX_COLORS, HEX_SIZE } from '@/constants/hexMap';
import {
  GameEventType,
  GamePhase,
  MovementType,
  type GameSide,
  type IGameEvent,
  type IGameState,
  type IHexCoordinate,
  type ILocomotionLeg,
  type IMovementDeclaredPayload,
  type IMovementLockedPayload,
  type IUnitToken,
} from '@/types/gameplay';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { normalizeMovementEventPath } from '@/utils/gameplay/movement/eventPath';
import { movementAsMade } from '@/utils/gameplay/movement/movementAsMade';
import { isTokenVisibleToViewer } from '@/utils/gameplay/viewerTokenVisibility';

import type { ITabletopProjection } from '../HexMapDisplay/tabletopProjection';
import type { ILabelRect } from '../tabletop/labelTypes';

import { projectMapPoint } from '../HexMapDisplay/projection';
import { sideLook } from '../sideLook';

export interface IMovementTrace {
  readonly id: string;
  readonly friendly: boolean;
  /** A free-for-all can have more than one enemy route colour. */
  readonly sideInk?: string;
  readonly path: readonly IHexCoordinate[];
  readonly jumping: boolean;
  /** Indexes into `path` of the hexes entered backwards; absent when none. */
  readonly backwardLegs?: readonly number[];
  /** True until a MovementLocked event for this unit follows its declaration. */
  readonly draft?: boolean;
  /** The declared or chosen mode. Absent while the player has not chosen one. */
  readonly mode?: MovementType;
}

/** The visual families a route can take on the ground. */
export type MovementTraceGait = 'walk' | 'run' | 'jump' | 'undecided';

/** Shared by the 2D arrow and the 3D ribbon so both read a route the same way. */
export function movementTraceGait(
  trace: Pick<IMovementTrace, 'mode' | 'jumping'>,
): MovementTraceGait {
  if (trace.jumping || trace.mode === MovementType.Jump) return 'jump';
  switch (trace.mode) {
    case MovementType.Walk:
      return 'walk';
    case MovementType.Run:
    case MovementType.Sprint:
    case MovementType.Evade:
      return 'run';
    default:
      return 'undecided';
  }
}

/** Chevrons per route mark for each gait; the map key draws the same count. */
export const GAIT_CHEVRONS: Readonly<Record<MovementTraceGait, 0 | 1 | 2>> = {
  walk: 1,
  run: 2,
  jump: 0,
  undecided: 0,
};

/** One gait chevron pointing along +x, 5 wide by 10 tall, centred on 0,0. */
export const CHEVRON_PATH = 'M -3 -5 L 2 0 L -3 5';
/** Centre-to-centre spacing of doubled chevrons, in chevron units. */
const CHEVRON_SPACING = 7;

/** Centred x offsets for `count` chevrons, `CHEVRON_SPACING` apart. */
export function chevronOffsets(count: number): readonly number[] {
  return Array.from(
    { length: count },
    (_, i) => (i - (count - 1) / 2) * CHEVRON_SPACING,
  );
}

/** On-screen pixel bounds for a map overlay size, plus a world-unit cap so a
 * far zoom-out does not let minimum-pixel strokes swamp the hexes. */
export interface IScreenSizeBounds {
  readonly min: number;
  readonly max: number;
  readonly maxWorld: number;
}

/**
 * The world-unit size that shows `design` (world units at 1:1) on screen
 * within `bounds`, given `scale` screen pixels per world unit (the map's
 * TabletopScaleContext). Without a usable scale the design size stands.
 */
export function cameraWorldSize(
  design: number,
  scale: number,
  bounds: IScreenSizeBounds,
): number {
  if (!(scale > 0) || !Number.isFinite(scale)) return design;
  const pixels = Math.min(bounds.max, Math.max(bounds.min, design * scale));
  return Math.min(pixels / scale, bounds.maxWorld);
}

/** Line weights, small markers and chevrons grow from their 1:1 design size
 * at phone zoom and stop growing at close zoom; the world cap keeps a far
 * zoom-out from burying the hexes under markers. */
const ARROW_SCALE_BOUNDS: IScreenSizeBounds = {
  min: 0.8,
  max: 1.4,
  maxWorld: 3,
};

export const ARROW_OUTLINE_WIDTH = 7;

export function movementArrowScale(scale: number): number {
  return cameraWorldSize(1, scale, ARROW_SCALE_BOUNDS);
}

interface IPoint {
  readonly x: number;
  readonly y: number;
}

export function distinctPoints(points: readonly IPoint[]): readonly IPoint[] {
  return points.filter(
    (p, i) =>
      !i || Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) >= 0.01,
  );
}

/** Sideways reach of the backwards mark from its leg's midpoint, clear of the
 * bases on both hexes and of the prices at hex centres. */
const BACKWARD_OFFSET = HEX_SIZE * 0.76;
/** The dash of a leg walked backwards, in world units at 1:1. */
export const BACKWARD_DASH = [5, 4] as const;
export const BACKWARD_MARK_RADIUS = 12;

/** A made move ends here, at the edge of the unit's base. */
export const MADE_SETBACK = HEX_SIZE * 0.76;
/** The disc a route starts from, with its edge. */
const START_RADIUS = 9;
/** How far round the base from its leg a move made backwards ends. */
const ASIDE = (40 * Math.PI) / 180;

/**
 * Where the shaft of a route ends, `setback` from the centre of its last hex.
 * After a move made backwards the unit still faces the way it came from, so
 * the marker of its facing would cover the leg. It ends beside that marker.
 */
export function movementArrowTip(
  trace: IMovementTrace,
  points: readonly IPoint[],
  setback: number,
): IPoint {
  const end = points[points.length - 1];
  const previous = points[points.length - 2];
  const aside =
    !trace.draft && trace.backwardLegs?.includes(points.length - 1) ? ASIDE : 0;
  const angle = Math.atan2(previous.y - end.y, previous.x - end.x) - aside;
  return {
    x: end.x + setback * Math.cos(angle),
    y: end.y + setback * Math.sin(angle),
  };
}

/** Where the mark of a backward leg goes, on the side away from the padlock. */
export function backwardMark(from: IPoint, to: IPoint): IPoint {
  const off = BACKWARD_OFFSET / Math.hypot(to.x - from.x, to.y - from.y);
  return {
    x: (from.x + to.x) / 2 - off * (to.y - from.y),
    y: (from.y + to.y) / 2 + off * (to.x - from.x),
  };
}

/** The marks of a trace's backward legs. A draft walked backwards throughout
 * says so in its price instead. */
export function backwardMarks(
  trace: IMovementTrace,
  points: readonly IPoint[],
): readonly IPoint[] {
  const backward = new Set(trace.backwardLegs);
  if (trace.draft && backward.size === points.length - 1) return [];
  return points
    .slice(1)
    .flatMap((to, i) =>
      backward.has(i + 1) ? backwardMark(points[i], to) : [],
    );
}

/** The room those marks take on screen, and the last leg of a move made
 * backwards, for the unit names to keep clear of. */
export function backwardMarkKeepouts(
  traces: readonly IMovementTrace[],
  projection: ITabletopProjection,
  scale: number,
): readonly ILabelRect[] {
  const k = movementArrowScale(scale);
  const around = (points: readonly IPoint[], reach: number): ILabelRect => {
    const at = points.map((point) =>
      projectMapPoint(point, 'tabletop', projection.rotationStep),
    );
    const xs = at.map(({ x }) => x * scale);
    const ys = at.map(({ y }) => y * scale);
    const radius = reach * k * scale;
    const x = Math.min(...xs) - radius;
    const y = Math.min(...ys) - radius;
    return {
      x,
      y,
      width: Math.max(...xs) + radius - x,
      height: Math.max(...ys) + radius - y,
    };
  };
  return traces.flatMap((trace) => {
    if (!trace.backwardLegs?.length) return [];
    const points = distinctPoints(trace.path.map(projection.center));
    const marks = backwardMarks(trace, points).map((mark) =>
      around([mark], BACKWARD_MARK_RADIUS),
    );
    if (trace.draft || !trace.backwardLegs.includes(points.length - 1))
      return marks;
    const tip = movementArrowTip(trace, points, MADE_SETBACK);
    return [...marks, around([points[points.length - 2], tip], START_RADIUS)];
  });
}

export function traceColour(trace: IMovementTrace): string {
  return (
    trace.sideInk ??
    (trace.friendly ? HEX_COLORS.movementRangeWalk : HEX_COLORS.attackRange)
  );
}

function pathThroughDistinctHexes(
  path: readonly IHexCoordinate[],
): readonly IHexCoordinate[] {
  return path.filter((hex, i) => !i || !hexEquals(path[i - 1], hex));
}

/** The indexes 1 to the last hex of a path. */
function allLegs(path: readonly IHexCoordinate[]): readonly number[] {
  return path.slice(1).map((_, i) => i + 1);
}

function backwardLegsOf(
  { backward, backwardHexes }: IMovementDeclaredPayload,
  path: readonly IHexCoordinate[],
): Pick<IMovementTrace, 'backwardLegs'> {
  const legs = backward ? allLegs(path) : backwardHexes;
  return legs?.length ? { backwardLegs: legs } : {};
}

/**
 * The backward indexes of a previewed route: those of the placed legs, then,
 * while walking backwards, the hovered hexes after them.
 */
export function previewBackwardLegs(
  placed: readonly Pick<ILocomotionLeg, 'path' | 'backward'>[],
  preview: readonly IHexCoordinate[],
  hoverBackward: boolean,
): readonly number[] {
  const gears = placed.flatMap((leg) =>
    leg.path.map(() => leg.backward === true),
  );
  return allLegs(preview).filter((index) => gears[index - 1] ?? hoverBackward);
}

/** Use the viewer's already-filtered events. A last-known contact does not
 * disclose a path, even if a stale animation for that contact still exists.
 * A route is committed only by a lock event after its latest declaration.
 *
 * Fog: a delivered event only proves the unit is visible after its move.
 * `isOriginWitnessed` says whether the viewer also saw an enemy before a
 * declaration; one it did not see draws no route, and drops any earlier
 * route for that unit, so a hidden origin is never drawn. Omit it with fog
 * off. Friendly routes never need it. */
export function visibleMovementTraces(
  state: Pick<IGameState, 'turn' | 'phase' | 'sequencedTurns'>,
  events: readonly IGameEvent[],
  tokens: readonly IUnitToken[],
  friendlySide: GameSide,
  preview?: readonly IHexCoordinate[],
  previewMode?: MovementType,
  isOriginWitnessed?: (event: IGameEvent) => boolean,
  previewBackward?: readonly number[],
): readonly IMovementTrace[] {
  if (!state.sequencedTurns || state.phase !== GamePhase.Movement) return [];
  const visible = new Map(
    tokens.filter(isTokenVisibleToViewer).map((token) => [token.unitId, token]),
  );
  const traces = new Map<string, IMovementTrace>();
  for (const e of events) {
    if (e.turn !== state.turn) continue;
    if (e.type === GameEventType.MovementLocked) {
      const { unitId } = e.payload as IMovementLockedPayload;
      const declared = traces.get(unitId);
      if (declared) traces.set(unitId, { ...declared, draft: false });
      continue;
    }
    if (e.type !== GameEventType.MovementDeclared) continue;
    const move = movementAsMade(events, e);
    const token = visible.get(move.unitId);
    if (!token || !move.from || !move.to) continue;
    const friendly = token.side === friendlySide;
    if (!friendly && isOriginWitnessed && !isOriginWitnessed(e)) {
      traces.delete(move.unitId);
      continue;
    }
    const path = pathThroughDistinctHexes(
      normalizeMovementEventPath(move.from, move.to, move.path),
    );
    if (path.length < 2) continue;
    const look = sideLook(token.side, friendlySide);
    traces.set(move.unitId, {
      id: move.unitId,
      path,
      friendly,
      ...(look.tone === 'side' ? { sideInk: look.ink } : {}),
      jumping: move.movementType === MovementType.Jump,
      mode: move.movementType,
      draft: true,
      ...backwardLegsOf(move, path),
    });
  }
  if (preview?.length) {
    const actor = Array.from(visible.values()).find(
      (t) => t.isSelected && t.side === friendlySide,
    );
    const path = pathThroughDistinctHexes(preview);
    if (actor && path.length > 1 && !traces.has(actor.unitId)) {
      traces.set(actor.unitId, {
        id: actor.unitId,
        path,
        jumping: previewMode === MovementType.Jump,
        friendly: true,
        draft: true,
        ...(previewMode ? { mode: previewMode } : {}),
        ...(previewBackward?.length ? { backwardLegs: previewBackward } : {}),
      });
    }
  }
  return [...traces.values()];
}
