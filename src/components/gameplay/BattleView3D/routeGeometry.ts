/**
 * Renderer-agnostic route geometry for the 3D battle view (no three import).
 *
 * Each movement trace becomes flat triangles laid on the hex tops: a ribbon
 * shaft that climbs risers at the shared edge, a start ring, and a gait cue at
 * the destination. The gait comes from `movementTraceGait`, the owner the 2D
 * arrow also reads: walking ends in one chevron, running (sprint, evade) in
 * two, a jump flies a raised arc that lands in an open diamond, and a route
 * whose mode is not chosen yet ends in a plain arrowhead, so it never reads as
 * an explicit walk. A committed route also gets a hex endpoint mark; a pending
 * (draft) route instead puts its shaft into `flow`, with the distance along
 * the route per vertex, so the scene can march dashes along it. As on the
 * Tabletop, a leg walked backwards is a broken line, and then nothing marches.
 */

import { HEX_SIZE } from '@/constants/hexMap';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IBoard3D, IBoardHex3D } from './battleView3d.model';

import {
  BACKWARD_DASH,
  type IMovementTrace,
  type MovementTraceGait,
  movementTraceGait,
  traceColour,
} from '../turnSequence/movementTraceModel';
import { terrainLevel } from './battleView3d.model';

export interface IRouteGeometry {
  readonly mode: MovementTraceGait;
  readonly pending: boolean;
  /** Static triangles (xyz per vertex). */
  readonly solid: readonly number[];
  /** Pending-route shaft triangles; empty for committed routes. */
  readonly flow: readonly number[];
  /** Distance along the route for each `flow` vertex. */
  readonly flowAlong: readonly number[];
}

type Vertex = readonly [number, number, number];

/** Route lift above the hex top (or water surface); above band tints. */
export const ROUTE_LIFT = 0.045;
const HALF_WIDTH = 0.054;
const JUMP_APEX = 1.1;
const JUMP_STEPS_PER_HEX = 6;
/** Risers stand this far off the cliff face, on the low side, so they never
 * share a plane with the terrain prism's side wall. */
const RISER_SETBACK = 0.03;

const surface = (hex: IBoardHex3D): number => terrainLevel(hex) + ROUTE_LIFT;

export { surface as routeSurface };

const EMPTY: Omit<IRouteGeometry, 'mode' | 'pending'> = {
  solid: [],
  flow: [],
  flowAlong: [],
};

export function buildRouteGeometry(
  board: IBoard3D,
  trace: IMovementTrace,
): IRouteGeometry {
  const mode = movementTraceGait(trace);
  const pending = trace.draft === true;
  const cells = trace.path.map((point) => board.byKey.get(coordToKey(point)));
  if (cells.length < 2 || cells.some((hex) => !hex)) {
    return { mode, pending, ...EMPTY };
  }
  const hexes = cells as IBoardHex3D[];

  // Centre line: hex centres with risers at each shared edge, or for a jump
  // an arc over the path that leaves and lands on the hex tops.
  const line: Vertex[] = mode === 'jump' ? jumpLine(hexes) : groundLine(hexes);
  const last = hexes[hexes.length - 1];
  const end = line[line.length - 1];
  const before = line[line.length - 2];
  const dx = end[0] - before[0];
  const dz = end[2] - before[2];
  const length = Math.hypot(dx, dz) || 1;
  const dir = { x: dx / length, z: dz / length };

  // The head occupies the end of the shaft; stop the shaft short of it.
  const headLength = mode === 'run' ? 0.46 : 0.3;
  const shaftLine = trimEnd(line, headLength);

  const solid: number[] = [];
  const flow: number[] = [];
  const flowAlong: number[] = [];
  ring(
    solid,
    hexes[0].world.x,
    surface(hexes[0]),
    hexes[0].world.z,
    0.12,
    0.2,
    20,
  );
  const backward = new Set(trace.backwardLegs);
  if (backward.size) {
    for (const { leg, points } of shaftLegs(shaftLine, hexes)) {
      const runs = backward.has(leg) ? dashes(points) : [points];
      for (const run of runs) ribbon(run, solid, null);
    }
  } else ribbon(shaftLine, pending ? flow : solid, pending ? flowAlong : null);

  const y = surface(last);
  const tip = { x: last.world.x - dir.x * 0.2, z: last.world.z - dir.z * 0.2 };
  if (mode === 'run') {
    chevron(solid, tip, dir, y, 0);
    chevron(solid, tip, dir, y, 0.22);
  } else if (mode === 'jump') {
    landingDiamond(solid, last, y);
  } else if (mode === 'walk') {
    chevron(solid, tip, dir, y, 0);
  } else {
    arrowhead(solid, tip, dir, y);
  }
  if (!pending) hexRing(solid, last, y - 0.012, 0.66, 0.76);
  return { mode, pending, solid, flow, flowAlong };
}

