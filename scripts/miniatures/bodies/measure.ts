/**
 * Measurements of modelled meshes: bounds, connected shells, closedness.
 * winding() in ../gallery/shellWinding reads the same edge count for a gallery
 * shell and judges it otherwise: it tells holes from reversed faces, refuses
 * solids that meet at a point and takes solids that share an edge as one.
 */
import { connectedVertices } from '../articulation';
import { tallyEdges, type IEdgeUse } from '../gallery/edgeTally';
import { enumerateShells } from '../sourceShells';
import {
  add,
  areaVector,
  cross,
  dot,
  lerp,
  mul,
  sub,
  weldKey,
  type Mesh,
  type Vec3,
} from './mesh';

export { areaVector } from './mesh';

export interface IBounds {
  readonly lo: Vec3;
  readonly hi: Vec3;
  readonly size: Vec3;
}

export interface IShell extends IBounds {
  readonly mesh: Mesh;
}

export interface IMeshCheck {
  /** Edges not matched by an opposite edge; 0 for a closed mesh. */
  readonly open: number;
  /** Signed volume; positive when the faces point outward. */
  readonly volume: number;
  readonly triangles: number;
}

export function bounds(mesh: readonly (readonly Vec3[])[]): IBounds {
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const t of mesh)
    for (const p of t)
      for (let j = 0; j < 3; j++) {
        lo[j] = Math.min(lo[j], p[j]);
        hi[j] = Math.max(hi[j], p[j]);
      }
  return { lo, hi, size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]] };
}

/** The middle of a shell's box. */
export const middleOf = (mesh: Mesh): Vec3 => {
  const { lo, hi } = bounds(mesh);
  return lerp(lo, hi, 0.5);
};

export interface IWelded {
  readonly points: readonly Vec3[];
  /** Three for each triangle of the mesh. */
  readonly indices: readonly number[];
}

/** The triangle soup with one vertex for each stored place. */
export function weldCorners(mesh: Mesh): IWelded {
  const ids = new Map<string, number>();
  const points: Vec3[] = [];
  const indices = mesh.flatMap((t) =>
    t.map((p) => {
      const key = weldKey(p);
      let id = ids.get(key);
      if (id === undefined) {
        id = ids.size;
        ids.set(key, id);
        points.push(p);
      }
      return id;
    }),
  );
  return { points, indices };
}

/** Triangles that share vertices, one shell each, the shell with the most
 * triangles first. The gallery's source reader owns connectivity. */
export function shells(mesh: Mesh): IShell[] {
  const { points, indices } = weldCorners(mesh);
  return enumerateShells(
    Float32Array.from(points.flat()),
    Uint32Array.from(indices),
  )
    .map(({ triangles }) => triangles.map((i) => mesh[i]))
    .sort((a, b) => b.length - a.length)
    .map((group) => ({ mesh: group, ...bounds(group) }));
}

/** Edges of these triangles between two different vertices. */
const edgesOf = (
  { points, indices }: IWelded,
  triangles: Iterable<number>,
): IEdgeUse[] =>
  tallyEdges(indices, triangles, points.length).filter(
    ({ ends: [a, b] }) => a !== b,
  );

export function check(mesh: Mesh): IMeshCheck {
  const volume = mesh.reduce(
    (sum, [a, b, c]) => sum + dot(a, cross(b, c)) / 6,
    0,
  );
  const open = edgesOf(weldCorners(mesh), mesh.keys()).filter(
    ({ balance }) => balance !== 0,
  ).length;
  return { open, volume, triangles: mesh.length };
}

/** Volume for each unit of area up to which a closed mesh counts as flat: a
 * plate up to about two storage steps thick. Rounding can give a sheet without
 * thickness half of this. */
const FLAT = 1e-5;

/** How far in front of a face its side is looked at. A body is 100 tall, so a
 * thinner film, which may pass, cannot be seen. Rounding moves a face by a
 * thousandth of this. */
const HAIR = 0.01;

/** A patch is refused when more than about this area of it, or more than this
 * share, faces inside-out material. Where an artist's surface crosses itself in
 * a small fold it is less, too little to see. */
const SPECK = { area: 0.25, share: 0.01 };

/** Spots to look at: this many on each patch, and one more for each piece of
 * this area. The pieces are as small on a large patch, or a fault could fall
 * between two spots there. */
const SPOTS = { patch: 20, area: 0.025 };

/** How often a closed mesh lies round a point: 1 in a solid, 0 outside and in
 * a hollow, below 0 where it is inside out. Counts the triangles that a ray along
 * +X leaves through, less those it enters through. Seen along the ray, a point is
 * in a triangle when the edges to its +Y side turn round it. Triangles that share
 * an edge work out its place alike, so a ray through an edge is counted right.
 * Set up once for many points: the triangles are sorted into levels by height. */
