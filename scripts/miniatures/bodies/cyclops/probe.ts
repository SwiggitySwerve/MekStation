/**
 * Ways to measure the downloaded print at build time: a flat face, a cross
 * section and the circle of a round part.
 */
import { areaOf, areaVector, shells, weldCorners } from '../measure';
import {
  add,
  dot,
  mul,
  unit,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { crossings } from '../printCut';
import { centre } from '../shapes';
import { type Plane } from './parts';

export interface IFaceHint {
  /** Roughly the way the face looks, within 5 degrees. */
  readonly toward: Vec3;
  /** A point on the face or beside it, to the nearest unit. */
  readonly near: Vec3;
}

export interface ISpan {
  readonly lo: Vec3;
  readonly hi: Vec3;
  readonly mid: Vec3;
}

/** A flat face: its plane and the box round the whole patch it is part of. */
export interface IFace extends ISpan {
  readonly plane: Plane;
}

const TURN = Math.cos((5 * Math.PI) / 180);
/** How far a face's triangle may lie from the hint's point, along each axis. */
const REACH = 2;
/** Triangles whose planes differ by no more than this are one face. */
const FLAT = 0.05;
/** Smaller patches are bevels and chips, not the face meant. */
const MIN_AREA = 10;

/** The box round some points, and its middle. */
export function span(points: readonly Vec3[]): ISpan {
  if (!points.length) throw Error('Cyclops print: nothing to measure');
  const side = (pick: (...v: number[]) => number): Vec3 => {
    const [x, y, z] = [0, 1, 2].map((j) =>
      points.reduce((best, p) => pick(best, p[j]), points[0][j]),
    );
    return [x, y, z];
  };
  const [lo, hi] = [side(Math.min), side(Math.max)];
  return { lo, hi, mid: mul(add(lo, hi), 0.5) };
}

/** The triangles on the plane that hang together with the seed ones. */
function patch(mesh: Mesh, [n, d]: Plane, seed: Mesh): Mesh {
  const flat = mesh.filter((t) =>
    t.every((p) => Math.abs(dot(n, p) - d) <= FLAT),
  );
  const hits = new Set(seed);
  return shells(flat).flatMap(({ mesh }) =>
    mesh.some((t) => hits.has(t)) ? mesh : [],
  );
}

/** The plane of triangles that lie in one: their normal and offset, weighed by
 * area. */
function planeOf(hits: Mesh): Plane {
  const weigh = hits.map(areaVector);
  const normal = unit(weigh.reduce<Vec3>(add, [0, 0, 0]));
  const total = areaOf(hits);
  const offset = hits.reduce(
    (sum, t) =>
      sum +
      (areaOf([t]) * t.reduce((n, p) => n + dot(normal, p), 0)) / 3 / total,
    0,
  );
  return [normal, offset];
}

/** The one flat face the hint points at. */
export function faceAt(
  mesh: Mesh,
  name: string,
  { toward, near }: IFaceHint,
): IFace {
  const aim = unit(toward);
  const hits = mesh
    .flatMap((t) => {
      const beside = near.every(
        (v, j) =>
          Math.min(t[0][j], t[1][j], t[2][j]) <= v + REACH &&
          Math.max(t[0][j], t[1][j], t[2][j]) >= v - REACH,
      );
      if (!beside) return [];
      const c = areaVector(t);
      const length = Math.hypot(...c);
      if (!length) return [];
      const n = mul(c, 1 / length);
      const d = dot(n, t[0]);
      if (dot(n, aim) < TURN || Math.abs(dot(n, near) - d) > 1) return [];
      return [{ t, d }];
    })
    .sort((a, b) => a.d - b.d);
  const faces = hits
    .reduce<(typeof hits)[]>((groups, hit) => {
      const group = groups[groups.length - 1];
      if (group && hit.d - group[group.length - 1].d <= FLAT) group.push(hit);
      else groups.push([hit]);
      return groups;
    }, [])
    .map((group) => {
      const plane = planeOf(group.map((h) => h.t));
      return {
        plane,
        whole: patch(
          mesh,
          plane,
          group.map((h) => h.t),
        ),
      };
    })
    .filter(({ whole }) => areaOf(whole) >= MIN_AREA);
  if (faces.length !== 1)
    throw Error(`Cyclops print: ${faces.length} faces look like the ${name}`);
  const [{ plane, whole }] = faces;
  return { plane, ...span(weldCorners(whole).points) };
}

/** The points where the mesh's edges cross the plane. */
export function section(mesh: Mesh, [n, d]: Plane): Vec3[] {
  return mesh.flatMap((t) => crossings(t, n, d));
}

/** The centre of the circle that fits the points best (least squares). */
export function circleCentre(points: readonly Point2[]): Point2 {
  const [mx, my] = centre(points);
  const q = points.map(([x, y]): Point2 => [x - mx, y - my]);
  const sum = (pick: (p: Point2) => number): number =>
    q.reduce((total, p) => total + pick(p), 0);
  const [uu, uv, vv] = [
    sum(([u]) => u * u),
    sum(([u, v]) => u * v),
    sum(([, v]) => v * v),
  ];
  const a = sum(([u, v]) => u * (u * u + v * v)) / 2;
  const b = sum(([u, v]) => v * (u * u + v * v)) / 2;
  const det = uu * vv - uv * uv;
  if (!(Math.abs(det) > 1e-9))
    throw Error('Cyclops print: no circle through these points');
  return [mx + (a * vv - b * uv) / det, my + (b * uu - a * uv) / det];
}
