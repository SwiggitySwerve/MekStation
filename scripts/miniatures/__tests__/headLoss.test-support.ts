/**
 * Read a damaged miniature the way a player sees it: gaps in the skin, visor
 * glass and helmet armor left standing over the stump. Shared by the tests
 * that prove what a head loss removes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { ILooseRule } from '../gallery/loosePieces';

type Mesh = readonly IMiniatureSurface[];

/** How the body tests read loose pieces: the upper group alone, held up only
 * by its long shells. */
export const UPPER_HULL: ILooseRule = { group: G.Upper, longShellsOnly: true };

type Point = readonly number[];

const minus = (a: Point, b: Point): number[] => a.map((n, k) => n - b[k]);
const dot = (a: Point, b: Point): number =>
  a.reduce((sum, n, k) => sum + n * b[k], 0);

interface IRim {
  readonly from: Point;
  readonly to: Point;
  /** Faces running from `from` to `to`, beyond those running back. */
  readonly surplus: number;
}

/** A text key per vertex, kept with its array: a cut hands most surfaces on
 * unchanged, and making the keys is most of the cost of reading the rims. */
const keyed = new WeakMap<Float32Array, readonly string[]>();

function vertexKeys(positions: Float32Array): readonly string[] {
  let keys = keyed.get(positions);
  if (!keys) {
    keys = Array.from({ length: positions.length / 3 }, (_, v) =>
      [0, 1, 2].map((k) => positions[3 * v + k].toFixed(4)).join(),
    );
    keyed.set(positions, keys);
  }
  return keys;
}

/** Edges whose faces do not run both ways equally often: the rims of holes.
 * Two faces running the same way cannot close each other's opening. */
function rims(mesh: Mesh, group: G): Map<string, IRim> {
  const edges = new Map<
    string,
    { net: number; positions: Float32Array; low: number; high: number }
  >();
  for (const { group: owner, positions, indices } of mesh) {
    if (owner !== group) continue;
    const keys = vertexKeys(positions);
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i],
        b = indices[i + 1],
        c = indices[i + 2];
      if (keys[a] === keys[b] || keys[b] === keys[c] || keys[c] === keys[a])
        continue;
      for (let side = 0; side < 3; side += 1) {
        const from = side === 0 ? a : side === 1 ? b : c;
        const to = side === 0 ? b : side === 1 ? c : a;
        const forward = keys[from] < keys[to];
        const low = forward ? from : to;
        const high = forward ? to : from;
        const key = keys[low] + '|' + keys[high];
        const net = (edges.get(key)?.net ?? 0) + (forward ? 1 : -1);
        edges.set(key, { net, positions, low, high });
      }
    }
  }
  const out = new Map<string, IRim>();
  for (const [key, { net, positions, low, high }] of edges) {
    if (!net) continue;
    const [from, to] = (net > 0 ? [low, high] : [high, low]).map((v) =>
      Array.from(positions.subarray(3 * v, 3 * v + 3)),
    );
    out.set(key, { from, to, surplus: Math.abs(net) });
  }
  return out;
}

const sameWay = (a: IRim, b: IRim): boolean =>
  dot(minus(a.to, a.from), minus(b.to, b.from)) > 0;

/** Reads other rims along the line of one: where they start and end on it, and
 * whether they lie on it at all. */
function lineOf({ from, to }: IRim) {
  const along = minus(to, from);
  const length = Math.hypot(...along);
  const unit = along.map((n) => n / length);
  const at = (p: Point) => dot(minus(p, from), unit);
  const beside = (p: Point) =>
    Math.hypot(
      ...minus(
        minus(p, from),
        unit.map((n) => n * at(p)),
      ),
    ) < 0.004;
  const near = (other: IRim) => beside(other.from) && beside(other.to);
  return { length, at, near };
}

/** An opening shorter than this along one rim is too small to see. */
const SHORTEST = 0.004;

/** Rims of `mesh` that `before` did not have. A cut can split one long edge
 * into pieces that still meet it, or shorten the rim of a hole that was
 * already there; neither opens a gap. So faces are counted along each stretch
 * of a new rim, those running back against those running with it, and only
 * more open faces than before make a gap. Returns the open length of each gap
 * by the two ends of its rim. Another skin can close part of a rim, and rims
 * that are open along the same stretch share its length. */
