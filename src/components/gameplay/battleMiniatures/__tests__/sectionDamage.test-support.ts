/**
 * Triangle geometry for the section-damage proof: what the board draws, put
 * back into the body's own units, what a cut table says must leave it, and
 * where it is open. The cut test is written out again here on purpose. A
 * proof that asked the cutter where it cuts would agree with any cut.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import type { ISectionCut } from '../../miniatureHierarchy/hardpoints';
import type { SectionId } from '../../miniatureHierarchy/sectionHierarchy';
import type { IMechPart } from '../../tabletop/mechKitParts';

import { SectionCutMode } from '../../miniatureHierarchy/hardpoints';

export type Point = readonly [number, number, number];
export type Segment = readonly [Point, Point];

export interface ITriangle {
  readonly group: string;
  readonly points: readonly [Point, Point, Point];
}

/** Body units (the bodies stand about 54 tall). The cut test says nothing
 * about a triangle closer than this to a plane or a box face. */
const MARGIN = 0.05;
/** A board vertex comes back from its part's box well within this. */
const SAME_POINT = 0.001;
/** A point this close to a triangle or an edge lies on it. A cap can lie
 * 0.005 from a removed piece, so this stays below that. */
const ON_SURFACE = 0.002;

// Held here because a global read is slow inside Jest's sandbox, and these
// run some hundred million times.
const { abs, floor, max, min, sqrt } = Math;

/** The triangles of drawn parts in body units, wound as the file had them. */
export function trianglesOf(
  parts: readonly IMechPart[],
  scale: number,
): ITriangle[] {
  const triangles: ITriangle[] = [];
  for (const part of parts) {
    const { positions, indices } = part.skin!;
    const point = (i: number): Point => [
      (part.center[0] + positions[3 * i] * part.size[0]) / scale,
      (part.center[1] + positions[3 * i + 1] * part.size[1]) / scale,
      (part.center[2] + positions[3 * i + 2] * part.size[2]) / scale,
    ];
    for (let i = 0; i < indices.length; i += 3)
      triangles.push({
        group: part.group,
        points: [
          point(indices[i]),
          point(indices[i + 2]),
          point(indices[i + 1]),
        ],
      });
  }
  return triangles;
}

const centreOf = ({ points: [a, b, c] }: ITriangle): Point => [
  (a[0] + b[0] + c[0]) / 3,
  (a[1] + b[1] + c[1]) / 3,
  (a[2] + b[2] + c[2]) / 3,
];

const length = (x: number, y: number, z: number) => sqrt(x * x + y * y + z * z);

/** Numbers points, giving those within `SAME_POINT` the same number. */
function welder() {
  const cells = new Map<number, number[]>();
  const points: Point[] = [];
  const size = SAME_POINT * 16;
  const cell = (v: number) => floor(v / size) + 10000;
  const key = (x: number, y: number, z: number) => (x * 2e4 + y) * 2e4 + z;
  const id = (p: Point): number => {
    const [px, py, pz] = p;
    const x1 = cell(px + SAME_POINT);
    const y1 = cell(py + SAME_POINT);
    const z1 = cell(pz + SAME_POINT);
    for (let x = cell(px - SAME_POINT); x <= x1; x++)
      for (let y = cell(py - SAME_POINT); y <= y1; y++)
        for (let z = cell(pz - SAME_POINT); z <= z1; z++)
          for (const n of cells.get(key(x, y, z)) ?? [])
            if (
              abs(points[n][0] - px) <= SAME_POINT &&
              abs(points[n][1] - py) <= SAME_POINT &&
              abs(points[n][2] - pz) <= SAME_POINT
            )
              return n;
    const n = points.push(p) - 1;
    const own = key(cell(px), cell(py), cell(pz));
    const list = cells.get(own);
    if (list) list.push(n);
    else cells.set(own, [n]);
    return n;
  };
  return { id, points };
}

/**
 * The mean triangle centre of the connected piece each triangle belongs to,
 * pieces being joined within a group. A shell cut takes or leaves a whole
 * piece by that point.
 */