export function windingAt(mesh: Mesh): (p: Vec3) => number {
  const { lo, size } = bounds(mesh);
  const count = Math.ceil(Math.sqrt(mesh.length));
  const level = (z: number): number =>
    Math.min(count - 1, Math.floor(((z - lo[2]) / size[2]) * count));
  const levels = Array.from({ length: count }, (): number[] => []);
  const boxes = new Float64Array(5 * mesh.length);
  mesh.forEach((t, face) => {
    const { lo: low, hi: high } = bounds([t]);
    boxes.set([high[0], low[1], high[1], low[2], high[2]], 5 * face);
    for (let i = level(low[2]); i <= level(high[2]); i++) levels[i].push(face);
  });
  /** 1 when the edge passes the point upward on its +Y side, -1 downward. */
  const turn = (a: Vec3, b: Vec3, y: number, z: number): number => {
    if (a[2] <= z === b[2] <= z) return 0;
    const [low, high] = a[2] < b[2] ? [a, b] : [b, a];
    const along = (z - low[2]) / (high[2] - low[2]);
    if (low[1] + along * (high[1] - low[1]) <= y) return 0;
    return low === a ? 1 : -1;
  };
  return (p) => {
    const [x, y, z] = p;
    let sum = 0;
    for (const face of levels[level(z)] ?? []) {
      const i = 5 * face;
      // Behind the point, or beside the ray.
      if (boxes[i] <= x || boxes[i + 1] > y || boxes[i + 2] < y) continue;
      if (boxes[i + 3] > z || boxes[i + 4] <= z) continue;
      const t = mesh[face];
      const [a, b, c] = t;
      const round = turn(a, b, y, z) + turn(b, c, y, z) + turn(c, a, y, z);
      if (round === 0) continue;
      const out = areaVector(t);
      // The triangle lies further along the ray than the point. One seen edge on
      // has no such side; rounding can still have counted it, and its neighbours
      // then count on it.
      const near = Math.min(a[0], b[0], c[0]);
      if (near > x || dot(sub(a, p), out) * out[0] > 0) sum += round;
    }
    return sum;
  };
}

/** The triangles of a mesh by patch: those joined over edges that only two of
 * them use. Solids that share a corner, an edge or a face have their own. */
function patches(mesh: Mesh): Mesh[] {
  const pairs = edgesOf(weldCorners(mesh), mesh.keys())
    .map(({ faces }) => faces)
    .filter((faces) => faces.length === 2);
  const root = connectedVertices(
    mesh.length,
    Uint32Array.from(pairs.flatMap(([a, b]) => [a, b, b])),
  );
  const groups = new Map<number, Mesh>();
  mesh.forEach((t, face) => {
    const group = groups.get(root(face));
    if (group) group.push(t);
    else groups.set(root(face), [t]);
  });
  return [...groups.values()];
}

export const areaOf = (mesh: Mesh): number =>
  mesh.reduce((sum, t) => sum + Math.hypot(...areaVector(t)) / 2, 0);

/** A closed shell with positive thickness. A local inward fold can still pass. */
export function enclosesVolume(shell: Mesh): boolean {
  const { open, volume } = check(shell);
  return open === 0 && volume > FLAT * areaOf(shell);
}

/** Counts the places that `hit`, of `count` a hair in front of a patch, spread
 * evenly over its area. */
function countInFront(
  patch: Mesh,
  count: number,
  hit: (p: Vec3) => boolean,
): number {
  const each = areaOf(patch) / count;
  let hits = 0;
  let spot = 0;
  let passed = 0;
  for (const t of patch) {
    const out = areaVector(t);
    const size = Math.hypot(...out);
    passed += size / 2;
    for (; size > 0 && (spot + 0.5) * each < passed; spot++) {
      // Steps that spread any number of points evenly over a square; the half
      // beyond the triangle is folded back onto it.
      let u = (spot * 0.7548776662) % 1;
      let v = (spot * 0.5698402909) % 1;
      if (u + v > 1) [u, v] = [1 - u, 1 - v];
      const on = add(
        t[0],
        add(mul(sub(t[1], t[0]), u), mul(sub(t[2], t[0]), v)),
      );
      if (hit(add(on, mul(out, HAIR / size)))) hits++;
    }
  }
  return hits;
}

/** The shell is closed, encloses something and has no inside-out solid, also not
 * one that touches a sound solid or shares a face with it. In front of the faces
 * of such a solid lies what the shell goes round backwards. A hollow that touches
 * the outside is part of a sound shell; one lying free is a shell of its own,
 * inside out. Flat folds pass: prints have them, and they show nothing. */
export function isSolid(shell: Mesh): boolean {
  if (!enclosesVolume(shell)) return false;
  const winding = windingAt(shell);
  return patches(shell).every((patch) => {
    const area = areaOf(patch);
    const spots = SPOTS.patch + Math.ceil(area / SPOTS.area);
    const backwards = countInFront(patch, spots, (p) => winding(p) < 0);
    const share = backwards / spots;
    return share <= SPECK.share && share * area <= SPECK.area;
  });
}
