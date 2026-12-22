/**
 * Read a damaged miniature the way a player sees it: gaps in the skin, loose
 * pieces, visor glass and helmet armor left standing over the stump. Shared by
 * the tests that prove what a head loss removes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  type MechPartGroup,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { type IStripMesh, stripMesh } from '../gallery/stripMesh';
import { StripSupports } from '../gallery/stripSupports';

type Mesh = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

const span = (s: Shell): number => Math.max(...s.hi.map((h, k) => h - s.lo[k]));
const shellKey = (s: Shell): string =>
  [s.triangles.length, ...s.lo, ...s.hi].map((n) => n.toFixed(2)).join();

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

/** Edges whose faces do not run both ways equally often: the rims of holes.
 * Two faces running the same way cannot close each other's opening. */
function rims(mesh: Mesh, group: MechPartGroup): Map<string, IRim> {
  const balance = new Map<string, number>();
  const ends = new Map<string, readonly [Point, Point]>();
  for (const { group: owner, positions, indices } of mesh) {
    if (owner !== group) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((e) =>
        [0, 1, 2].map((k) => positions[3 * indices[i + e] + k]),
      );
      const keys = corners.map((p) => p.map((n) => n.toFixed(4)).join());
      if (new Set(keys).size < 3) continue;
      for (const [a, b] of [
        [0, 1],
        [1, 2],
        [2, 0],
      ]) {
        const forward = keys[a] < keys[b];
        const [low, high] = forward ? [a, b] : [b, a];
        const key = keys[low] + '|' + keys[high];
        balance.set(key, (balance.get(key) ?? 0) + (forward ? 1 : -1));
        ends.set(key, [corners[low], corners[high]]);
      }
    }
  }
  const out = new Map<string, IRim>();
  for (const [key, [low, high]] of ends) {
    const net = balance.get(key)!;
    if (net > 0) out.set(key, { from: low, to: high, surplus: net });
    if (net < 0) out.set(key, { from: high, to: low, surplus: -net });
  }
  return out;
}

const sameWay = (a: IRim, b: IRim): boolean =>
  dot(minus(a.to, a.from), minus(b.to, b.from)) > 0;

/** Rims of `mesh` that `before` did not have. A cut can split one long edge
 * into pieces that still meet it, or shorten the rim of a hole that was
 * already there; neither opens a gap. So faces are counted along each stretch
 * of a new rim, those running back against those running with it, and only
 * more open faces than before make a gap. Returns each gap by its two ends. */
export function newGaps(
  before: Mesh,
  mesh: Mesh,
  group: MechPartGroup,
): string[] {
  const [old, now] = [rims(before, group), rims(mesh, group)];
  const gaps: string[] = [];
  for (const [key, rim] of now) {
    const prior = old.get(key);
    if (prior && sameWay(prior, rim) && prior.surplus >= rim.surplus) continue;
    const { from, to } = rim;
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
    const runs = (all: Map<string, IRim>) =>
      [...all.values()]
        .filter((other) => beside(other.from) && beside(other.to))
        .map((other) => {
          const [start, end] = [at(other.from), at(other.to)];
          return {
            start: Math.min(start, end),
            end: Math.max(start, end),
            faces: sameWay(other, rim) ? other.surplus : -other.surplus,
          };
        });
    const [had, has] = [runs(old), runs(now)];
    const openAt = (all: typeof has, x: number) =>
      all
        .filter(({ start, end }) => start <= x && x <= end)
        .reduce((sum, { faces }) => sum + faces, 0);
    const stops = [...had, ...has]
      .flatMap(({ start, end }) => [start, end])
      .filter((x) => x >= 0 && x <= length)
      .sort((a, b) => a - b);
    let bare = 0;
    for (let i = 1; i < stops.length && bare <= 0.004; i++) {
      const middle = (stops[i - 1] + stops[i]) / 2;
      const opened = openAt(has, middle) > Math.max(0, openAt(had, middle));
      bare = opened ? bare + stops[i] - stops[i - 1] : 0;
    }
    if (bare > 0.004) gaps.push(key);
  }
  return gaps;
}

/** Connected pieces that reach no large part of the hull through touching or
 * nested pieces. Some prints already carry a few, so compare two states. */
export function loosePieces(mesh: Mesh, group: MechPartGroup): Set<string> {
  const parts = stripMesh(mesh, group);
  const contacts = new StripSupports(parts);
  const widest = Math.max(...parts.shells.map(span));
  const held = new Set(
    parts.shells.filter((s) => span(s) > 0.3 * widest).map((s) => s.id),
  );
  for (const id of held) {
    for (const next of contacts.neighbors(id)) held.add(next);
    for (const { id: other } of parts.shells) {
      if (held.has(other)) continue;
      if (contacts.embedded(other, id) || contacts.embedded(id, other))
        held.add(other);
    }
  }
  return new Set(parts.shells.filter((s) => !held.has(s.id)).map(shellKey));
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
  group: MechPartGroup,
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