/**
 * Everything about a trace list that changes the drawn routes (geometry and
 * side colour). Callers rebuild trace arrays on unrelated state updates; the
 * scene keys its buffers on this so those rebuilds upload nothing.
 */
export function routeSignature(traces: readonly IMovementTrace[]): string {
  return traces
    .map(
      (trace) =>
        `${trace.id}|${traceColour(trace)}|${movementTraceGait(trace)}|` +
        `${trace.draft === true ? 'p' : 'c'}|` +
        `${trace.backwardLegs?.join() ?? ''}|` +
        trace.path.map(coordToKey).join(';'),
    )
    .join('/');
}

// ---------------------------------------------------------------- lines

function groundLine(hexes: readonly IBoardHex3D[]): Vertex[] {
  const line: Vertex[] = [
    [hexes[0].world.x, surface(hexes[0]), hexes[0].world.z],
  ];
  for (let i = 1; i < hexes.length; i += 1) {
    const a = hexes[i - 1];
    const b = hexes[i];
    const ya = surface(a);
    const yb = surface(b);
    if (ya !== yb) {
      // Shared edge midpoint, nudged toward whichever hex is lower.
      const length = Math.hypot(b.world.x - a.world.x, b.world.z - a.world.z);
      const toward = ((ya < yb ? -1 : 1) * RISER_SETBACK) / length;
      const mx = (a.world.x + b.world.x) / 2 + (b.world.x - a.world.x) * toward;
      const mz = (a.world.z + b.world.z) / 2 + (b.world.z - a.world.z) * toward;
      line.push([mx, ya, mz], [mx, yb, mz]);
    }
    line.push([b.world.x, surface(b), b.world.z]);
  }
  return line;
}

function jumpLine(hexes: readonly IBoardHex3D[]): Vertex[] {
  const first = hexes[0];
  const last = hexes[hexes.length - 1];
  const steps = (hexes.length - 1) * JUMP_STEPS_PER_HEX;
  const ceiling = Math.max(...hexes.map(surface));
  const line: Vertex[] = [];
  for (let s = 0; s <= steps; s += 1) {
    const t = s / steps;
    const span = t * (hexes.length - 1);
    const i = Math.min(hexes.length - 2, Math.floor(span));
    const f = span - i;
    const a = hexes[i];
    const b = hexes[i + 1];
    const base = surface(first) + (surface(last) - surface(first)) * t;
    // Clear every hex under the arc, then add the parabola on top.
    const clearance = Math.max(0, ceiling - base) * Math.sin(Math.PI * t);
    line.push([
      a.world.x + (b.world.x - a.world.x) * f,
      base + clearance + JUMP_APEX * 4 * t * (1 - t),
      a.world.z + (b.world.z - a.world.z) * f,
    ]);
  }
  return line;
}

function trimEnd(line: readonly Vertex[], amount: number): Vertex[] {
  const out = [...line];
  let remaining = amount;
  while (out.length > 1) {
    const end = out[out.length - 1];
    const prev = out[out.length - 2];
    const horizontal = Math.hypot(end[0] - prev[0], end[2] - prev[2]);
    if (horizontal > remaining) {
      const t = 1 - remaining / horizontal;
      out[out.length - 1] = [
        prev[0] + (end[0] - prev[0]) * t,
        prev[1] + (end[1] - prev[1]) * t,
        prev[2] + (end[2] - prev[2]) * t,
      ];
      return out;
    }
    remaining -= horizontal;
    out.pop();
  }
  return out;
}

/** The shaft of a walked route, leg by leg; leg n enters hex n of the path. */
function shaftLegs(
  line: readonly Vertex[],
  hexes: readonly IBoardHex3D[],
): { readonly leg: number; readonly points: readonly Vertex[] }[] {
  const legs: { leg: number; points: Vertex[] }[] = [];
  let points = [line[0]];
  for (const point of line.slice(1)) {
    points.push(point);
    const { world } = hexes[legs.length + 1];
    if (point[0] !== world.x || point[2] !== world.z) continue;
    legs.push({ leg: legs.length + 1, points });
    points = [point];
  }
  // The shaft ends short of the last hex.
  if (points.length > 1) legs.push({ leg: legs.length + 1, points });
  return legs;
}