function pieceCentres(triangles: readonly ITriangle[]): Point[] {
  const welds = { upper: welder(), lower: welder() };
  const parent: number[] = [];
  const nodes = new Map<string, number>();
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const first = triangles.map(({ group, points }) => {
    const weld = welds[group as keyof typeof welds];
    const [a, b, c] = points.map((p) => {
      const at = group + weld.id(p);
      let node = nodes.get(at);
      if (node === undefined) {
        node = parent.push(parent.length) - 1;
        nodes.set(at, node);
      }
      return node;
    });
    parent[find(a)] = find(b);
    parent[find(b)] = find(c);
    return a;
  });
  const sums = new Map<number, [number, number, number, number]>();
  triangles.forEach((triangle, i) => {
    const root = find(first[i]);
    const sum = sums.get(root) ?? [0, 0, 0, 0];
    const centre = centreOf(triangle);
    for (let d = 0; d < 3; d++) sum[d] += centre[d];
    sum[3]++;
    sums.set(root, sum);
  });
  return first.map((node) => {
    const [x, y, z, n] = sums.get(find(node))!;
    return [x / n, y / n, z / n];
  });
}

/** Distance past the cut plane, positive on the side the cut removes. */
const past = (p: Point, { plane: { point, normal } }: ISectionCut) =>
  ((p[0] - point[0]) * normal[0] +
    (p[1] - point[1]) * normal[1] +
    (p[2] - point[2]) * normal[2]) /
  length(...(normal as Point));

/** Inside the cut's box grown by `grow` (shrunk when negative). */
const boxed = (p: Point, { bounds }: ISectionCut, grow: number) =>
  !bounds ||
  p.every((v, d) => v >= bounds.lo[d] - grow && v <= bounds.hi[d] + grow);

/** Whether a cut clearly takes a triangle, and whether it may touch it. */
function judge(triangle: ITriangle, piece: Point, cut: ISectionCut) {
  if (cut.mode === SectionCutMode.REMOVE_SHELLS)
    return {
      taken: past(piece, cut) > MARGIN && boxed(piece, cut, -MARGIN),
      touched: !(past(piece, cut) < -MARGIN || !boxed(piece, cut, MARGIN)),
    };
  const centre = centreOf(triangle);
  const corners = triangle.points;
  const { bounds } = cut;
  const beside =
    !!bounds &&
    [0, 1, 2].some(
      (d) =>
        corners.every((p) => p[d] < bounds.lo[d] - MARGIN) ||
        corners.every((p) => p[d] > bounds.hi[d] + MARGIN),
    );
  return {
    // Without `clipBounds` the box only picks triangles by their corners,
    // so only one lying wholly in the box is certainly cut.
    taken:
      past(centre, cut) > MARGIN &&
      boxed(centre, cut, -MARGIN) &&
      (cut.clipBounds === true || corners.every((p) => boxed(p, cut, -MARGIN))),
    touched: !(beside || corners.every((p) => past(p, cut) < -MARGIN)),
  };
}

/** Distance from a point to the segment, and how far along it. */
function toSegment(p: Point, [a, b]: Segment) {
  const x = b[0] - a[0];
  const y = b[1] - a[1];
  const z = b[2] - a[2];
  const along =
    ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) /
    (x * x + y * y + z * z);
  const t = max(0, min(1, along));
  const distance = length(
    p[0] - a[0] - t * x,
    p[1] - a[1] - t * y,
    p[2] - a[2] - t * z,
  );
  return { along, distance };
}

/** Whether a point lies on a triangle: near its plane and inside its three
 * sides, or near one of them. */
