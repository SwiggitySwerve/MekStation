/**
 * Pieces of a planar trim: where each shell triangle lies against the plane,
 * which flat patches go with a piece, and which pieces the selection box
 * takes. The rules are documented in `trim.ts`.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IPlaneFrame } from './trimCap';

import {
  TrimBoxFrame,
  TrimError,
  TrimFailure,
  type ITrimBox,
  type ITrimPiece,
  type TrimVec,
} from './trimTypes';

export enum Side {
  Below,
  Above,
  Cross,
  On,
}

const fmt = (p: ArrayLike<number>): string =>
  '[' + Array.from(p, (v) => v.toFixed(3)).join(', ') + ']';

/** Twice the area of a triangle of source points, in float64. */
export function area2(
  P: Float32Array,
  a: number,
  b: number,
  c: number,
): number {
  const ux = P[3 * b] - P[3 * a],
    uy = P[3 * b + 1] - P[3 * a + 1],
    uz = P[3 * b + 2] - P[3 * a + 2];
  const vx = P[3 * c] - P[3 * a],
    vy = P[3 * c + 1] - P[3 * a + 1],
    vz = P[3 * c + 2] - P[3 * a + 2];
  return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
}

/** The plane crossing of edge a-b, computed from the lower id so both
 * neighbours get the same float32 point. */
export function cutPoint(
  P: Float32Array,
  d: Float64Array,
  a: number,
  b: number,
): [number, number, number] {
  const p = Math.min(a, b),
    q = Math.max(a, b);
  const t = d[p] / (d[p] - d[q]);
  return [0, 1, 2].map((k) =>
    Math.fround(P[3 * p + k] + t * (P[3 * q + k] - P[3 * p + k])),
  ) as [number, number, number];
}

/** A connected patch of in-plane triangles joins piece p when every edge it
 * shares with the rest of the shell borders only piece p. */