export function gapLengths(
  before: Mesh,
  mesh: Mesh,
  group: G,
): Map<string, number> {
  const [old, now] = [rims(before, group), rims(mesh, group)];
  const kept = (rim: IRim, other?: IRim) =>
    other && sameWay(other, rim) && other.surplus >= rim.surplus;
  const lost = [...old].flatMap(([key, rim]) =>
    kept(rim, now.get(key)) ? [] : [rim],
  );
  const suspects = new Map<IRim, ReturnType<typeof lineOf>>();
  for (const [key, rim] of now) {
    const line = lineOf(rim);
    // An unchanged rim can only open where one that ran back along it is gone.
    if (
      !kept(rim, old.get(key)) ||
      lost.some((other) => line.near(other) && !sameWay(other, rim))
    )
      suspects.set(rim, line);
  }
  const gaps = new Map<string, number>();
  for (const [key, rim] of now) {
    const line = suspects.get(rim);
    if (!line) continue;
    const { at, length, near } = line;
    const runs = (all: Map<string, IRim>) =>
      [...all.values()].filter(near).map((other) => {
        const [start, end] = [at(other.from), at(other.to)];
        const withRim = sameWay(other, rim);
        return {
          start: Math.min(start, end),
          end: Math.max(start, end),
          faces: withRim ? other.surplus : -other.surplus,
          shares: withRim && suspects.has(other),
        };
      });
    const [had, has] = [runs(old), runs(now)];
    const over = (all: typeof has, x: number) =>
      all.filter(({ start, end }) => start <= x && x <= end);
    const faces = (all: typeof has) => all.reduce((n, run) => n + run.faces, 0);
    const stops = [...had, ...has]
      .flatMap(({ start, end }) => [start, end])
      .concat(0, length)
      .filter((x) => x >= 0 && x <= length)
      .sort((a, b) => a - b);
    let [bare, share, open] = [0, 0, 0];
    const finish = () => {
      if (bare > SHORTEST) open += share;
      [bare, share] = [0, 0];
    };
    for (let i = 1; i < stops.length; i++) {
      const step = stops[i] - stops[i - 1];
      // Two rims that meet here both end here, give or take a rounding step.
      if (step < 1e-5) continue;
      const middle = (stops[i - 1] + stops[i]) / 2;
      const here = over(has, middle);
      if (faces(here) > Math.max(0, faces(over(had, middle)))) {
        bare += step;
        const sharing = here.filter(
          ({ shares, start: a, end: b }) => shares && b - a > SHORTEST,
        );
        share += step / Math.max(1, sharing.length);
      } else finish();
    }
    finish();
    if (open) gaps.set(key, open);
  }
  return gaps;
}

/** The rims of `gapLengths`, each by its two ends. */
export function newGaps(before: Mesh, mesh: Mesh, group: G): string[] {
  return [...gapLengths(before, mesh, group).keys()];
}

/** Triangles of the cockpit glass around the head. A released model has its
 * weapons fused in, and their lenses use the same material as the visor. */
export function visorTriangles(mesh: Mesh, head: ISectionCutBounds): number {
  const near = (x: number, k: number) =>
    x > head.lo[k] - 1 && x < head.hi[k] + 1;
  let count = 0;
  for (const { material, positions, indices } of mesh) {
    if (material !== M.Eye) continue;
    for (let i = 0; i < indices.length; i += 3)
      if ([0, 1, 2].every((k) => near(positions[3 * indices[i] + k], k)))
        count += 1;
  }
  return count;
}

/** How far the highest surface inside a column stands above a ceiling that
 * depends only on depth. Negative when everything stays below it. */
export function heightOver(
  mesh: Mesh,
  group: G,
  column: ISectionCutBounds,
  ceiling: (y: number) => number,
): number {
  let over = -Infinity;
  for (const s of mesh) {
    if (s.group !== group) continue;
    for (const v of s.indices) {
      const p = [0, 1, 2].map((k) => s.positions[3 * v + k]);
      if (p.every((x, k) => x > column.lo[k] && x < column.hi[k]))
        over = Math.max(over, p[2] - ceiling(p[1]));
    }
  }
  return over;
}