/** The runs of a broken line, in the dash of the Tabletop. */
function dashes(line: readonly Vertex[]): Vertex[][] {
  const [on, off] = BACKWARD_DASH.map((length) => length / HEX_SIZE);
  const runs: Vertex[][] = [];
  let run: Vertex[] | null = [line[0]];
  let left = on;
  for (let i = 1; i < line.length; i += 1) {
    let from = line[i - 1];
    const to = line[i];
    let length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
    while (length > left) {
      const t = left / length;
      const at: Vertex = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
        from[2] + (to[2] - from[2]) * t,
      ];
      length -= left;
      from = at;
      if (run) runs.push([...run, at]);
      run = run ? null : [at];
      left = run ? on : off;
    }
    left -= length;
    run?.push(to);
  }
  if (run && run.length > 1) runs.push(run);
  return runs;
}

// ---------------------------------------------------------------- shapes

function pushQuad(
  out: number[],
  a: Vertex,
  b: Vertex,
  c: Vertex,
  d: Vertex,
): void {
  out.push(...a, ...b, ...c, ...a, ...c, ...d);
}

/**
 * Flat ribbon along a polyline. Risers (segments with no horizontal run) take
 * the width of the segment before them so a step reads as a wall.
 */
function ribbon(
  line: readonly Vertex[],
  out: number[],
  along: number[] | null,
): void {
  let distance = 0;
  let side = { x: 0, z: 1 };
  for (let i = 1; i < line.length; i += 1) {
    const a = line[i - 1];
    const b = line[i];
    const run = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (run > 1e-6) {
      side = { x: -(b[2] - a[2]) / run, z: (b[0] - a[0]) / run };
    }
    const w = HALF_WIDTH;
    const at = (p: Vertex, s: number): Vertex => [
      p[0] + side.x * w * s,
      p[1],
      p[2] + side.z * w * s,
    ];
    const step = run + Math.abs(b[1] - a[1]);
    pushQuad(out, at(a, -1), at(a, 1), at(b, 1), at(b, -1));
    if (along) {
      const d0 = distance;
      const d1 = distance + step;
      along.push(d0, d0, d1, d0, d1, d1);
    }
    distance += step;
  }
}

function ring(
  out: number[],
  x: number,
  y: number,
  z: number,
  inner: number,
  outer: number,
  segments: number,
): void {
  for (let i = 0; i < segments; i += 1) {
    const a = (i * Math.PI * 2) / segments;
    const b = ((i + 1) * Math.PI * 2) / segments;
    const p = (angle: number, r: number): Vertex => [
      x + Math.cos(angle) * r,
      y,
      z + Math.sin(angle) * r,
    ];
    pushQuad(out, p(a, inner), p(b, inner), p(b, outer), p(a, outer));
  }
}

/** Hex outline matching the terrain prism corners (flat-top, size 1). */
function hexRing(
  out: number[],
  hex: IBoardHex3D,
  y: number,
  inner: number,
  outer: number,
): void {
  ring(out, hex.world.x, y, hex.world.z, inner, outer, 6);
}

interface IFlat {
  readonly x: number;
  readonly z: number;
}

function arrowhead(out: number[], tip: IFlat, dir: IFlat, y: number): void {
  const back = 0.3;
  const half = 0.17;
  out.push(
    tip.x,
    y,
    tip.z,
    tip.x - dir.x * back - dir.z * half,
    y,
    tip.z - dir.z * back + dir.x * half,
    tip.x - dir.x * back + dir.z * half,
    y,
    tip.z - dir.z * back - dir.x * half,
  );
}

/** One open V, `offset` behind the tip. */
function chevron(
  out: number[],
  tip: IFlat,
  dir: IFlat,
  y: number,
  offset: number,
): void {
  const point = (back: number, lateral: number): Vertex => [
    tip.x - dir.x * (offset + back) - dir.z * lateral,
    y,
    tip.z - dir.z * (offset + back) + dir.x * lateral,
  ];
  const depth = 0.22;
  const half = 0.19;
  const thick = 0.09;
  for (const s of [1, -1]) {
    pushQuad(
      out,
      point(0, 0),
      point(depth, half * s),
      point(depth + thick, half * s),
      point(thick, 0),
    );
  }
}

/** Open diamond on the landing hex: a jump lands rather than arrives. */
function landingDiamond(out: number[], hex: IBoardHex3D, y: number): void {
  const corners = [0, 1, 2, 3].map((k) => (Math.PI / 2) * k + Math.PI / 4);
  for (let k = 0; k < 4; k += 1) {
    const a = corners[k];
    const b = corners[(k + 1) % 4];
    const p = (angle: number, r: number): Vertex => [
      hex.world.x + Math.cos(angle) * r,
      y,
      hex.world.z + Math.sin(angle) * r,
    ];
    pushQuad(out, p(a, 0.26), p(b, 0.26), p(b, 0.38), p(a, 0.38));
  }
}