export function joinCoplanarPatches(
  count: number,
  C: Uint32Array,
  side: Uint8Array,
  collapsed: Uint8Array,
  pieceOf: Int32Array,
  edges: Map<number, number[]>,
  edgeKey: (a: number, b: number) => number,
): void {
  const flat = (k: number) => side[k] === Side.On && !collapsed[k];
  const parent = Int32Array.from({ length: count }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  const sides = (k: number) =>
    [0, 1, 2].map(
      (c) => edges.get(edgeKey(C[3 * k + c], C[3 * k + ((c + 1) % 3)]))!,
    );
  for (let k = 0; k < count; k++)
    if (flat(k))
      for (const list of sides(k))
        for (const m of list) if (flat(m)) parent[find(m)] = find(k);
  // Verdict per patch root: -1 undecided, -2 stays, else the piece.
  const join = new Int32Array(count).fill(-1);
  for (let k = 0; k < count; k++) {
    if (!flat(k)) continue;
    const r = find(k);
    if (join[r] === -2) continue;
    for (const list of sides(k)) {
      const outside = list.filter((m) => !flat(m));
      if (list.length === 1) join[r] = -2;
      for (const m of outside) {
        const p = side[m] === Side.Above ? pieceOf[m] : -2;
        if (p === -2 || (join[r] >= 0 && join[r] !== p)) join[r] = -2;
        else if (join[r] === -1) join[r] = p;
      }
      if (join[r] === -2) break;
    }
  }
  for (let k = 0; k < count; k++)
    if (flat(k) && join[find(k)] >= 0) pieceOf[k] = join[find(k)];
}

export interface IPieceInput {
  readonly P: Float32Array;
  /** Welded corners of the shell's triangles, three per triangle. */
  readonly C: Uint32Array;
  /** Snapped signed distance per vertex. */
  readonly d: Float64Array;
  readonly side: Uint8Array;
  /** Piece per shell triangle, -1 for none. */
  readonly pieceOf: Int32Array;
  readonly pieces: number;
  readonly box: ITrimBox;
  readonly frame: IPlaneFrame;
}

export interface IPieceSelection {
  /** 1 = removed, 0 = untouched, per piece. */
  readonly verdict: readonly number[];
  readonly report: readonly ITrimPiece[];
}

/** Judge each piece by its points (corners of its removable triangles and
 * its cut points) against the box, and fail on a straddled piece or an
 * empty selection, naming the pieces' world bounds. */
export function selectPieces(input: IPieceInput): IPieceSelection {
  const { P, C, d, side, pieceOf, pieces, box, frame } = input;
  const lo = new Float64Array(3 * pieces).fill(Infinity);
  const hi = new Float64Array(3 * pieces).fill(-Infinity);
  const counts = new Uint32Array(pieces);
  const points = new Uint32Array(pieces),
    held = new Uint32Array(pieces);
  const inPlane = box.frame === TrimBoxFrame.Plane;
  const [ox, oy, oz] = frame.origin,
    [nx, ny, nz] = frame.normal,
    [ux, uy, uz] = frame.u,
    [vx, vy, vz] = frame.v;
  const include = (p: number, x: number, y: number, z: number) => {
    const q = [x, y, z];
    const dx = x - ox,
      dy = y - oy,
      dz = z - oz;
    const b = inPlane
      ? [
          dx * ux + dy * uy + dz * uz,
          dx * vx + dy * vy + dz * vz,
          dx * nx + dy * ny + dz * nz,
        ]
      : q;
    let inBox = true;
    for (let a = 0; a < 3; a++) {
      lo[3 * p + a] = Math.min(lo[3 * p + a], q[a]);
      hi[3 * p + a] = Math.max(hi[3 * p + a], q[a]);
      if (b[a] < box.lo[a] || b[a] > box.hi[a]) inBox = false;
    }
    points[p]++;
    if (inBox) held[p]++;
  };
  for (let k = 0; k < side.length; k++) {
    const p = pieceOf[k];
    if (p < 0) continue;
    counts[p]++;
    for (let c = 0; c < 3; c++) {
      const a = C[3 * k + c],
        b = C[3 * k + ((c + 1) % 3)];
      if (d[a] >= 0 || side[k] !== Side.Cross)
        include(p, P[3 * a], P[3 * a + 1], P[3 * a + 2]);
      if (d[a] * d[b] < 0) include(p, ...cutPoint(P, d, a, b));
    }
  }
  // In when every point is in the box, out when none is; a piece
  // with points on both sides is ambiguous.
  const verdict = Array.from({ length: pieces }, (_, p) =>
    held[p] === points[p] ? 1 : held[p] === 0 ? 0 : -1,
  );
  const bounds = (a: Float64Array, p: number) =>
    Array.from(a.subarray(3 * p, 3 * p + 3)) as unknown as TrimVec;
  const boxName =
    `${fmt(box.lo)} to ${fmt(box.hi)}` + (inPlane ? ' (plane frame)' : '');
  const describe = (p: number) =>
    `piece ${p} (${counts[p]} triangles, ${held[p]} of ${points[p]} points in the box) ${fmt(bounds(lo, p))} to ${fmt(bounds(hi, p))}`;
  const straddle = verdict.flatMap((v, p) => (v < 0 ? [p] : []));
  if (straddle.length)
    throw new TrimError(
      TrimFailure.Ambiguous,
      `The selection box ${boxName} cuts through ` +
        straddle.slice(0, 8).map(describe).join('; ') +
        '. Grow the box around the piece or shrink it clear of it.',
    );
  if (!verdict.includes(1))
    throw new TrimError(
      TrimFailure.NothingSelected,
      `No piece lies inside the selection box ${boxName}. Pieces on the removal side (world bounds): ` +
        [...Array(pieces).keys()]
          .sort((a, b) => counts[b] - counts[a] || a - b)
          .slice(0, 10)
          .map(describe)
          .join('; '),
    );
  return {
    verdict,
    report: verdict.map((v, p) => ({
      lo: bounds(lo, p),
      hi: bounds(hi, p),
      triangles: counts[p],
      removed: v === 1,
    })),
  };
}