function lies(p: Point, { points: [a, b, c] }: ITriangle): boolean {
  for (let d = 0; d < 3; d++)
    if (
      p[d] < min(a[d], b[d], c[d]) - ON_SURFACE ||
      p[d] > max(a[d], b[d], c[d]) + ON_SURFACE
    )
      return false;
  const sides = [
    [a, b],
    [b, c],
    [c, a],
  ] as const;
  const u = [0, 1, 2].map((d) => b[d] - a[d]);
  const v = [0, 1, 2].map((d) => c[d] - a[d]);
  const n = [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const size = length(n[0], n[1], n[2]);
  if (size > 0) {
    const height =
      [0, 1, 2].reduce((sum, d) => sum + (p[d] - a[d]) * n[d], 0) / size;
    if (abs(height) > ON_SURFACE) return false;
    const inside = sides.every(([from, to]) => {
      const e = [0, 1, 2].map((d) => to[d] - from[d]);
      const w = [0, 1, 2].map((d) => p[d] - from[d]);
      return (
        (e[1] * w[2] - e[2] * w[1]) * n[0] +
          (e[2] * w[0] - e[0] * w[2]) * n[1] +
          (e[0] * w[1] - e[1] * w[0]) * n[2] >=
        0
      );
    });
    if (inside) return true;
  }
  return sides.some((side) => toSegment(p, side).distance <= ON_SURFACE);
}

/** Adds walks of an edge: positive one way, negative the other. */
function walk(walks: Map<number, number>, a: number, b: number, n: number) {
  if (a === b) return;
  const key = a < b ? a * 4e6 + b : b * 4e6 + a;
  walks.set(key, (walks.get(key) ?? 0) + (a < b ? n : -n));
}

const unbalanced = (walks: Map<number, number>) =>
  [...walks]
    .filter(([, balance]) => balance)
    .map(([key, balance]) => ({
      a: floor(key / 4e6),
      b: key % 4e6,
      balance,
    }));

/**
 * The open rim of a drawing: each edge walked more often one way than the
 * other, over all paints and both groups. An edge is first split at every
 * rim point lying on it, so two triangles against one longer side close.
 */
function openRim(
  corners: readonly (readonly number[])[],
  points: readonly Point[],
): Segment[] {
  const walks = new Map<number, number>();
  for (const [a, b, c] of corners) {
    walk(walks, a, b, 1);
    walk(walks, b, c, 1);
    walk(walks, c, a, 1);
  }
  const open = unbalanced(walks);
  const ends = [...new Set(open.flatMap(({ a, b }) => [a, b]))].sort(
    (a, b) => points[a][0] - points[b][0],
  );
  const stitched = new Map<number, number>();
  for (const { a, b, balance } of open) {
    const lo = min(points[a][0], points[b][0]) - SAME_POINT;
    const hi = max(points[a][0], points[b][0]) + SAME_POINT;
    let first = 0;
    for (let end = ends.length; first < end; ) {
      const middle = (first + end) >> 1;
      if (points[ends[middle]][0] < lo) first = middle + 1;
      else end = middle;
    }
    const on: [number, number][] = [];
    for (let i = first; i < ends.length && points[ends[i]][0] <= hi; i++) {
      const n = ends[i];
      if (n === a || n === b) continue;
      const { along, distance } = toSegment(points[n], [points[a], points[b]]);
      if (along > 0 && along < 1 && distance <= SAME_POINT) on.push([along, n]);
    }
    const chain = [a, ...on.sort(([x], [y]) => x - y).map(([, n]) => n), b];
    for (let i = 1; i < chain.length; i++)
      walk(stitched, chain[i - 1], chain[i], balance);
  }
  return unbalanced(stitched).map(({ a, b }) => [points[a], points[b]]);
}

export interface IDamage {
  /** Intact triangles the cuts of the omitted sections clearly take. */
  readonly taken: number;
  /** Of the taken triangles, how many are still drawn. */
  readonly stillDrawn: number;
  /** Intact triangles whose place is no longer drawn, on the model's left
   * (x below 0) and on its right. */
  readonly goneLeft: number;
  readonly goneRight: number;
  /** Triangles no cut of an omitted section comes near which are gone. */
  readonly lost: number;
  /** Length of open rim which does not run along the intact rim. */
  readonly newRim: number;
}

/** Holds an intact drawing and its cuts, and measures each damaged one. */
export function damageMeter(
  intact: readonly ITriangle[],
  cuts: readonly ISectionCut[],
) {
  const weld = welder();
  const cornersOf = (triangle: ITriangle) => triangle.points.map(weld.id);
  const nameOf = (group: string, [a, b, c]: readonly number[]) => {
    const lo = min(a, b, c);
    const hi = max(a, b, c);
    return group + lo + ',' + (a + b + c - lo - hi) + ',' + hi;
  };
  const corners = intact.map(cornersOf);
  const names = intact.map(({ group }, i) => nameOf(group, corners[i]));
  const intactRim = openRim(corners, weld.points);
  const pieces = pieceCentres(intact);
  const verdicts = intact.map((triangle, i) =>
    cuts
      .filter((cut) => cut.group === triangle.group)
      .map((cut) => ({
        section: cut.section,
        ...judge(triangle, pieces[i], cut),
      })),
  );

  // For each cut, the triangles no other cut of its section clearly takes.
  // Leaving that cut out leaves exactly these standing.
  const own = cuts.map(() => 0);
  for (const [i, triangle] of intact.entries()) {
    const takers = cuts.flatMap((cut, n) =>
      cut.group === triangle.group && judge(triangle, pieces[i], cut).taken
        ? [n]
        : [],
    );
    for (const n of takers)
      if (takers.every((m) => m === n || cuts[m].section !== cuts[n].section))
        own[n]++;
  }

  const measure = (
    drawn: readonly ITriangle[],
    omitted: readonly SectionId[],
  ): IDamage => {
    const gone = new Set(omitted);
    const drawnCorners = drawn.map(cornersOf);
    const drawnNames = drawn.map(({ group }, i) =>
      nameOf(group, drawnCorners[i]),
    );
    const copies = new Map<string, number>();
    for (const name of drawnNames)
      copies.set(name, (copies.get(name) ?? 0) + 1);
    const taken: number[] = [];
    const untaken: number[] = [];
    intact.forEach((_, i) =>
      (verdicts[i].some((v) => v.taken && gone.has(v.section))
        ? taken
        : untaken
      ).push(i),
    );
    // A drawn triangle that is an intact one is paired with it, those that
    // stay first. The rest are cut pieces and caps.
    const paired = new Set<number>();
    for (const i of [...untaken, ...taken]) {
      const left = copies.get(names[i]);
      if (!left) continue;
      copies.set(names[i], left - 1);
      paired.add(i);
    }
    const untouched = untaken.filter(
      (i) => !verdicts[i].some((v) => v.touched && gone.has(v.section)),
    );
    // A drawing moved as a whole pairs with nothing, and the searches below
    // would then compare every triangle with every other.
    const inPlace = untouched.filter((i) => paired.has(i)).length;
    if (inPlace * 2 < untouched.length)
      throw new Error(
        `the drawing has moved: with ${omitted.join()} lost, ${inPlace} of the ${untouched.length} triangles no cut comes near are drawn as they were`,
      );
    const made = drawn.filter((_, i) => copies.get(drawnNames[i]));
    const on = (triangles: readonly ITriangle[], i: number) => {
      const centre = centreOf(intact[i]);
      return triangles.some(
        (t) => t.group === intact[i].group && lies(centre, t),
      );
    };
    const staying = untaken.map((i) => intact[i]);
    // A cap lies flat in the plane of its cut, and may close over the place
    // of a removed piece which was sunk into the wall there.
    const planes = cuts.filter((cut) => gone.has(cut.section));
    const open = made.filter(
      (t) =>
        !planes.some((cut) =>
          t.points.every((p) => abs(past(p, cut)) <= ON_SURFACE),
        ),
    );
    const rim = openRim(drawnCorners, weld.points);
    // A boxed cut also splits triangles on its plane outside its box, on
    // either side of the body. Their place is still drawn.
    const missing = (i: number) => !paired.has(i) && !on(made, i);
    const gonePlaces = intact.flatMap((triangle, i) =>
      missing(i) ? [centreOf(triangle)[0]] : [],
    );
    return {
      taken: taken.length,
      goneLeft: gonePlaces.filter((x) => x < 0).length,
      goneRight: gonePlaces.filter((x) => x > 0).length,
      stillDrawn: taken.filter(
        (i) => paired.has(i) || (on(open, i) && !on(staying, i)),
      ).length,
      lost: untouched.filter(missing).length,
      newRim: rim.reduce((sum, [a, b]) => {
        const middle: Point = [
          (a[0] + b[0]) / 2,
          (a[1] + b[1]) / 2,
          (a[2] + b[2]) / 2,
        ];
        return intactRim.some(
          (s) => toSegment(middle, s).distance <= ON_SURFACE,
        )
          ? sum
          : sum + length(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      }, 0),
    };
  };
  return { measure, own };
}
